import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
  distinguishedNamesEqual,
  escapeDistinguishedNameValue,
  isDistinguishedName,
  normalizeDistinguishedName,
  parseDistinguishedName,
} from '../../src/dn/index.js'
import { InvalidDistinguishedNameError } from '../../src/errors.js'

describe('isDistinguishedName', () => {
  it.each([
    'CN=Test User,OU=Users,DC=domain,DC=com',
    'cn=test,dc=domain,dc=com',
    'CN=Doe\\, John,OU=Users,DC=domain,DC=com',
    'OU=Special Users,DC=domain,DC=com',
    '2.5.4.3=value,DC=domain,DC=com',
  ])('accepts %j', (dn) => {
    expect(isDistinguishedName(dn)).toBe(true)
  })

  it.each([
    // The predicate this replaces, /(([^=]+=.+),?)+/gi, matched every one of
    // these — so a username containing `=` silently took the DN code path.
    'username',
    'user@domain.com',
    '=novalue',
    '*',
    '*)(uid=*',
    'a b c',
    '',
    '   ',
    '1abc=value',
  ])('rejects %j', (value) => {
    expect(isDistinguishedName(value)).toBe(false)
  })

  it('rejects non-strings without throwing', () => {
    for (const value of [null, undefined, 42, {}, [], true]) {
      expect(isDistinguishedName(value)).toBe(false)
    }
  })

  it('is not vulnerable to catastrophic backtracking', () => {
    // Upstream's nested-quantifier regex was a ReDoS candidate. A pathological
    // input must still return promptly.
    const pathological = `${'a='.repeat(2000)}${'b'.repeat(2000)}`
    const started = performance.now()

    isDistinguishedName(pathological)

    expect(performance.now() - started).toBeLessThan(250)
  })
})

describe('parseDistinguishedName', () => {
  it('splits components', () => {
    expect(parseDistinguishedName('CN=Test,OU=Users,DC=domain,DC=com')).toEqual([
      [{ type: 'CN', value: 'Test' }],
      [{ type: 'OU', value: 'Users' }],
      [{ type: 'DC', value: 'domain' }],
      [{ type: 'DC', value: 'com' }],
    ])
  })

  it('keeps an escaped comma inside its value', () => {
    // The naive `dn.split(',')` breaks precisely here.
    expect(parseDistinguishedName('CN=Doe\\, John,OU=Users')).toEqual([
      [{ type: 'CN', value: 'Doe, John' }],
      [{ type: 'OU', value: 'Users' }],
    ])
  })

  it('treats only the first = as the separator', () => {
    // Offset-based parsing (upstream used substr(3)) mangles this.
    expect(parseDistinguishedName('CN=a=b=c,DC=com')).toEqual([
      [{ type: 'CN', value: 'a=b=c' }],
      [{ type: 'DC', value: 'com' }],
    ])
  })

  it('handles attribute types that are not three characters long', () => {
    // The hardcoded `substr(3)` assumed `CN=`; anything else escaped the wrong
    // substring.
    expect(parseDistinguishedName('street=1 Main St,DC=com')).toEqual([
      [{ type: 'street', value: '1 Main St' }],
      [{ type: 'DC', value: 'com' }],
    ])
  })

  it('parses compound RDNs', () => {
    expect(parseDistinguishedName('CN=Test+OU=Sales,DC=com')).toEqual([
      [
        { type: 'CN', value: 'Test' },
        { type: 'OU', value: 'Sales' },
      ],
      [{ type: 'DC', value: 'com' }],
    ])
  })

  it('decodes hex escapes', () => {
    expect(parseDistinguishedName('CN=\\23hash,DC=com')[0]?.[0]?.value).toBe('#hash')
  })

  it.each(['', '   ', 'novalue', 'CN=ok,bad', 'CN=trailing\\'])('throws on %j', (bad) => {
    expect(() => parseDistinguishedName(bad)).toThrow(InvalidDistinguishedNameError)
  })
})

describe('escapeDistinguishedNameValue', () => {
  it('escapes the characters RFC 4514 requires', () => {
    expect(escapeDistinguishedNameValue('a,b')).toBe('a\\,b')
    expect(escapeDistinguishedNameValue('a+b')).toBe('a\\+b')
    expect(escapeDistinguishedNameValue('a"b')).toBe('a\\"b')
    expect(escapeDistinguishedNameValue('a\\b')).toBe('a\\\\b')
    expect(escapeDistinguishedNameValue('a<b>c')).toBe('a\\<b\\>c')
    expect(escapeDistinguishedNameValue('a;b')).toBe('a\\;b')
  })

  it('escapes a leading hash and edge spaces only', () => {
    expect(escapeDistinguishedNameValue('#lead')).toBe('\\#lead')
    expect(escapeDistinguishedNameValue('mid#dle')).toBe('mid#dle')
    expect(escapeDistinguishedNameValue(' lead')).toBe('\\ lead')
    expect(escapeDistinguishedNameValue('trail ')).toBe('trail\\ ')
    expect(escapeDistinguishedNameValue('a b')).toBe('a b')
  })

  it('escapes NUL as a hex pair', () => {
    expect(escapeDistinguishedNameValue('a\0b')).toBe('a\\00b')
  })

  it('uses a single backslash, not a double one', () => {
    // Upstream emitted `\\2A` — two backslashes then `2A` — which escapes the
    // backslash and leaves the special character live.
    const escaped = escapeDistinguishedNameValue('a,b')

    expect(escaped).not.toContain('\\\\,')
    expect(escaped.indexOf('\\')).toBe(1)
  })

  it('leaves non-ASCII intact', () => {
    expect(escapeDistinguishedNameValue('Müller')).toBe('Müller')
    expect(escapeDistinguishedNameValue('日本語')).toBe('日本語')
  })

  it('round-trips through parse for arbitrary values', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (value) => {
        const dn = `CN=${escapeDistinguishedNameValue(value)},DC=com`
        // A value that is only whitespace normalises away on parse; skip those.
        fc.pre(value.trim() === value && value !== '')

        return parseDistinguishedName(dn)[0]?.[0]?.value === value
      }),
      { numRuns: 1000 },
    )
  })
})

describe('DN comparison', () => {
  it('compares case-insensitively, as Active Directory does', () => {
    expect(
      distinguishedNamesEqual('CN=Test,DC=domain,DC=com', 'cn=test,dc=DOMAIN,dc=com'),
    ).toBe(true)
  })

  it('ignores incidental whitespace around components', () => {
    expect(distinguishedNamesEqual('CN=Test, DC=com', 'CN=Test,DC=com')).toBe(true)
  })

  it('does not treat different DNs as equal', () => {
    expect(distinguishedNamesEqual('CN=A,DC=com', 'CN=B,DC=com')).toBe(false)
    expect(distinguishedNamesEqual('CN=A,DC=com', 'CN=A,DC=net')).toBe(false)
  })

  it('returns false rather than throwing on malformed input', () => {
    expect(distinguishedNamesEqual('not a dn', 'CN=A,DC=com')).toBe(false)
  })

  it('orders compound RDN pairs consistently', () => {
    expect(normalizeDistinguishedName('CN=a+OU=b,DC=com')).toBe(
      normalizeDistinguishedName('OU=b+CN=a,DC=com'),
    )
  })
})
