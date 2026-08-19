/**
 * Filter decoding and evaluation for the mock directory.
 *
 * Only the filter types this library actually emits are implemented — equality,
 * presence, substring, and the and/or/not combinators — plus AD's
 * `LDAP_MATCHING_RULE_IN_CHAIN` extensible match, which the recursive
 * membership operations depend on.
 */

import type { BerReader } from '@ldapjs/asn1'

import type { FixtureEntry } from './fixture.js'

const FILTER = {
  AND: 0xa0,
  OR: 0xa1,
  NOT: 0xa2,
  EQUALITY: 0xa3,
  SUBSTRINGS: 0xa4,
  GREATER_OR_EQUAL: 0xa5,
  LESS_OR_EQUAL: 0xa6,
  PRESENT: 0x87,
  APPROX: 0xa8,
  EXTENSIBLE: 0xa9,
} as const

/** AD's "member of chain" matching rule, used for recursive membership. */
export const MATCHING_RULE_IN_CHAIN = '1.2.840.113556.1.4.1941'

export type ParsedFilter =
  | { kind: 'and' | 'or'; filters: ParsedFilter[] }
  | { kind: 'not'; filter: ParsedFilter }
  | { kind: 'equality'; attribute: string; value: string }
  | { kind: 'present'; attribute: string }
  | { kind: 'substring'; attribute: string; initial?: string; any: string[]; final?: string }
  | { kind: 'extensible'; attribute: string; rule: string; value: string }
  | { kind: 'unsupported' }

/** Decodes a filter from the current position of a BER reader. */
export function parseFilter(reader: BerReader): ParsedFilter {
  const tag = reader.peek()

  switch (tag) {
    case FILTER.AND:
    case FILTER.OR: {
      reader.readSequence()
      const end = reader.offset + reader.length
      const filters: ParsedFilter[] = []
      while (reader.offset < end) {
        filters.push(parseFilter(reader))
      }
      return { kind: tag === FILTER.AND ? 'and' : 'or', filters }
    }

    case FILTER.NOT: {
      reader.readSequence()
      return { kind: 'not', filter: parseFilter(reader) }
    }

    case FILTER.EQUALITY: {
      reader.readSequence()
      return { kind: 'equality', attribute: reader.readString(), value: reader.readString() }
    }

    case FILTER.PRESENT: {
      return { kind: 'present', attribute: reader.readString(FILTER.PRESENT) }
    }

    case FILTER.SUBSTRINGS: {
      reader.readSequence()
      const attribute = reader.readString()
      reader.readSequence()
      const end = reader.offset + reader.length

      let initial: string | undefined
      let final: string | undefined
      const any: string[] = []

      while (reader.offset < end) {
        const part = reader.peek()
        const value = reader.readString(part)
        if (part === 0x80) initial = value
        else if (part === 0x81) any.push(value)
        else if (part === 0x82) final = value
      }

      return {
        kind: 'substring',
        attribute,
        ...(initial !== undefined ? { initial } : {}),
        any,
        ...(final !== undefined ? { final } : {}),
      }
    }

    case FILTER.EXTENSIBLE: {
      reader.readSequence()
      const end = reader.offset + reader.length
      let rule = ''
      let attribute = ''
      let value = ''

      while (reader.offset < end) {
        const part = reader.peek()
        if (part === 0x81) rule = reader.readString(0x81)
        else if (part === 0x82) attribute = reader.readString(0x82)
        else if (part === 0x83) value = reader.readString(0x83)
        else if (part === 0x84) reader.readBoolean()
        else break
      }

      return { kind: 'extensible', attribute, rule, value }
    }

    default: {
      // Skip whatever this is so parsing can continue.
      reader.readSequence()
      return { kind: 'unsupported' }
    }
  }
}

/** Evaluates a decoded filter against a directory entry. */
export function entryMatchesFilter(
  entry: FixtureEntry,
  filter: ParsedFilter,
  allEntries?: FixtureEntry[],
): boolean {
  switch (filter.kind) {
    case 'and':
      return filter.filters.every((child) => entryMatchesFilter(entry, child, allEntries))

    case 'or':
      return filter.filters.some((child) => entryMatchesFilter(entry, child, allEntries))

    case 'not':
      return !entryMatchesFilter(entry, filter.filter, allEntries)

    case 'present':
      return valuesOf(entry, filter.attribute).length > 0

    case 'equality': {
      // The DN is not stored as an attribute but is addressable as one.
      if (filter.attribute.toLowerCase() === 'dn') {
        return entry.dn.toLowerCase() === filter.value.toLowerCase()
      }

      // A matching rule may be written into the attribute descriptor itself —
      // `member:1.2.840.113556.1.4.1941:=<dn>` — rather than sent as an
      // extensible-match PDU. Active Directory accepts both, and ldapts emits
      // the first, so a matcher that only understands the PDU form silently
      // fails every recursive membership query.
      const chainMatch = /^(.+):1\.2\.840\.113556\.1\.4\.1941:$/i.exec(filter.attribute)
      if (chainMatch) {
        return matchesInChain(entry, chainMatch[1] as string, filter.value, allEntries ?? [])
      }

      const wanted =
        filter.attribute.toLowerCase() === 'objectcategory'
          ? resolveObjectCategory(filter.value)
          : filter.value.toLowerCase()

      return valuesOf(entry, filter.attribute).some((value) => value.toLowerCase() === wanted)
    }

    case 'substring': {
      return valuesOf(entry, filter.attribute).some((raw) => {
        const value = raw.toLowerCase()
        let cursor = 0

        if (filter.initial !== undefined) {
          if (!value.startsWith(filter.initial.toLowerCase())) return false
          cursor = filter.initial.length
        }

        for (const part of filter.any) {
          const index = value.indexOf(part.toLowerCase(), cursor)
          if (index === -1) return false
          cursor = index + part.length
        }

        if (filter.final !== undefined) {
          const suffix = filter.final.toLowerCase()
          if (!value.endsWith(suffix)) return false
          if (value.length - suffix.length < cursor) return false
        }

        return true
      })
    }

    case 'extensible': {
      // Only the in-chain rule is meaningful here; anything else degrades to a
      // plain equality match, which is the closest honest approximation.
      if (filter.rule !== MATCHING_RULE_IN_CHAIN) {
        return valuesOf(entry, filter.attribute).some(
          (value) => value.toLowerCase() === filter.value.toLowerCase(),
        )
      }
      return matchesInChain(entry, filter.attribute, filter.value, allEntries ?? [])
    }

    default:
      return false
  }
}

/**
 * Resolves AD's in-chain matching rule.
 *
 * Walks the membership graph transitively, tracking visited DNs — the fixture
 * contains a deliberate `grpa` ↔ `grpb` cycle that would otherwise hang.
 */
function matchesInChain(
  entry: FixtureEntry,
  attribute: string,
  target: string,
  allEntries: FixtureEntry[],
): boolean {
  const byDn = new Map(allEntries.map((candidate) => [candidate.dn.toLowerCase(), candidate]))
  const seen = new Set<string>()
  const queue = valuesOf(entry, attribute).map((value) => value.toLowerCase())

  while (queue.length > 0) {
    const dn = queue.shift() as string
    if (seen.has(dn)) continue
    seen.add(dn)

    if (dn === target.toLowerCase()) return true

    const next = byDn.get(dn)
    if (next) {
      queue.push(...valuesOf(next, attribute).map((value) => value.toLowerCase()))
    }
  }

  return false
}

/**
 * Expands an `objectCategory` shorthand to the DN it names.
 *
 * Active Directory resolves a bare class name in an `objectCategory` filter to
 * that class's `defaultObjectCategory` DN, which is why `(objectCategory=User)`
 * matches entries whose stored category is `CN=Person,CN=Schema,…`. Without
 * emulating this, every category-scoped filter silently matches nothing —
 * exactly the sort of "works against real AD, fails against the test double"
 * gap that makes a mock worse than useless.
 */
function resolveObjectCategory(value: string): string {
  const shorthand: Record<string, string> = {
    user: 'cn=person,cn=schema,cn=configuration,dc=domain,dc=com',
    person: 'cn=person,cn=schema,cn=configuration,dc=domain,dc=com',
    group: 'cn=group,cn=schema,cn=configuration,dc=domain,dc=com',
  }

  return shorthand[value.toLowerCase()] ?? value.toLowerCase()
}

function valuesOf(entry: FixtureEntry, attribute: string): string[] {
  const key = Object.keys(entry.attributes).find(
    (candidate) => candidate.toLowerCase() === attribute.toLowerCase(),
  )
  if (key === undefined) return []

  const value = entry.attributes[key]
  if (value === undefined) return []
  return Array.isArray(value) ? value : [value]
}
