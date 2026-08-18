/**
 * A read-only Active Directory client.
 *
 * @packageDocumentation
 */

export { ActiveDirectory, type FindResult } from './ActiveDirectory.js'

export {
  ActiveDirectoryError,
  AuthenticationError,
  ConfigurationError,
  ConnectionError,
  InvalidDistinguishedNameError,
  SearchError,
} from './errors.js'

export type {
  ActiveDirectoryOptions,
  Logger,
  MembershipOptions,
  SearchOptions,
  SearchScope,
} from './types.js'

export {
  binarySidToString,
  isAccountDisabled,
  isAccountLockedOut,
  UserAccountControl,
} from './models/index.js'

export type { AttributeValue, DirectoryEntry, Group, User } from './models/index.js'

/**
 * Filter builders.
 *
 * Exported so callers can compose their own filters *safely*. Note that the
 * public API accepts `Filter` objects rather than filter strings — that is the
 * mechanism by which injection is prevented, so please build filters with
 * these rather than assembling strings.
 */
export {
  all,
  allGroupsFilter,
  allUsersFilter,
  any,
  distinguishedNameFilter,
  equals,
  groupFilter,
  hasMemberFilter,
  MATCHING_RULE_IN_CHAIN,
  memberOfFilter,
  OBJECT_CATEGORY,
  present,
  userFilter,
} from './filters/build.js'

export {
  distinguishedNamesEqual,
  escapeDistinguishedNameValue,
  isDistinguishedName,
  normalizeDistinguishedName,
  parseDistinguishedName,
  type RelativeDistinguishedName,
} from './dn/index.js'

export { RangeAttribute } from './range/RangeAttribute.js'

export { DEFAULT_ATTRIBUTES, DEFAULT_PAGE_SIZE } from './client/connection.js'

/** Re-exported from ldapts so callers need not depend on it directly. */
export type { Entry, Filter } from 'ldapts'
