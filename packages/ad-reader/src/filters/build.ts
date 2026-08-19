/**
 * LDAP search filter construction.
 *
 * Every filter in this library is built here, from `ldapts` Filter objects.
 * That choice is the whole defence against filter injection, and it is worth
 * being explicit about why it beats escaping.
 *
 * Escaping is a *string* discipline: you build a string and hope every
 * interpolation point was escaped. Miss one and you have a vulnerability that
 * looks exactly like working code. The library that inspired this one had
 * precisely that bug — `'(&(objectCategory=User)(|(sAMAccountName=' + username`
 * — so a username of `*` produced a filter matching every account in the
 * directory.
 *
 * Filter *objects* are a structural discipline. A value goes into
 * `EqualityFilter.value`, where it is a value and can never be anything else.
 * There is no string for it to break out of, so injection is not "escaped" —
 * it is unrepresentable. `toString()` and the BER encoder handle escaping at
 * the boundary.
 *
 * This is why the ESLint config bans untagged interpolating template literals
 * in this directory outright.
 */

import { AndFilter, EqualityFilter, type Filter, NotFilter, OrFilter, PresenceFilter } from 'ldapts'

import { isDistinguishedName } from '../dn/index.js'
import { ConfigurationError } from '../errors.js'

/**
 * Active Directory object categories, matched against the `objectCategory`
 * attribute.
 */
export const OBJECT_CATEGORY = {
  user: 'User',
  group: 'Group',
  person: 'Person',
} as const

/** Builds `(attribute=value)`, with `value` treated strictly as data. */
export function equals(attribute: string, value: Buffer | string): Filter {
  return new EqualityFilter({ attribute, value })
}

/** Builds `(attribute=*)` — an existence check. */
export function present(attribute: string): Filter {
  return new PresenceFilter({ attribute })
}

/** Builds `(&(a)(b)…)`, collapsing the single-child case. */
export function all(...filters: Filter[]): Filter {
  const present = filters.filter(Boolean)
  if (present.length === 1) return present[0] as Filter
  return new AndFilter({ filters: present })
}

/** Builds `(|(a)(b)…)`, collapsing the single-child case. */
export function any(...filters: Filter[]): Filter {
  const present = filters.filter(Boolean)
  if (present.length === 1) return present[0] as Filter
  return new OrFilter({ filters: present })
}

/** Builds `(!(filter))`. */
export function not(filter: Filter): Filter {
  return new NotFilter({ filter })
}

/**
 * Matches every user object.
 *
 * Filters on `objectClass` rather than `objectCategory`, which matters more
 * than it looks. `(objectCategory=User)` works against Active Directory only
 * because AD resolves the bare class name to that class's
 * `defaultObjectCategory` DN. Every other LDAP server — including the
 * OpenLDAP-backed simulators people test against — stores `objectCategory` as a
 * plain string and compares it literally, so the shorthand matches nothing at
 * all. The failure is silent: a lookup returns zero results rather than an
 * error.
 *
 * @param excludeComputers - Adds `(!(objectClass=computer))`. Required on real
 * Active Directory, where `computer` is a subclass of `user` and machine
 * accounts would otherwise be returned as people.
 *
 * This is **not** safe to enable unconditionally. On a directory whose schema
 * does not define `computer`, that filter item evaluates to *Undefined* per
 * RFC 4511 §4.5.1, and `NOT Undefined` is also Undefined — so the enclosing
 * `AND` matches nothing and every user lookup silently returns empty. The
 * caller decides, based on whether the directory is actually AD.
 */
export function allUsersFilter({ excludeComputers = false } = {}): Filter {
  return excludeComputers
    ? all(equals('objectClass', 'user'), not(equals('objectClass', 'computer')))
    : equals('objectClass', 'user')
}

/** Matches every group object. Portable across AD and OpenLDAP alike. */
export function allGroupsFilter(): Filter {
  return equals('objectClass', 'group')
}

/**
 * A filter matching a user by any of the identifiers an operator would
 * plausibly type: `sAMAccountName`, `userPrincipalName`, or a full DN.
 *
 * An empty identifier throws rather than matching everything. That is a
 * deliberate departure from the library this replaces, which returned a bare
 * `(objectCategory=User)` for empty input — so a lookup driven by an empty form
 * field quietly returned the entire directory instead of nothing. "Match all"
 * is a legitimate operation, but it should be something you *ask* for, which is
 * what {@link allUsersFilter} is. Reaching it by accident is a footgun.
 *
 * @param username - Untrusted input. Safe to pass directly; it becomes a
 * filter *value*, never filter syntax.
 * @throws {ConfigurationError} if `username` is empty or whitespace.
 */
export function userFilter(username: string, options?: { excludeComputers?: boolean }): Filter {
  assertNonEmptyIdentifier(username, 'username')
  const isUser = allUsersFilter(options)

  if (isDistinguishedName(username)) {
    return all(isUser, equals('distinguishedName', username))
  }

  return all(
    isUser,
    any(equals('sAMAccountName', username), equals('userPrincipalName', username)),
  )
}

/**
 * A filter matching a group by `cn` or by full DN.
 *
 * As with {@link userFilter}, empty input throws instead of matching every
 * group. Use {@link allGroupsFilter} when you mean all groups.
 *
 * @param groupName - Untrusted input, treated strictly as a value.
 * @throws {ConfigurationError} if `groupName` is empty or whitespace.
 */
export function groupFilter(groupName: string): Filter {
  assertNonEmptyIdentifier(groupName, 'groupName')
  const isGroup = allGroupsFilter()

  if (isDistinguishedName(groupName)) {
    return all(isGroup, equals('distinguishedName', groupName))
  }

  return all(isGroup, equals('cn', groupName))
}

/**
 * Rejects identifiers that would otherwise widen a lookup into a directory
 * dump. Whitespace-only counts as empty: AD ignores surrounding whitespace, so
 * `' '` is not a meaningful account name, but it *is* truthy in JavaScript —
 * exactly the kind of gap a `if (!username)` guard misses.
 */
function assertNonEmptyIdentifier(value: string, parameterName: string): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigurationError(
      parameterName +
        ' must be a non-empty string. If you intended to match every object, call ' +
        'allUsersFilter()/allGroupsFilter(), or use the findUsers()/findGroups() list ' +
        'operations explicitly.',
    )
  }
}

/** A filter matching the entry with exactly this distinguished name. */
export function distinguishedNameFilter(dn: string): Filter {
  return equals('distinguishedName', dn)
}

/**
 * AD's "member of chain" matching rule.
 *
 * Appending it to an attribute name makes the directory resolve the whole
 * membership chain server-side, in one round trip. It is dramatically faster
 * than fetching each group and recursing client-side, and — importantly — it
 * cannot hang on a membership cycle, which a naive client-side walk will.
 *
 * It is an Active Directory extension. Against another LDAP server it will
 * simply match nothing, so callers needing portability should pass
 * `recursive: false`.
 */
export const MATCHING_RULE_IN_CHAIN = '1.2.840.113556.1.4.1941'

/**
 * Attribute descriptors carrying the in-chain matching rule.
 *
 * Written out in full rather than interpolated: this directory forbids
 * untagged template literals precisely so that nothing which ends up in a
 * filter is ever assembled at runtime, and these are attribute names that go
 * into filters.
 */
const MEMBER_IN_CHAIN = 'member:1.2.840.113556.1.4.1941:'
const MEMBER_OF_IN_CHAIN = 'memberOf:1.2.840.113556.1.4.1941:'

/**
 * Matches groups that contain `memberDN` — i.e. "which groups is this in?".
 *
 * Queries the group's forward `member` attribute.
 */
export function hasMemberFilter(memberDN: string, recursive = false): Filter {
  return equals(recursive ? MEMBER_IN_CHAIN : 'member', memberDN)
}

/**
 * Matches entries that belong to `groupDN` — i.e. "who is in this group?".
 *
 * Queries the member's back-link `memberOf` attribute. This is the mirror of
 * {@link hasMemberFilter}; which one you want depends on which side of the
 * relationship you are standing on.
 */
export function memberOfFilter(groupDN: string, recursive = false): Filter {
  return equals(recursive ? MEMBER_OF_IN_CHAIN : 'memberOf', groupDN)
}
