/**
 * The public API.
 *
 * Every method here is a read. The one operation that is not a pure read —
 * `authenticate` — performs a bind on a throwaway connection and nothing else.
 */

import type { Entry, Filter } from 'ldapts'

import { ReadOnlyClient } from './client/ReadOnlyClient.js'
import { resolveOptions, type ResolvedOptions, toClientOptions } from './client/connection.js'
import {
  distinguishedNamesEqual,
  isDistinguishedName,
  normalizeDistinguishedName,
} from './dn/index.js'
import { AuthenticationError, ConfigurationError } from './errors.js'
import {
  all,
  allGroupsFilter,
  allUsersFilter,
  any,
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

/** LDAP result code for a base DN that does not exist. */
const NO_SUCH_OBJECT = 32

/** LDAP result code for a name the server could not parse as a DN. */
const INVALID_DN_SYNTAX = 34

function isInvalidDnSyntax(error: unknown): boolean {
  const code = (error as { code?: number } | undefined)?.code
  const name = (error as { name?: string } | undefined)?.name
  return code === INVALID_DN_SYNTAX || name === 'InvalidDNSyntaxError'
}

/** OID Active Directory advertises in `supportedCapabilities`. */
const LDAP_CAP_ACTIVE_DIRECTORY = '1.2.840.113556.1.4.800'

/** Case-insensitive key for a DN, so cycle detection is not defeated by case. */
function keyForDn(dn: string): string {
  try {
    return normalizeDistinguishedName(dn)
  } catch {
    return dn.toLowerCase()
  }
}

export class ActiveDirectory {
  readonly #config: ResolvedOptions
  #client: ReadOnlyClient | undefined
  #connecting: Promise<ReadOnlyClient> | undefined
  #inChainSupported: boolean | undefined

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

      // A bind name the directory cannot parse is a failed authentication, not
      // an infrastructure failure. Letting `invalidDNSyntax` escape means any
      // login form is one odd username away from an unhandled exception — and
      // it is reachable on purpose, since which names parse is server-specific.
      // Binding by userPrincipalName, for instance, is an AD extension that
      // plain LDAP servers reject outright.
      if (isInvalidDnSyntax(error)) return false

      throw error
    } finally {
      await client.unbind()
    }
  }

  /** Finds a single user by `sAMAccountName`, `userPrincipalName`, or DN. */
  async findUser(username: string, options: SearchOptions = {}): Promise<User | undefined> {
    if (isDistinguishedName(username)) {
      return (await this.#readByDn(username, await this.#allUsers(), options, 'user')) as
        | User
        | undefined
    }

    const filter = userFilter(username, await this.#userFilterOptions())
    const entries = await this.#search(filter, options, 'user')
    return entries[0] as User | undefined
  }

  /** Finds every user matching the supplied filter, or all users. */
  async findUsers(options: SearchOptions = {}): Promise<User[]> {
    const entries = await this.#search(await this.#allUsers(), options, 'user')
    return entries as User[]
  }

  /** Finds a single group by `cn` or DN. */
  async findGroup(groupName: string, options: SearchOptions = {}): Promise<Group | undefined> {
    if (isDistinguishedName(groupName)) {
      return (await this.#readByDn(groupName, allGroupsFilter(), options, 'group')) as
        | Group
        | undefined
    }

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

    const recursive = options.recursive ?? true
    const attributes = options.attributes ?? [...this.#config.defaultAttributes.user]

    // Standing on the group side of the relationship, so query the members'
    // `memberOf` back-link rather than the group's forward `member` attribute.
    if (!recursive || (await this.#isActiveDirectory())) {
      const entries = await search(await this.#connect(), this.#config, {
        ...options,
        filter: all(await this.#allUsers(), memberOfFilter(group.dn, recursive)),
        attributes,
      })
      return entries as User[]
    }

    // Without the server-side matching rule, expand the group tree first and
    // then ask for members of any group in it.
    const groupDns = await this.#expandNestedGroups(group.dn, options)
    const entries = await search(await this.#connect(), this.#config, {
      ...options,
      filter: all(await this.#allUsers(), any(...groupDns.map((dn) => memberOfFilter(dn, false)))),
      attributes,
    })

    return entries as User[]
  }

  /**
   * Retrieves the directory's root DSE.
   *
   * Read anonymously against a base-scoped empty DN, which is how a client
   * discovers naming contexts and supported controls before it knows anything
   * else about the server.
   *
   * Requests `'+'` alongside `'*'` because the interesting rootDSE attributes —
   * `namingContexts`, `supportedControl`, `supportedCapabilities` — are
   * *operational*. Active Directory returns them for `'*'` anyway; most other
   * servers return nothing useful without `'+'`, so asking only for `'*'` works
   * on AD and quietly yields an almost-empty entry everywhere else.
   */
  async getRootDSE(attributes: string[] = ['*', '+']): Promise<Entry | undefined> {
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
    this.#inChainSupported = undefined
    if (client) await client.unbind()
  }

  /** Groups that list `dn` as a member. */
  async #groupsContaining(dn: string, options: MembershipOptions): Promise<Group[]> {
    const recursive = options.recursive ?? true
    const attributes = options.attributes ?? [...this.#config.defaultAttributes.group]

    if (!recursive || (await this.#isActiveDirectory())) {
      const entries = await search(await this.#connect(), this.#config, {
        ...options,
        filter: all(allGroupsFilter(), hasMemberFilter(dn, recursive)),
        attributes,
      })
      return entries as Group[]
    }

    return this.#groupsContainingClientSide(dn, options, attributes)
  }

  /**
   * Resolves nested group membership without the server's help.
   *
   * Walks outward from `dn` one level at a time, tracking DNs already seen.
   * That bookkeeping is not optional: directories routinely contain membership
   * cycles (group A in group B, group B in group A), and a walk without it
   * recurses until it runs out of memory. AD's server-side matching rule is
   * immune to this, which is why it is preferred when available.
   */
  async #groupsContainingClientSide(
    dn: string,
    options: MembershipOptions,
    attributes: string[],
  ): Promise<Group[]> {
    const client = await this.#connect()
    const seen = new Set<string>()
    const collected: Group[] = []
    let frontier = [dn]

    while (frontier.length > 0) {
      const found = await Promise.all(
        frontier.map((member) =>
          search(client, this.#config, {
            ...options,
            filter: all(allGroupsFilter(), hasMemberFilter(member, false)),
            attributes: [...new Set([...attributes, 'dn', 'distinguishedName'])],
          }),
        ),
      )

      const next: string[] = []
      for (const group of found.flat() as Group[]) {
        const key = keyForDn(group.dn)
        if (seen.has(key)) continue

        seen.add(key)
        collected.push(group)
        next.push(group.dn)
      }

      frontier = next
    }

    return collected
  }

  /**
   * Every group nested beneath `groupDn`, plus the group itself.
   *
   * The mirror of {@link #groupsContainingClientSide}, walking inward instead of
   * outward, and cycle-safe for the same reason.
   */
  async #expandNestedGroups(groupDn: string, options: MembershipOptions): Promise<string[]> {
    const client = await this.#connect()
    const seen = new Set<string>([keyForDn(groupDn)])
    const collected = [groupDn]
    let frontier = [groupDn]

    while (frontier.length > 0) {
      const found = await Promise.all(
        frontier.map((parent) =>
          search(client, this.#config, {
            ...options,
            filter: all(allGroupsFilter(), memberOfFilter(parent, false)),
            attributes: ['dn', 'distinguishedName'],
          }),
        ),
      )

      const next: string[] = []
      for (const group of found.flat()) {
        const key = keyForDn(group.dn)
        if (seen.has(key)) continue

        seen.add(key)
        collected.push(group.dn)
        next.push(group.dn)
      }

      frontier = next
    }

    return collected
  }

  /**
   * Reads a single entry by its distinguished name.
   *
   * Uses a base-scoped search on the DN rather than filtering on a
   * `distinguishedName` attribute. That attribute is synthesised by Active
   * Directory and is simply absent on most other LDAP servers, so filtering on
   * it finds nothing there — while a base-scoped read is the standard way to
   * fetch an entry by DN and works everywhere.
   *
   * A DN that does not exist yields `noSuchObject`, which is a legitimate "not
   * found" here rather than an error worth propagating.
   */
  async #readByDn(
    dn: string,
    filter: Filter,
    options: SearchOptions,
    kind: 'user' | 'group',
  ): Promise<Entry | undefined> {
    try {
      const entries = await search(await this.#connect(), this.#config, {
        ...options,
        baseDN: dn,
        scope: 'base',
        filter,
        attributes: options.attributes ?? [...this.#config.defaultAttributes[kind]],
      })
      return entries[0]
    } catch (error) {
      if ((error as { code?: number }).code === NO_SUCH_OBJECT) return undefined
      throw error
    }
  }

  /**
   * The user-matching filter appropriate to this directory.
   *
   * Machine accounts are excluded only on real Active Directory — see
   * {@link allUsersFilter} for why doing it unconditionally makes every user
   * lookup return nothing on directories without a `computer` class.
   */
  async #allUsers(): Promise<Filter> {
    return allUsersFilter(await this.#userFilterOptions())
  }

  async #userFilterOptions(): Promise<{ excludeComputers: boolean }> {
    return { excludeComputers: await this.#isActiveDirectory() }
  }

  /**
   * Whether the directory can resolve nested membership itself.
   *
   * Active Directory advertises `LDAP_CAP_ACTIVE_DIRECTORY_OID` in the
   * rootDSE's `supportedCapabilities`. Other servers — including the
   * OpenLDAP-backed simulators commonly used for testing, and plain LDAP
   * directories generally — do not, and silently return *zero results* for a
   * filter using the matching rule rather than reporting an error.
   *
   * That silence is the reason this probe exists. Without it, `recursive: true`
   * (the default) would appear to work and simply report that nobody is a
   * member of anything.
   *
   * Probed once per instance and cached; a failure is treated as "not
   * supported", which costs a slower code path rather than a wrong answer.
   */
  async #isActiveDirectory(): Promise<boolean> {
    if (this.#inChainSupported !== undefined) return this.#inChainSupported

    this.#inChainSupported = await (async () => {
      try {
        const client = await this.#connect()
        const { searchEntries } = await client.search('', {
          scope: 'base',
          filter: '(objectClass=*)',
          attributes: ['supportedCapabilities'],
        })

        const raw = searchEntries[0]?.supportedCapabilities
        const capabilities = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]

        return capabilities.map(String).includes(LDAP_CAP_ACTIVE_DIRECTORY)
      } catch {
        return false
      }
    })()

    return this.#inChainSupported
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
