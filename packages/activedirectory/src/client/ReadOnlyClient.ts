/**
 * The read-only boundary.
 *
 * This wrapper is the single place the library touches `ldapts`. The raw
 * `ldapts.Client` is held privately and never returned, so `add`, `del`,
 * `modify`, `modifyDN`, `compare` and `exop` are not merely unused by this
 * library — they are unreachable from it. There is no accessor that would let
 * calling code, or a future contributor working elsewhere in this package,
 * obtain a handle capable of modifying a directory.
 *
 * That is the point. "We don't call the write methods" is a promise; "the write
 * methods cannot be named from here" is a property. Only the second survives
 * someone editing this package in a hurry.
 *
 * The ESLint rule and the export-surface test back this up at two more levels,
 * but the type here is the load-bearing one.
 */

import { Client, type Control, type Entry, type SearchResult } from 'ldapts'
import type { ConnectionOptions } from 'node:tls'

import { AuthenticationError, ConnectionError } from '../errors.js'

/** Options for constructing the underlying connection. */
export interface ReadOnlyClientOptions {
  url: string
  timeout?: number
  connectTimeout?: number
  /**
   * TLS options for an implicit-TLS (`ldaps://`) connection.
   *
   * Must be omitted for plaintext URLs — ldapts treats the mere presence of
   * this field as a request for implicit TLS.
   */
  tlsOptions?: ConnectionOptions
  /** TLS options applied when upgrading a plaintext connection via StartTLS. */
  startTlsOptions?: ConnectionOptions
  startTls?: boolean
}

/** The narrow set of operations this library permits. Deliberately tiny. */
export interface ReadOnlyOperations {
  search(baseDN: string, options: LdapSearchOptions, controls?: Control[]): Promise<SearchResult>
  searchPaginated(
    baseDN: string,
    options: LdapSearchOptions,
    controls?: Control[],
  ): AsyncGenerator<SearchResult>
}

/** Search options as passed through to ldapts. */
export type LdapSearchOptions = NonNullable<Parameters<Client['search']>[1]>

export class ReadOnlyClient implements ReadOnlyOperations {
  /**
   * Private, and never exposed. No getter, no `unwrap()`, no escape hatch —
   * adding one would defeat the entire guarantee.
   */
  readonly #client: Client
  readonly #startTls: boolean
  readonly #tlsOptions: ConnectionOptions

  #bound = false

  constructor(options: ReadOnlyClientOptions) {
    this.#startTls = options.startTls ?? false
    this.#tlsOptions = options.startTlsOptions ?? options.tlsOptions ?? {}
    this.#client = new Client({
      url: options.url,
      ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
      ...(options.connectTimeout !== undefined ? { connectTimeout: options.connectTimeout } : {}),
      ...(options.tlsOptions !== undefined ? { tlsOptions: options.tlsOptions } : {}),
    })
  }

  /** Whether a successful bind has been performed on this connection. */
  get isBound(): boolean {
    return this.#bound
  }

  /**
   * Binds to the directory.
   *
   * This is the only operation in the library that is not a read. It exists
   * because authentication requires it, and it changes nothing in the
   * directory beyond recording a logon.
   *
   * @throws {AuthenticationError} if the directory rejects the credentials.
   * @throws {ConnectionError} if the directory cannot be reached.
   */
  async bind(dn: string, password: string): Promise<void> {
    try {
      if (this.#startTls) {
        await this.#client.startTLS(this.#tlsOptions)
      }
      await this.#client.bind(dn, password)
      this.#bound = true
    } catch (cause) {
      this.#bound = false
      throw toDomainError(cause)
    }
  }

  /** Binds anonymously. Must be requested deliberately by the caller. */
  async bindAnonymous(): Promise<void> {
    try {
      if (this.#startTls) {
        await this.#client.startTLS(this.#tlsOptions)
      }
      await this.#client.bind('', '')
      this.#bound = true
    } catch (cause) {
      this.#bound = false
      throw toDomainError(cause)
    }
  }

  /** Performs a search, returning all entries at once. */
  async search(
    baseDN: string,
    options: LdapSearchOptions,
    controls?: Control[],
  ): Promise<SearchResult> {
    try {
      return await this.#client.search(baseDN, options, controls)
    } catch (cause) {
      throw toDomainError(cause)
    }
  }

  /** Performs a paged search, yielding one page at a time. */
  async *searchPaginated(
    baseDN: string,
    options: LdapSearchOptions,
    controls?: Control[],
  ): AsyncGenerator<SearchResult> {
    try {
      yield* this.#client.searchPaginated(baseDN, options, controls)
    } catch (cause) {
      throw toDomainError(cause)
    }
  }

  /** Closes the connection. Safe to call more than once. */
  async unbind(): Promise<void> {
    try {
      await this.#client.unbind()
    } catch {
      // An unbind that fails because the socket is already gone is not a
      // problem worth propagating — the caller wanted the connection closed,
      // and it is closed.
    } finally {
      this.#bound = false
    }
  }
}

/**
 * Maps ldapts errors onto this library's error types.
 *
 * Invalid-credential failures collapse into a single {@link AuthenticationError}
 * with no detail about which part was wrong, so an authentication endpoint
 * built on this cannot be used to enumerate accounts.
 */
function toDomainError(cause: unknown): Error {
  const code = (cause as { code?: number } | undefined)?.code
  const name = (cause as { name?: string } | undefined)?.name

  // 49 = invalidCredentials.
  if (code === 49 || name === 'InvalidCredentialsError') {
    return new AuthenticationError('Invalid credentials', { cause })
  }

  if (cause instanceof Error && /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|socket/i.test(cause.message)) {
    return new ConnectionError(cause.message, { cause })
  }

  return cause instanceof Error ? cause : new ConnectionError(String(cause), { cause })
}

/** Entries as returned by a search, re-exported for convenience. */
export type { Entry }
