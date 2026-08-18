/**
 * Types for `@ldapjs/asn1`, which ships none.
 *
 * Only the surface the mock directory uses is declared. This is test-only
 * infrastructure, so the declaration lives beside its consumer rather than
 * being published.
 */
declare module '@ldapjs/asn1' {
  export class BerReader {
    constructor(buffer: Buffer)
    /** Bytes consumed so far. */
    readonly offset: number
    /** Length of the most recently read TLV's value. */
    readonly length: number
    /** Tag of the next element, without consuming it. */
    peek(): number
    /** Reads a sequence header; returns its tag, not an offset. */
    readSequence(tag?: number): number
    readInt(): number
    readBoolean(): boolean
    readEnumeration(): number
    readString(tag?: number, asBuffer?: boolean): string
  }

  export class BerWriter {
    constructor(options?: { size?: number; growthFactor?: number })
    readonly buffer: Buffer
    startSequence(tag?: number): void
    endSequence(): void
    writeInt(value: number, tag?: number): void
    writeBoolean(value: boolean, tag?: number): void
    writeEnumeration(value: number, tag?: number): void
    writeString(value: string, tag?: number): void
    writeBuffer(buffer: Buffer, tag?: number): void
  }
}
