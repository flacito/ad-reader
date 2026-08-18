/**
 * Active Directory range retrieval.
 *
 * Derived from `node-activedirectory2` (MIT, © 2014 George Heeres) — the
 * windowing algorithm and its observable behaviour are preserved so the ported
 * conformance tests still apply. Types were added and two latent defects fixed
 * (see `fromString`).
 *
 * Background: AD caps how many values it returns for a multi-valued attribute
 * (MaxValRange, 1500 by default). Past that it renames the attribute in the
 * response — `member` comes back as `member;range=0-1499` — and you must ask
 * again for the next window. A client that ignores this silently truncates
 * group membership at 1500, which is the kind of bug that surfaces as "why is
 * this one person not in the group" years later.
 *
 * @see https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-adts/e3ba0f1d-2b3d-4b1d-8b1e-56ffea0ffa15
 */

/** `[attribute];range=[low]-[high]`, where high may be `*`. */
const RANGE_PATTERN = /^([^;]+);range=(\d+)-(\d+|\*)$/i

export class RangeAttribute {
  /** The underlying attribute name, with the range specifier stripped. */
  readonly attributeName: string

  /** First index in this window. */
  readonly low: number

  /**
   * Last index in this window, or `null` when the server returned `*`.
   *
   * `null` means "this is the final window" — the directory has no more values
   * to give. It reads backwards at first glance, which is why {@link isComplete}
   * exists to say it out loud.
   */
  readonly high: number | null

  constructor(attributeName: string, low: number, high: number | null) {
    this.attributeName = attributeName
    this.low = low
    this.high = high
  }

  /**
   * Parses a range specifier such as `member;range=0-1499`.
   *
   * @returns the parsed attribute, or `null` if the string is not a range
   * specifier. Upstream indexed into the regex match without checking it, so a
   * non-range attribute threw a TypeError instead of being reported as "not a
   * range".
   */
  static fromString(value: string): RangeAttribute | null {
    const match = RANGE_PATTERN.exec(value)
    if (!match) {
      return null
    }

    const [, attributeName, low, high] = match as unknown as [string, string, string, string]

    return new RangeAttribute(
      attributeName,
      Number.parseInt(low, 10),
      // `*` marks the final window. Note `high` of `0` is a legitimate value —
      // upstream's `parseInt(...) || null` collapsed it to null, conflating
      // "window ends at index 0" with "no more values".
      high === '*' ? null : Number.parseInt(high, 10),
    )
  }

  /** Whether a string is a range retrieval specifier. */
  static isRangeAttribute(attribute: string): boolean {
    return RANGE_PATTERN.test(attribute)
  }

  /** Whether any key of `entry` is a range specifier. */
  static hasRangeAttributes(entry: Record<string, unknown>): boolean {
    return Object.keys(entry).some((key) => RangeAttribute.isRangeAttribute(key))
  }

  /** Every range specifier present on `entry`, in key order. */
  static getRangeAttributes(entry: Record<string, unknown>): RangeAttribute[] {
    return Object.keys(entry)
      .map((key) => RangeAttribute.fromString(key))
      .filter((range): range is RangeAttribute => range !== null)
  }

  /**
   * Whether the directory has returned every value for this attribute.
   *
   * True when the server answered with `*` as the upper bound.
   */
  isComplete(): boolean {
    return this.high === null
  }

  /**
   * The next window to request, or `null` if this one was the last.
   *
   * The window advances by a constant size: `newHigh - newLow` reduces to
   * `high - low`, so each request asks for as many values as the previous one
   * returned. That is not a missed optimisation. AD's `MaxValRange` (1500 by
   * default) caps how many values a single response can carry, and the server
   * reports the range it actually returned regardless of what was asked for —
   * so a larger window would simply be truncated. Retrieving a 100,000-member
   * group genuinely costs ~67 round trips.
   *
   * The upper bound is therefore advisory. What actually drives the walk is the
   * range the *server* echoes back on each response.
   */
  next(): RangeAttribute | null {
    if (this.high === null || this.high === this.low) {
      return null
    }

    const low = this.high + 1
    // The `+1` when starting from zero accounts for the first window being
    // inclusive of index 0, so the step size stays consistent afterwards.
    const high = this.high + (this.high - this.low) + 1 + (this.low === 0 ? 1 : 0)

    return new RangeAttribute(this.attributeName, low, high)
  }

  /** Renders back to `attribute;range=low-high` form for the next query. */
  toString(): string {
    return `${this.attributeName};range=${this.low}-${this.high ?? '*'}`
  }
}
