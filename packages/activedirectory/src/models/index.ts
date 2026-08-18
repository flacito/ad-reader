/**
 * Directory object shapes.
 *
 * The library this replaces exposed `User` and `Group` as prototype objects
 * that simply absorbed whatever the directory returned, so callers had no idea
 * what was present without inspecting a live result. These are interfaces with
 * the attributes the default queries actually request typed explicitly, plus an
 * index signature for the rest — schemas vary between forests, and pretending
 * otherwise would be worse than admitting it.
 */

/** Any value an LDAP attribute can carry once decoded. */
export type AttributeValue = Buffer | string | string[]

/** Attributes common to every directory object. */
export interface DirectoryEntry {
  /** Distinguished name. Always present. */
  dn: string
  /**
   * Attributes beyond those typed below, exactly as the directory returned.
   *
   * `Group[]` is part of the union because membership-resolving operations
   * attach a `groups` array to the entry alongside the raw LDAP attributes.
   */
  [attribute: string]: AttributeValue | Group[] | number | undefined
}

/**
 * A user object.
 *
 * Only `dn` is guaranteed. Everything else depends on what the caller asked for
 * and what the directory chose to return, which is why they are all optional —
 * a type that lies about presence is worse than one that makes you check.
 */
export interface User extends DirectoryEntry {
  cn?: string
  distinguishedName?: string
  displayName?: string
  description?: string
  comment?: string
  employeeID?: string
  givenName?: string
  initials?: string
  mail?: string
  sn?: string
  sAMAccountName?: string
  userPrincipalName?: string
  whenCreated?: string
  /** Windows FILETIME; `0` or absent means not locked out. */
  lockoutTime?: string
  /** Windows FILETIME; `0` means the password must be changed at next logon. */
  pwdLastSet?: string
  /** Bit field — see {@link UserAccountControl}. */
  userAccountControl?: string
  /** Populated when group membership was requested. */
  groups?: Group[]
}

/** A group object. */
export interface Group extends DirectoryEntry {
  cn?: string
  distinguishedName?: string
  description?: string
  objectCategory?: string
  /** Populated when group membership was requested. */
  groups?: Group[]
}

/**
 * `userAccountControl` bit flags.
 *
 * Provided because the single most common question asked of a directory —
 * "is this account usable?" — is otherwise a magic-number lookup. See
 * {@link isAccountDisabled} and {@link isAccountLockedOut}.
 */
export const UserAccountControl = {
  SCRIPT: 0x0001,
  ACCOUNTDISABLE: 0x0002,
  HOMEDIR_REQUIRED: 0x0008,
  LOCKOUT: 0x0010,
  PASSWD_NOTREQD: 0x0020,
  PASSWD_CANT_CHANGE: 0x0040,
  ENCRYPTED_TEXT_PWD_ALLOWED: 0x0080,
  TEMP_DUPLICATE_ACCOUNT: 0x0100,
  NORMAL_ACCOUNT: 0x0200,
  INTERDOMAIN_TRUST_ACCOUNT: 0x0800,
  WORKSTATION_TRUST_ACCOUNT: 0x1000,
  SERVER_TRUST_ACCOUNT: 0x2000,
  DONT_EXPIRE_PASSWORD: 0x10000,
  MNS_LOGON_ACCOUNT: 0x20000,
  SMARTCARD_REQUIRED: 0x40000,
  TRUSTED_FOR_DELEGATION: 0x80000,
  NOT_DELEGATED: 0x100000,
  USE_DES_KEY_ONLY: 0x200000,
  DONT_REQ_PREAUTH: 0x400000,
  PASSWORD_EXPIRED: 0x800000,
  TRUSTED_TO_AUTH_FOR_DELEGATION: 0x1000000,
} as const

/**
 * Whether the account is disabled.
 *
 * Returns `undefined` when `userAccountControl` was not retrieved, so callers
 * can distinguish "not disabled" from "we did not ask".
 */
export function isAccountDisabled(user: User): boolean | undefined {
  const raw = user.userAccountControl
  if (raw === undefined) return undefined

  const flags = Number(raw)
  return Number.isNaN(flags) ? undefined : (flags & UserAccountControl.ACCOUNTDISABLE) !== 0
}

/**
 * Whether the account is currently locked out.
 *
 * AD stores `lockoutTime` as a Windows FILETIME, using `0` for "not locked".
 * Returns `undefined` when the attribute was not retrieved.
 */
export function isAccountLockedOut(user: User): boolean | undefined {
  const raw = user.lockoutTime
  if (raw === undefined) return undefined

  const value = Number(raw)
  return Number.isNaN(value) ? undefined : value > 0
}

/**
 * Converts a binary `objectSID` to its canonical `S-1-5-21-…` string form.
 *
 * Derived from `node-activedirectory2` (MIT, © 2014 George Heeres), with bounds
 * checking added — the original read fixed offsets from the buffer without
 * verifying its length, so a short or malformed SID threw a range error from
 * deep inside the parser rather than reporting a bad value.
 */
export function binarySidToString(sid: Buffer): string {
  if (sid.length < 8) {
    throw new RangeError(`objectSID must be at least 8 bytes, received ${sid.length}`)
  }

  const revision = sid.readUInt8(0)
  // 48-bit big-endian identifier authority, split across a u16 and a u32.
  const authority = 0x100000000 * sid.readUInt16BE(2) + sid.readUInt32BE(4)
  const parts: (number | string)[] = ['S', revision, authority]

  // Sub-authorities are little-endian u32s filling the remainder.
  for (let offset = 8; offset + 4 <= sid.length; offset += 4) {
    parts.push(sid.readUInt32LE(offset))
  }

  return parts.join('-')
}
