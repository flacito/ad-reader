/**
 * Distinguished Name handling, per RFC 4514.
 *
 * This module deliberately does not resemble the `parseDistinguishedName` in
 * the library that inspired this one. That implementation had three defects
 * worth naming, because they explain the choices here:
 *
 *   1. It emitted `'\\\\2A'` — in JavaScript, the two-character sequence `\\`
 *      followed by `2A`. A double backslash escapes the backslash itself, so
 *      the `*` was left live. The escaping did not escape.
 *   2. It escaped values by taking `component.substr(3)`, hardcoding a
 *      three-character `CN=` prefix. Any attribute type of a different length
 *      (`OU=`, `DC=`, `street=`, `objectClass=`) escaped the wrong substring.
 *   3. Backslash and `#` handling were commented out with the note "doing it
 *      breaks the unittest" — the test was treated as ground truth over the
 *      specification.
 *
 * The approach here is to parse rather than pattern-match, and to escape by
 * codepoint rather than by offset.
 */

import { InvalidDistinguishedNameError } from '../errors.js'

/**
 * Characters that must be escaped anywhere within an RDN attribute value.
 * RFC 4514 §2.4.
 */
const ALWAYS_ESCAPED = new Set(['"', '+', ',', ';', '<', '>', '\\'])

/**
 * A valid attribute type is either a "descr" (letter, then letters/digits/
 * hyphens) or a numeric OID. RFC 4512 §1.4.
 */
const ATTRIBUTE_TYPE = /^(?:[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)+)$/

/** One `type=value` pair. A compound RDN holds several, joined by `+`. */
export interface RelativeDistinguishedName {
  readonly type: string
  readonly value: string
}

/**
 * Escapes a single attribute value for safe inclusion in a DN.
 *
 * Escapes the always-special characters, a leading `#`, leading and trailing
 * spaces, and NUL. Everything else — including non-ASCII — is left intact,
 * which RFC 4514 permits and which keeps names in non-Latin scripts readable.
 */
export function escapeDistinguishedNameValue(value: string): string {
  let out = ''

  for (let i = 0; i < value.length; i += 1) {
    const char = value[i] as string
    const isFirst = i === 0
    const isLast = i === value.length - 1

    if (char === '\0') {
      out += '\\00'
    } else if (ALWAYS_ESCAPED.has(char)) {
      out += `\\${char}`
    } else if (char === '#' && isFirst) {
      out += '\\#'
    } else if (char === ' ' && (isFirst || isLast)) {
      out += '\\ '
    } else {
      out += char
    }
  }

  return out
}

/**
 * Splits a DN string into its RDN components, honouring backslash escapes.
 *
 * A naive `dn.split(',')` breaks on the common `CN=Doe\, John` form. This walks
 * the string so an escaped separator stays part of its value.
 */
function splitUnescaped(input: string, separators: Set<string>): string[] {
  const parts: string[] = []
  let current = ''
  let escaped = false

  for (const char of input) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === '\\') {
      current += char
      escaped = true
      continue
    }
    if (separators.has(char)) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }

  // A DN ending in a lone backslash is malformed; surface it rather than
  // silently dropping the dangling escape.
  if (escaped) {
    throw new InvalidDistinguishedNameError(input)
  }

  parts.push(current)
  return parts
}

/** Reverses RFC 4514 escaping for a single attribute value. */
function unescapeValue(value: string): string {
  let out = ''
  let i = 0

  while (i < value.length) {
    const char = value[i] as string

    if (char !== '\\') {
      out += char
      i += 1
      continue
    }

    const next = value[i + 1]
    if (next === undefined) {
      throw new InvalidDistinguishedNameError(value)
    }

    // `\` may be followed by two hex digits, or by the literal character.
    const hex = value.slice(i + 1, i + 3)
    if (/^[0-9a-fA-F]{2}$/.test(hex)) {
      out += String.fromCharCode(Number.parseInt(hex, 16))
      i += 3
    } else {
      out += next
      i += 2
    }
  }

  return out
}

/**
 * Parses a distinguished name into its components.
 *
 * @throws {InvalidDistinguishedNameError} if the input is not a well-formed DN.
 */
export function parseDistinguishedName(dn: string): RelativeDistinguishedName[][] {
  if (typeof dn !== 'string' || dn.trim() === '') {
    throw new InvalidDistinguishedNameError(String(dn))
  }

  const rdns = splitUnescaped(dn, new Set([','])).map((rdn) => {
    const pairs = splitUnescaped(rdn, new Set(['+'])).map((pair) => {
      // Only the FIRST `=` separates type from value; later ones belong to the
      // value. This is why offset-based approaches go wrong.
      const equals = pair.indexOf('=')
      if (equals <= 0) {
        throw new InvalidDistinguishedNameError(dn)
      }

      const type = pair.slice(0, equals).trim()
      const rawValue = pair.slice(equals + 1)

      if (!ATTRIBUTE_TYPE.test(type)) {
        throw new InvalidDistinguishedNameError(dn)
      }

      return { type, value: unescapeValue(rawValue.trim()) }
    })

    if (pairs.length === 0) {
      throw new InvalidDistinguishedNameError(dn)
    }
    return pairs
  })

  if (rdns.length === 0) {
    throw new InvalidDistinguishedNameError(dn)
  }

  return rdns
}

/**
 * Reports whether a value is a well-formed distinguished name.
 *
 * The predicate this replaces was `/(([^=]+=.+),?)+/gi`, which matched any
 * string containing an `=` anywhere — so `user=x` and even `a=b` were treated
 * as DNs, and a username containing `=` took a completely different code path
 * than intended. Its nested quantifier was also a ReDoS candidate.
 *
 * This version answers the question by attempting a real parse.
 */
export function isDistinguishedName(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') {
    return false
  }

  try {
    parseDistinguishedName(value)
    return true
  } catch {
    return false
  }
}

/**
 * Normalises a DN for comparison: lowercased attribute types, trimmed and
 * consistently-escaped values, no incidental whitespace between components.
 *
 * Active Directory treats DNs case-insensitively, so string equality on raw
 * DNs produces false negatives that are painful to debug. Group membership
 * checks compare through this.
 */
export function normalizeDistinguishedName(dn: string): string {
  return parseDistinguishedName(dn)
    .map((rdn) =>
      rdn
        .map(({ type, value }) => `${type.toLowerCase()}=${escapeDistinguishedNameValue(value).toLowerCase()}`)
        .sort()
        .join('+'),
    )
    .join(',')
}

/** Compares two distinguished names for semantic equality. */
export function distinguishedNamesEqual(a: string, b: string): boolean {
  try {
    return normalizeDistinguishedName(a) === normalizeDistinguishedName(b)
  } catch {
    return false
  }
}
