/**
 * Callback-style compatibility layer.
 *
 * Reproduces the surface of `node-activedirectory2` closely enough that
 * existing call sites keep working after changing one import line:
 *
 * ```diff
 * - const ActiveDirectory = require('activedirectory2')
 * + const ActiveDirectory = require('@flacito/activedirectory/compat')
 * ```
 *
 * ## What is deliberately different
 *
 * Three behaviours were *not* reproduced, because reproducing them would mean
 * shipping the bugs this project exists to fix:
 *
 *   1. **`findUser('')` and `findGroup('')` throw** instead of matching every
 *      object in the directory. An empty identifier reaching a lookup is a
 *      caller bug; answering it with the whole directory turns that bug into a
 *      data-exposure incident.
 *   2. **Wildcards are literal.** A username of `*` matches an account named
 *      `*`, not every account. Any code that relied on the old behaviour to
 *      enumerate users should call `findUsers()`, which says what it means.
 *   3. **No write operations exist**, since the original had none either — but
 *      it also means no `ActiveDirectory.prototype` monkey-patching will add
 *      them.
 *
 * Everything else — argument overloading, the `(err, result)` callback
 * convention, `opts` being optional in the middle of a signature — is
 * preserved, warts included.
 */

import { ActiveDirectory } from '../ActiveDirectory.js'
import type { Group, User } from '../models/index.js'
import type { ActiveDirectoryOptions, MembershipOptions, SearchOptions } from '../types.js'

/** Node-style callback. */
export type Callback<T> = (error: Error | null, result?: T) => void

/**
 * The original accepted `(opts, arg, callback)` with `opts` optional, so the
 * meaning of each position depends on how many were supplied.
 */
function normalize<T>(
  args: unknown[],
): { options: SearchOptions & MembershipOptions; positional: T[]; callback: Callback<never> } {
  const callback = args[args.length - 1] as Callback<never>
  const rest = args.slice(0, -1)

  let options: SearchOptions & MembershipOptions = {}
  if (rest.length > 0 && isOptionsObject(rest[0])) {
    options = rest.shift() as SearchOptions & MembershipOptions
  }

  return { options, positional: rest as T[], callback }
}

function isOptionsObject(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    // A legacy caller could pass a filter string here; that is not an options
    // object, it is a positional argument.
    !(value instanceof String)
  )
}

/** Bridges a promise onto a Node-style callback without swallowing throws. */
function settle<T>(promise: Promise<T>, callback: Callback<T>): void {
  promise.then(
    (result) => {
      callback(null, result)
    },
    (error: unknown) => {
      callback(error instanceof Error ? error : new Error(String(error)))
    },
  )
}

/**
 * Callback-compatible Active Directory client.
 *
 * Instances also expose the modern promise API via {@link CompatActiveDirectory.promises},
 * so a migration can proceed file by file rather than all at once.
 */
export class CompatActiveDirectory {
  readonly #ad: ActiveDirectory

  constructor(options: ActiveDirectoryOptions) {
    this.#ad = new ActiveDirectory(options)
  }

  /** The modern promise-based API, for incremental migration. */
  get promises(): ActiveDirectory {
    return this.#ad
  }

  authenticate(username: string, password: string, callback: Callback<boolean>): void {
    settle(this.#ad.authenticate(username, password), callback)
  }

  findUser(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<User | undefined>(this.#ad.findUser(positional[0] as string, options), callback as never)
  }

  findUsers(...args: unknown[]): void {
    const { options, callback } = normalize(args)
    settle<User[]>(this.#ad.findUsers(options), callback as never)
  }

  findGroup(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<Group | undefined>(
      this.#ad.findGroup(positional[0] as string, options),
      callback as never,
    )
  }

  findGroups(...args: unknown[]): void {
    const { options, callback } = normalize(args)
    settle<Group[]>(this.#ad.findGroups(options), callback as never)
  }

  userExists(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<boolean>(this.#ad.userExists(positional[0] as string, options), callback as never)
  }

  groupExists(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<boolean>(this.#ad.groupExists(positional[0] as string, options), callback as never)
  }

  isUserMemberOf(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<boolean>(
      this.#ad.isUserMemberOf(positional[0] as string, positional[1] as string, options),
      callback as never,
    )
  }

  getGroupMembershipForUser(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<Group[]>(
      this.#ad.getGroupMembershipForUser(positional[0] as string, options),
      callback as never,
    )
  }

  getGroupMembershipForGroup(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<Group[]>(
      this.#ad.getGroupMembershipForGroup(positional[0] as string, options),
      callback as never,
    )
  }

  getUsersForGroup(...args: unknown[]): void {
    const { options, positional, callback } = normalize<string>(args)
    settle<User[]>(
      this.#ad.getUsersForGroup(positional[0] as string, options),
      callback as never,
    )
  }

  getRootDSE(...args: unknown[]): void {
    const callback = args[args.length - 1] as Callback<unknown>
    const attributes = Array.isArray(args[0]) ? (args[0] as string[]) : undefined
    settle(this.#ad.getRootDSE(attributes), callback)
  }

  /**
   * Closes the shared connection.
   *
   * Not present in the original, which leaked a connection per instance. Call
   * it when you are finished with the client.
   */
  dispose(callback?: Callback<void>): void {
    if (callback) {
      settle(this.#ad.dispose(), callback)
      return
    }
    void this.#ad.dispose()
  }
}

export default CompatActiveDirectory
export { CompatActiveDirectory as ActiveDirectory }
