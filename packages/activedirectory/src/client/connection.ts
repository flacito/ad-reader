/**
 * Configuration validation and connection defaults.
 *
 * Every hardened default this library claims is applied here, in one place, so
 * the security posture can be read in a single sitting rather than inferred
 * from scattered call sites.
 */

import type tls from 'node:tls'

import { ConfigurationError } from '../errors.js'
import type { ActiveDirectoryOptions, Logger } from '../types.js'
import type { ReadOnlyClientOptions } from './ReadOnlyClient.js'

/** Attributes requested when a caller names none. */
export const DEFAULT_ATTRIBUTES = Object.freeze({
  user: Object.freeze([
    'dn',
    'distinguishedName',
    'userPrincipalName',
    'sAMAccountName',
    'mail',
    'lockoutTime',
    'whenCreated',
    'pwdLastSet',
    'userAccountControl',
    'employeeID',
    'sn',
    'givenName',
    'initials',
    'cn',
    'displayName',
    'comment',
    'description',
  ]),
  group: Object.freeze(['dn', 'cn', 'description', 'distinguishedName', 'objectCategory']),
})

/** Entries requested per page when the caller does not say. */
export const DEFAULT_PAGE_SIZE = 1000

/**
 * A validated, immutable configuration.
 *
 * Note that this is frozen and held per instance. The library this replaces
 * kept `defaultAttributes` and `defaultReferrals` in module-level `let`
 * bindings exposed as reassignable statics, so one instance reconfiguring
 * itself silently reconfigured every other instance in the process — including
 * ones owned by unrelated code in the same application.
 */
export interface ResolvedOptions {
  readonly url: string
  readonly baseDN: string
  readonly username: string | undefined
  readonly password: string | undefined
  readonly anonymous: boolean
  readonly pageSize: number
  readonly timeout: number | undefined
  readonly connectTimeout: number | undefined
  readonly tlsOptions: tls.ConnectionOptions
  readonly startTls: boolean
  readonly followReferrals: boolean
  readonly defaultAttributes: { readonly user: readonly string[]; readonly group: readonly string[] }
  readonly logger: Logger | undefined
  readonly isSecure: boolean
}

/**
 * Validates user-supplied options and applies defaults.
 *
 * @throws {ConfigurationError} when the configuration is unusable or when it
 * would silently do something the caller almost certainly did not intend.
 */
export function resolveOptions(options: ActiveDirectoryOptions): ResolvedOptions {
  if (!options || typeof options !== 'object') {
    throw new ConfigurationError('Options object is required.')
  }

  const { url, baseDN } = options

  if (typeof url !== 'string' || url.trim() === '') {
    throw new ConfigurationError('`url` is required, e.g. "ldaps://dc1.example.com".')
  }

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new ConfigurationError(`\`url\` is not a valid URL: ${JSON.stringify(url)}`)
  }

  if (parsed.protocol !== 'ldap:' && parsed.protocol !== 'ldaps:') {
    throw new ConfigurationError(
      `\`url\` must use the ldap: or ldaps: scheme, received ${JSON.stringify(parsed.protocol)}.`,
    )
  }

  if (typeof baseDN !== 'string' || baseDN.trim() === '') {
    throw new ConfigurationError('`baseDN` is required, e.g. "DC=example,DC=com".')
  }

  const isSecure = parsed.protocol === 'ldaps:'
  const startTls = options.startTls ?? false
  const anonymous = options.anonymous ?? false
  const hasUsername = typeof options.username === 'string' && options.username !== ''
  const hasPassword = typeof options.password === 'string' && options.password !== ''

  // A missing password used to mean "bind with an empty one", which downgraded
  // an authenticated session to an anonymous one without saying so. Anonymous
  // access is legitimate, but it has to be asked for.
  if (!anonymous && hasUsername && !hasPassword) {
    throw new ConfigurationError(
      '`username` was supplied without a `password`. If you meant to bind anonymously, ' +
        'set `anonymous: true` explicitly — this library will not silently downgrade to ' +
        'an anonymous bind.',
    )
  }

  if (!anonymous && !hasUsername) {
    throw new ConfigurationError(
      'Either supply `username` and `password`, or set `anonymous: true` to bind without ' +
        'credentials.',
    )
  }

  if (anonymous && (hasUsername || hasPassword)) {
    throw new ConfigurationError(
      '`anonymous: true` conflicts with `username`/`password`. Choose one.',
    )
  }

  const tlsOptions = resolveTlsOptions(options, { isSecure, startTls })

  warnOnPlaintextCredentials(options, { isSecure, startTls, hasPassword })

  return Object.freeze({
    url,
    baseDN,
    username: options.username,
    password: options.password,
    anonymous,
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    timeout: options.timeout,
    connectTimeout: options.connectTimeout,
    tlsOptions,
    startTls,
    followReferrals: options.followReferrals ?? false,
    defaultAttributes: Object.freeze({
      user: Object.freeze([...(options.defaultAttributes?.user ?? DEFAULT_ATTRIBUTES.user)]),
      group: Object.freeze([...(options.defaultAttributes?.group ?? DEFAULT_ATTRIBUTES.group)]),
    }),
    logger: options.logger,
    isSecure: isSecure || startTls,
  })
}

/**
 * Builds TLS options with verification on unless explicitly disabled.
 *
 * `rejectUnauthorized` defaults to true in Node already, but stating it here
 * means a caller passing a partial `tlsOptions` object cannot accidentally
 * inherit a weaker setting, and it makes the default visible to anyone reading
 * the configuration.
 */
function resolveTlsOptions(
  options: ActiveDirectoryOptions,
  context: { isSecure: boolean; startTls: boolean },
): tls.ConnectionOptions {
  const supplied = options.tlsOptions ?? {}

  if (options.insecureSkipTlsVerify === true) {
    if (context.isSecure || context.startTls) {
      options.logger?.warn?.(
        'TLS certificate verification is DISABLED (insecureSkipTlsVerify). The connection is ' +
          'encrypted but unauthenticated, so it offers no protection against an active ' +
          'man-in-the-middle. Do not use this against a production directory.',
      )
    }
    return { ...supplied, rejectUnauthorized: false }
  }

  return { minVersion: 'TLSv1.2', ...supplied, rejectUnauthorized: true }
}

/**
 * Warns when a password will cross the network in the clear.
 *
 * A simple bind over `ldap://` transmits the password unencrypted. That is
 * worth one line of warning rather than silence, because it is rarely a
 * deliberate choice and never an obvious one from the call site.
 */
function warnOnPlaintextCredentials(
  options: ActiveDirectoryOptions,
  context: { isSecure: boolean; startTls: boolean; hasPassword: boolean },
): void {
  if (context.isSecure || context.startTls) return
  if (!context.hasPassword) return
  if (options.allowPlaintextCredentials === true) return

  options.logger?.warn?.(
    'Credentials are being sent over a plaintext ldap:// connection and will cross the ' +
      'network unencrypted. Use ldaps://, or set `startTls: true`. If this is deliberate ' +
      '(for example, an already-encrypted tunnel), set `allowPlaintextCredentials: true` ' +
      'to silence this warning.',
  )
}

/**
 * Extracts the subset of options the connection layer needs.
 *
 * `tlsOptions` is passed to the client constructor **only** for `ldaps://`.
 * That is not a stylistic choice: ldapts decides whether to open a TLS socket
 * with
 *
 * ```js
 * this.secure = isSecureProtocol || hasTlsOptions
 * ```
 *
 * so supplying TLS options on a plaintext URL silently upgrades the connection
 * to implicit TLS, and the handshake then fails against a plaintext port. For
 * StartTLS the options belong to the `startTLS()` upgrade call instead, which
 * is where {@link ReadOnlyClient} applies them.
 */
export function toClientOptions(resolved: ResolvedOptions): ReadOnlyClientOptions {
  const useImplicitTls = new URL(resolved.url).protocol === 'ldaps:'

  return {
    url: resolved.url,
    ...(resolved.timeout !== undefined ? { timeout: resolved.timeout } : {}),
    ...(resolved.connectTimeout !== undefined ? { connectTimeout: resolved.connectTimeout } : {}),
    ...(useImplicitTls ? { tlsOptions: resolved.tlsOptions } : {}),
    // Retained separately so StartTLS can apply them at upgrade time without
    // tripping the implicit-TLS heuristic above.
    startTlsOptions: resolved.tlsOptions,
    startTls: resolved.startTls,
  }
}
