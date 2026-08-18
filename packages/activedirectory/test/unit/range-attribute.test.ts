/**
 * Ported from `node-activedirectory2`'s `test/rangeAttribute.test.js`
 * (MIT, © 2014 George Heeres).
 *
 * The original assertions are preserved verbatim in intent — they are the
 * conformance oracle for the range-retrieval port. Cases below the ported block
 * cover behaviour the original left untested, including two defects fixed
 * during the port.
 */

import { describe, expect, it } from 'vitest'

import { RangeAttribute } from '../../src/range/RangeAttribute.js'

describe('RangeAttribute (ported conformance)', () => {
  it('determines whether ranges are present', () => {
    expect(RangeAttribute.hasRangeAttributes({})).toBe(false)
    expect(RangeAttribute.hasRangeAttributes({ 'member;range=0-5': {} })).toBe(true)
  })

  it('parses an attribute string with a range', () => {
    const parsed = RangeAttribute.fromString('member;range=0-5')

    expect(parsed).not.toBeNull()
    expect(parsed?.attributeName).toBe('member')
    expect(parsed?.low).toBe(0)
    expect(parsed?.high).toBe(5)
  })

  it('parses multiple range attributes', () => {
    const ranges = RangeAttribute.getRangeAttributes({
      'member;range=0-5': {},
      'foo;range=100-200': {},
    })

    expect(ranges).toHaveLength(2)
    expect(ranges[0]).toMatchObject({ attributeName: 'member', low: 0, high: 5 })
    expect(ranges[1]).toMatchObject({ attributeName: 'foo', low: 100, high: 200 })
  })

  it('gets the next range for an attribute', () => {
    const next = RangeAttribute.fromString('member;range=0-2')?.next()

    expect(next).not.toBeNull()
    expect(next?.attributeName).toBe('member')
    expect(next?.low).toBe(3)
    expect(next?.high).toBe(6)
  })

  it('recognises the end of a range', () => {
    const range = RangeAttribute.fromString('member;range=5-*')

    expect(range?.low).toBe(5)
    expect(range?.high).toBeNull()
    expect(range?.isComplete()).toBe(true)
  })
})

describe('RangeAttribute (beyond the original)', () => {
  it('returns null for a non-range attribute instead of throwing', () => {
    // Upstream indexed the regex match without a null check, so this threw
    // `TypeError: Cannot read property '1' of null`.
    expect(RangeAttribute.fromString('member')).toBeNull()
    expect(RangeAttribute.fromString('')).toBeNull()
    expect(RangeAttribute.fromString('member;range=')).toBeNull()
    expect(RangeAttribute.fromString('member;range=a-b')).toBeNull()
  })

  it('distinguishes a window ending at zero from a completed range', () => {
    // Upstream used `parseInt(match[3], 10) || null`, so a high bound of 0
    // became null — indistinguishable from `*`, i.e. "complete".
    const zeroBound = RangeAttribute.fromString('member;range=0-0')

    expect(zeroBound?.high).toBe(0)
    expect(zeroBound?.isComplete()).toBe(false)
  })

  it('ignores non-range keys when collecting ranges from an entry', () => {
    const ranges = RangeAttribute.getRangeAttributes({
      cn: 'Group',
      member: [],
      'member;range=0-1499': {},
    })

    expect(ranges).toHaveLength(1)
    expect(ranges[0]?.attributeName).toBe('member')
  })

  it('stops when the window cannot advance', () => {
    expect(RangeAttribute.fromString('member;range=5-*')?.next()).toBeNull()
    expect(new RangeAttribute('member', 5, 5).next()).toBeNull()
  })

  it('round-trips through toString', () => {
    expect(RangeAttribute.fromString('member;range=0-1499')?.toString()).toBe('member;range=0-1499')
    expect(RangeAttribute.fromString('member;range=1500-*')?.toString()).toBe('member;range=1500-*')
  })

  it('advances by a constant window, matching the server-side cap', () => {
    // Each step asks for as many values as the last returned. AD's MaxValRange
    // (1500 by default) truncates anything larger, so this is the real ceiling
    // rather than a missed optimisation.
    const first = RangeAttribute.fromString('member;range=0-1499')
    const second = first?.next()
    const third = second?.next()

    expect(second).toMatchObject({ low: 1500, high: 3000 })
    expect(third).toMatchObject({ low: 3001, high: 4501 })

    // Window size is invariant after the first step.
    expect((third?.high ?? 0) - (third?.low ?? 0)).toBe((second?.high ?? 0) - (second?.low ?? 0))
  })

  it('walks a large attribute to completion without looping forever', () => {
    let range = RangeAttribute.fromString('member;range=0-1499')
    let requests = 1

    while (range && !range.isComplete() && (range.high ?? 0) < 100_000) {
      range = range.next()
      requests += 1
    }

    // ~67 round trips for 100k members is inherent to MaxValRange.
    expect(requests).toBeGreaterThan(50)
    expect(requests).toBeLessThan(80)
  })
})
