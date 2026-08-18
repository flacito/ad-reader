/**
 * BER message framing for the mock directory server.
 *
 * LDAP runs length-prefixed BER sequences over a raw TCP stream, so a socket
 * `data` event may carry half a message, one message, or three. Everything
 * downstream assumes whole messages, so the framing has to happen first.
 */

/**
 * Reads the total encoded length of the BER message at the start of `buffer`.
 *
 * @returns the message length in bytes, or `null` if the buffer does not yet
 * hold enough data to know.
 */
export function berMessageLength(buffer: Buffer): number | null {
  // Need at least a tag byte and a length byte.
  if (buffer.length < 2) return null

  // Every LDAP message is a universal constructed SEQUENCE.
  if (buffer[0] !== 0x30) {
    throw new Error(`Expected a BER SEQUENCE (0x30), received 0x${buffer[0]?.toString(16)}`)
  }

  const lengthByte = buffer[1] as number

  // Short form: the byte is the length.
  if ((lengthByte & 0x80) === 0) {
    return 2 + lengthByte
  }

  // Long form: low 7 bits give how many bytes hold the length.
  const lengthOfLength = lengthByte & 0x7f
  if (lengthOfLength === 0 || lengthOfLength > 4) {
    throw new Error(`Unsupported BER length encoding: ${lengthOfLength} bytes`)
  }
  if (buffer.length < 2 + lengthOfLength) return null

  let length = 0
  for (let i = 0; i < lengthOfLength; i += 1) {
    length = (length << 8) | (buffer[2 + i] as number)
  }

  return 2 + lengthOfLength + length
}

/**
 * Accumulates socket chunks and emits complete BER messages.
 *
 * Kept as a tiny class rather than inline in the connection handler because
 * partial-read bugs are miserable to diagnose, and this way the logic is
 * testable on its own.
 */
export class MessageFramer {
  #buffer: Buffer = Buffer.alloc(0)

  /** Appends a chunk and returns whatever complete messages are now available. */
  push(chunk: Buffer): Buffer[] {
    this.#buffer = Buffer.concat([this.#buffer, chunk])
    const messages: Buffer[] = []

    for (;;) {
      const length = berMessageLength(this.#buffer)
      if (length === null || this.#buffer.length < length) break

      messages.push(this.#buffer.subarray(0, length))
      this.#buffer = this.#buffer.subarray(length)
    }

    return messages
  }

  /** Bytes buffered but not yet forming a complete message. */
  get pending(): number {
    return this.#buffer.length
  }
}
