import type { Control, Filter } from 'ldapts'
import type tls from 'node:tls'

/** Minimal logger interface. Any pino/bunyan/winston instance satisfies it. */
export interface Logger {
  trace?: (...args: unknown[]) => void
  debug?: (...args: unknown[]) => void
  info?: (...args: unknown[]) => void
  warn?: (...args: unknown[]) => void
  error?: (...args: unknown[]) => void
}

/** How far a search descends from its base DN. */
export type SearchScope = 'base' | 'one' | 'sub'

/** Configuration for an {@link ActiveDirectory} instance. */
export interface ActiveDirectoryOptions {
  /** Directory URL, e.g. `ldaps://dc1.example.com:636`. */
  url: string

  /** Base DN that searches descend from, e.g. `DC=example,DC=com`. */
  baseDN: string

  /**
   * DN or UPN used to bind for searches. Omit together with `password` to
   * search anonymously — see {@link anonymous}.
   */
  username?: string

  /** Password for {@link username}. */
  password?: string

  /**
   * Bind anonymously, with no credentials.
   *
   * This must be requested explicitly. The library this replaces fell back to
   * an empty bind whenever a password was missing (`options.password || ''`),
   * turning a configuration mistake — an unset environment variable, say — into
   * a silent downgrade to an anonymous session that then failed later with a
   * confusing permissions error.
   */
  anonymous?: boolean

  /** Attributes returned when a caller does not name any. */
  defaultAttributes?: {
    user?: string[]
    group?: string[]
  }

  /** Entries requested per page. Defaults to 1000. */
  pageSize?: number

  /** Milliseconds before an individual operation times out. */
  timeout?: number

  /** Milliseconds before the TCP connection attempt times out. */
  connectTimeout?: number

  /** TLS options for `ldaps://` connections and for `startTLS`. */
  tlsOptions?: tls.ConnectionOptions

  /**
   * Disable TLS certificate verification.
   *
   * Named this explicitly so it is greppable in a code review and cannot be set
   * by accident. Verification is on by default. Use this only against a test
   * directory with a self-signed certificate.
   */
  insecureSkipTlsVerify?: boolean

  /**
   * Suppress the warning emitted when credentials are sent over a plaintext
   * `ldap://` connection.
   *
   * The warning exists because a plaintext simple bind puts the password on the
   * wire in the clear. Silence it only when you have deliberately arranged
   * other protection, such as an IPsec tunnel.
   */
  allowPlaintextCredentials?: boolean

  /** Upgrade a plaintext connection with StartTLS immediately after connecting. */
  startTls?: boolean

  /** Logger. Credentials are never passed to it. */
  logger?: Logger

  /**
   * Follow referrals returned by the directory.
   *
   * Off by default, matching the library this replaces. AD routinely returns
   * referrals to partitions most callers do not want to chase.
   */
  followReferrals?: boolean
}

/** Options accepted by the search-shaped operations. */
export interface SearchOptions {
  /** Overrides the instance's base DN for this search. */
  baseDN?: string

  /** Attributes to return. Omit for the configured defaults; `['*']` for all. */
  attributes?: string[]

  /** Additional filter, ANDed with the operation's own filter. */
  filter?: Filter

  /** Search scope. Defaults to `sub`. */
  scope?: SearchScope

  /** Maximum entries to return. `0` means no client-side limit. */
  sizeLimit?: number

  /** Seconds the server may spend. `0` means no limit. */
  timeLimit?: number

  /** Entries per page. Defaults to the instance's `pageSize`. */
  pageSize?: number

  /** Extra LDAP controls to attach to the request. */
  controls?: Control[]

  /** Resolve range-limited attributes with follow-up queries. Defaults to true. */
  resolveRanges?: boolean
}

/** Options for the group-membership operations. */
export interface MembershipOptions extends SearchOptions {
  /**
   * Resolve nested group membership.
   *
   * When true the query uses AD's `LDAP_MATCHING_RULE_IN_CHAIN`, which resolves
   * the whole chain inside the directory in a single round trip. It is an AD
   * extension and will not work against other LDAP servers.
   */
  recursive?: boolean
}
