/**
 * The public API.
 *
 * Every method here is a read. The one operation that is not a pure read —
 * `authenticate` — performs a bind on a throwaway connection and nothing else.
 */

import type { Entry, Filter } from 'ldapts'

import { ReadOnlyClient } from './client/ReadOnlyClient.js'
import { resolveOptions, type ResolvedOptions, toClientOptions } from './client/connection.js'
import { distinguishedNamesEqual } from './dn/index.js'
import { AuthenticationError, ConfigurationError } from './errors.js'
import {
  all,
  allGroupsFilter,
  allUsersFilter,
  groupFilter,
  hasMemberFilter,
  memberOfFilter,
  userFilter,
} from './filters/build.js'
import type { Group, User } from './models/index.js'
import { search } from './operations/search.js'
import type { ActiveDirectoryOptions, MembershipOptions, SearchOptions } from './types.js'

/** Results of a {@link ActiveDirectory.find} call, partitioned by object type. */
export interface FindResult {
  users: User[]
  groups: Group[]
  other: Entry[]
}

export class ActiveDirectory {
  readonly #config: ResolvedOptions
  #client: ReadOnlyClient | undefined
  #connecting: Promise<ReadOnlyClient> | undefined

  constructor(options: ActiveDirectoryOptions) {
    this.#config = resolveOptions(options)
  }

  /** The resolved, frozen configuration. Useful for diagnostics. */
  get options(): ResolvedOptions {
    return this.#config
  }

  /**
   * Verifies a username and password against the directory.
   *
   * Uses a dedicated connection that is discarded afterwards, so a failed
   * attempt cannot disturb the shared search connection, and the credentials
   * being tested never become the session's identity.
   *
   * @returns `true` when the credentials are valid, `false` when they are not.
   * Only genuine failures — an unreachable directory, a TLS problem — throw.
   * That split exists because "wrong password" is an expected outcome of an
   * authentication check, not an exceptional one.
   */
  async authenticate(username: string, password: string): Promise<boolean> {
    // Empty credentials are rejected before touching the network. A simple bind
    // with an empty password is an *anonymous* bind, which most directories
    // accept — so forwarding it would report success for an empty password.
    if (typeof username !== 'string' || username === '') return false
    if (typeof password !== 'string' || password === '') return false

    const client = new ReadOnlyClient(toClientOptions(this.#config))

    try {
      await client.bind(username, password)
      return true
    } catch (error) {
      if (error instanceof AuthenticationError) return false
      throw error
    } finally {
      await client.unbind()
    }
  }

  /** Finds a single user by `sAMAccountName`, `userPrincipalName`, or DN. */
  async findUser(username: string, options: SearchOptions = {}): Promise<User | undefined> {
    const entries = await this.#search(userFilter(username), options, 'user')
    return entries[0] as User | undefined
  }

  /** Finds every user matching the supplied filter, or all users. */
  async findUsers(options: SearchOptions = {}): Promise<User[]> {
    const entries = await this.#search(allUsersFilter(), options, 'user')
    return entries as User[]
  }

  /** Finds a single group by `cn` or DN. */
  async findGroup(groupName: string, options: SearchOptions = {}): Promise<Group | undefined> {
    const entries = await this.#search(groupFilter(groupName), options, 'group')
    return entries[0] as Group | undefined
  }

  /** Finds every group matching the supplied filter, or all groups. */
  async findGroups(options: SearchOptions = {}): Promise<Group[]> {
    const entries = await this.#search(allGroupsFilter(), options, 'group')
    return entries as Group[]
  }

  /** Whether a user exists. */
  async userExists(username: string, options: SearchOptions = {}): Promise<boolean> {
    return (await this.findUser(username, { ...options, attributes: ['dn'] })) !== undefined
  }

  /** Whether a group exists. */
  async groupExists(groupName: string, options: SearchOptions = {}): Promise<boolean> {
    return (await this.findGroup(groupName, { ...options, attributes: ['dn'] })) !== undefined
  }

  /**
   * Runs an arbitrary filter and partitions the results by object type.
   *
   * The filter must be a `Filter` object, not a string. That is deliberate:
   * accepting a string here would reopen the injection surface this library
   * exists to close. Build one with the helpers in `filters/build.ts` or with
   * ldapts' `FilterParser` if you have a trusted, static filter string.
   */
  async find(options: SearchOptions & { filter: Filter }): Promise<FindResult> {
    if (!options?.filter || typeof options.filter === 'string') {
      throw new ConfigurationError(
        '`filter` must be a Filter object, not a string. Use the helpers exported from this ' +
          'package, or ldapts\' FilterParser for a static filter you control.',
      )
    }

    const entries = await search(await this.#connect(), this.#config, {
      ...options,
      attributes: options.attributes ?? ['*'],
    })

    const result: FindResult = { users: [], groups: [], other: [] }

    for (const entry of entries) {
      if (isGroupEntry(entry)) result.groups.push(entry as Group)
      else if (isUserEntry(entry)) result.users.push(entry as User)
      else result.other.push(entry)
    }

    return result
  }

  /**
   * The groups a user belongs to.
   *
   * With `recursive: true` (the default), nested membership is resolved by the
   * directory itself via `LDAP_MATCHING_RULE_IN_CHAIN` — one round trip rather
   * than a client-side walk, and immune to the membership cycles that a naive
   * recursion hangs on.
   */
  async getGroupMembershipForUser(
    username: string,
    options: MembershipOptions = {},
  ): Promise<Group[]> {
    const user = await this.findUser(username, { attributes: ['dn', 'distinguishedName'] })
    if (!user) return []

    return this.#groupsContaining(user.dn, options)
  }

  /** The groups a group belongs to. */
  async getGroupMembershipForGroup(
    groupName: string,
    options: MembershipOptions = {},
  ): Promise<Group[]> {
    const group = await this.findGroup(groupName, { attributes: ['dn', 'distinguishedName'] })
    if (!group) return []

    return this.#groupsContaining(group.dn, options)
  }

  /** Whether a user is a member of a group, directly or through nesting. */
  async isUserMemberOf(
    username: string,
    groupName: string,
    options: MembershipOptions = {},
  ): Promise<boolean> {
    const groups = await this.getGroupMembershipForUser(username, {
      ...options,
      attributes: ['dn', 'cn', 'distinguishedName'],
    })

    return groups.some(
      (group) =>
        distinguishedNamesEqual(group.dn, groupName) ||
        String(group.cn ?? '').toLowerCase() === groupName.toLowerCase(),
    )
  }

  /** The users belonging to a group. */
  async getUsersForGroup(groupName: string, options: MembershipOptions = {}): Promise<User[]> {
    const group = await this.findGroup(groupName, { attributes: ['dn', 'distinguishedName'] })
    if (!group) return []

    // Standing on the group side of the relationship, so query the members'
    // `memberOf` back-link rather than the group's forward `member` attribute.
    const entries = await search(await this.#connect(), this.#config, {
      ...options,
      filter: all(allUsersFilter(), memberOfFilter(group.dn, options.recursive ?? true)),
      attributes: options.attributes ?? [...this.#config.defaultAttributes.user],
    })

    return entries as User[]
  }

  /**
   * Retrieves the directory's root DSE.
   *
   * Read anonymously against a base-scoped empty DN, which is how a client
   * discovers naming contexts and supported controls before it knows anything
   * else about the server.
   */
  async getRootDSE(attributes: string[] = ['*']): Promise<Entry | undefined> {
    const client = new ReadOnlyClient(toClientOptions(this.#config))

    try {
      await client.bindAnonymous()
      const { searchEntries } = await client.search('', {
        scope: 'base',
        filter: '(objectClass=*)',
        attributes,
      })
      return searchEntries[0]
    } finally {
      await client.unbind()
    }
  }

  /** Closes the shared connection. Call when finished with the instance. */
  async dispose(): Promise<void> {
    const client = this.#client
    this.#client = undefined
    this.#connecting = undefined
    if (client) await client.unbind()
  }

  /** Groups that list `dn` as a member. */
  async #groupsContaining(dn: string, options: MembershipOptions): Promise<Group[]> {
    const entries = await search(await this.#connect(), this.#config, {
      ...options,
      filter: all(allGroupsFilter(), hasMemberFilter(dn, options.recursive ?? true)),
      attributes: options.attributes ?? [...this.#config.defaultAttributes.group],
    })

    return entries as Group[]
  }

  async #search(
    filter: Filter,
    options: SearchOptions,
    kind: 'user' | 'group',
  ): Promise<Entry[]> {
    const combined = options.filter ? all(filter, options.filter) : filter

    return search(await this.#connect(), this.#config, {
      ...options,
      filter: combined,
      attributes: options.attributes ?? [...this.#config.defaultAttributes[kind]],
    })
  }

  /**
   * Returns the shared, bound client, creating it on first use.
   *
   * The in-flight promise is cached so concurrent callers share one bind rather
   * than racing to open several connections — a real problem under load, and an
   * easy one to miss because it only shows up when requests overlap.
   */
  async #connect(): Promise<ReadOnlyClient> {
    if (this.#client) return this.#client
    if (this.#connecting) return this.#connecting

    this.#connecting = (async () => {
      const client = new ReadOnlyClient(toClientOptions(this.#config))

      if (this.#config.anonymous) {
        await client.bindAnonymous()
      } else {
        await client.bind(this.#config.username as string, this.#config.password as string)
      }

      this.#client = client
      this.#connecting = undefined
      return client
    })()

    try {
      return await this.#connecting
    } catch (error) {
      this.#connecting = undefined
      throw error
    }
  }
}

function isGroupEntry(entry: Entry): boolean {
  const category = String(entry.objectCategory ?? '')
  if (/CN=Group,CN=Schema/i.test(category)) return true
  if (entry.groupType !== undefined) return true

  const classes = entry.objectClass
  const list = Array.isArray(classes) ? classes : [classes]
  return list.some((value) => String(value).toLowerCase() === 'group')
}

function isUserEntry(entry: Entry): boolean {
  const category = String(entry.objectCategory ?? '')
  if (/CN=Person,CN=Schema/i.test(category)) return true
  if (entry.userPrincipalName !== undefined) return true

  const classes = entry.objectClass
  const list = Array.isArray(classes) ? classes : [classes]
  return list.some((value) => String(value).toLowerCase() === 'user')
}
