import { describe, expect, it } from 'vitest'

import {
  binarySidToString,
  isAccountDisabled,
  isAccountLockedOut,
  UserAccountControl,
  type User,
} from '../../src/models/index.js'

const user = (attributes: Partial<User>): User => ({ dn: 'CN=Test,DC=example,DC=com', ...attributes })

describe('isAccountDisabled', () => {
  it('reports a disabled account', () => {
    expect(
      isAccountDisabled(
        user({
          userAccountControl: String(
            UserAccountControl.NORMAL_ACCOUNT | UserAccountControl.ACCOUNTDISABLE,
          ),
        }),
      ),
    ).toBe(true)
  })

  it('reports an enabled account', () => {
    expect(isAccountDisabled(user({ userAccountControl: String(UserAccountControl.NORMAL_ACCOUNT) }))).toBe(
      false,
    )
  })

  it('distinguishes "not disabled" from "we did not ask"', () => {
    // A boolean here would be a lie: the attribute was never retrieved, so the
    // honest answer is that we do not know.
    expect(isAccountDisabled(user({}))).toBeUndefined()
  })

  it('returns undefined for a non-numeric value', () => {
    expect(isAccountDisabled(user({ userAccountControl: 'not-a-number' }))).toBeUndefined()
  })

  it('ignores unrelated flags', () => {
    const flags =
      UserAccountControl.NORMAL_ACCOUNT |
      UserAccountControl.DONT_EXPIRE_PASSWORD |
      UserAccountControl.SMARTCARD_REQUIRED

    expect(isAccountDisabled(user({ userAccountControl: String(flags) }))).toBe(false)
  })
})

describe('isAccountLockedOut', () => {
  it('treats a zero lockoutTime as not locked', () => {
    // AD uses 0 rather than absence for "never locked".
    expect(isAccountLockedOut(user({ lockoutTime: '0' }))).toBe(false)
  })

  it('treats a non-zero FILETIME as locked', () => {
    expect(isAccountLockedOut(user({ lockoutTime: '133500000000000000' }))).toBe(true)
  })

  it('returns undefined when the attribute was not retrieved', () => {
    expect(isAccountLockedOut(user({}))).toBeUndefined()
  })

  it('returns undefined for a non-numeric value', () => {
    expect(isAccountLockedOut(user({ lockoutTime: 'never' }))).toBeUndefined()
  })
})

describe('binarySidToString', () => {
  /** Builds a well-formed SID buffer for `S-1-5-21-a-b-c-rid`. */
  function sid(subAuthorities: number[]): Buffer {
    const buffer = Buffer.alloc(8 + subAuthorities.length * 4)
    buffer.writeUInt8(1, 0) // revision
    buffer.writeUInt8(subAuthorities.length, 1)
    buffer.writeUInt16BE(0, 2)
    buffer.writeUInt32BE(5, 4) // NT authority
    subAuthorities.forEach((value, index) => buffer.writeUInt32LE(value, 8 + index * 4))
    return buffer
  }

  it('renders the canonical string form', () => {
    expect(binarySidToString(sid([21, 1000, 2000, 1105]))).toBe('S-1-5-21-1000-2000-1105')
  })

  it('handles the well-known Everyone SID', () => {
    const everyone = Buffer.alloc(12)
    everyone.writeUInt8(1, 0)
    everyone.writeUInt8(1, 1)
    everyone.writeUInt16BE(0, 2)
    everyone.writeUInt32BE(1, 4)
    everyone.writeUInt32LE(0, 8)

    expect(binarySidToString(everyone)).toBe('S-1-1-0')
  })

  it('reads sub-authorities little-endian and the authority big-endian', () => {
    // Getting these endiannesses the wrong way round produces a plausible-looking
    // but completely wrong SID, so assert a value where the two differ visibly.
    expect(binarySidToString(sid([0x01020304]))).toBe('S-1-5-16909060')
  })

  it('rejects a buffer too short to hold a header', () => {
    // The original read fixed offsets without checking the length, so a
    // truncated SID threw an opaque range error from inside the parser.
    expect(() => binarySidToString(Buffer.alloc(4))).toThrow(/at least 8 bytes/)
  })

  it('ignores trailing bytes that do not form a whole sub-authority', () => {
    const ragged = Buffer.concat([sid([21, 1000]), Buffer.from([0x01, 0x02])])
    expect(binarySidToString(ragged)).toBe('S-1-5-21-1000')
  })
})
