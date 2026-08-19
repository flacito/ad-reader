/**
 * Error types raised by this library.
 *
 * Distinct classes rather than string codes, so callers can `instanceof` their
 * way to a decision instead of matching on message text.
 */

/** Base class for every error this library raises. */
export class ActiveDirectoryError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = new.target.name
    Error.captureStackTrace?.(this, new.target)
  }
}

/**
 * A bind was attempted and rejected by the directory.
 *
 * Deliberately carries no detail about *why* — whether the account does not
 * exist, is locked, or the password was merely wrong. Distinguishing those in
 * a thrown error is how libraries turn an authentication endpoint into a user
 * enumeration oracle. If you need the distinction for an admin tool, query for
 * the account explicitly.
 */
export class AuthenticationError extends ActiveDirectoryError {
  constructor(message = 'Invalid credentials', options?: { cause?: unknown }) {
    super(message, options)
  }
}

/** The client could not reach, connect to, or stay connected to the directory. */
export class ConnectionError extends ActiveDirectoryError {}

/** Configuration supplied to the client was invalid or internally inconsistent. */
export class ConfigurationError extends ActiveDirectoryError {}

/** A value that must be a distinguished name could not be parsed as one. */
export class InvalidDistinguishedNameError extends ActiveDirectoryError {
  readonly value: string

  constructor(value: string) {
    super(`Not a valid distinguished name: ${JSON.stringify(value)}`)
    this.value = value
  }
}

/** A search failed, or the directory returned a result the client cannot use. */
export class SearchError extends ActiveDirectoryError {}
