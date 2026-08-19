# Security notes: what was wrong, and what AD Reader replaced it with

This project exists because the library it replaces had defects that could not
be patched out without rewriting its foundation. This document records them
specifically, because "we rewrote it, trust us" is not a security argument.

All line references are to
[`RenTechAdmin/node-activedirectory2`](https://github.com/RenTechAdmin/node-activedirectory2)
at its final commit (`42a7c4d`, September 2024).

---

## 1. LDAP filter injection

**Where:** `lib/components/utilities.js:151-155`

```js
return '(&(objectCategory=User)(|(sAMAccountName=' +
  username +
  ')(userPrincipalName=' +
  username +
  ')))'
```

The username is concatenated straight into the filter with no escaping. The same
pattern appears for groups at `lib/components/utilities.js:64`.

**Impact.** A username of `*` produces
`(|(sAMAccountName=*)(userPrincipalName=*))` — a filter matching every account in
the directory. `findUser('*')` therefore returns an arbitrary user, and
`userExists('*')` returns `true`. Payloads containing `)(` can close the current
clause and append their own, so an attacker controlling a login field can rewrite
the query being executed.

**What replaced it.** Filters are constructed from `ldapts` `Filter` *objects*, never
strings. A value is assigned to `EqualityFilter.value`, where it is a value and
cannot become syntax. There is no string to escape, and therefore no escaping to
get wrong.

An ESLint rule (`no-restricted-syntax`) rejects template-literal and
concatenated filter construction, so the pattern cannot return casually.

**How it is verified.** `test/security/filter-injection.test.ts` builds filters from
adversarial inputs, serialises them, parses them back, and asserts the resulting
tree has exactly the expected node types and arity. An injected clause changes the
tree structurally. Property-based tests (`fast-check`, 6,000 generated cases)
search the input space rather than relying on a fixed payload list.

---

## 2. Escaping that did not escape

**Where:** `lib/components/utilities.js:295-303`

```js
case '*':
  char = '\\\\2A'
  break
case '(':
  char = '\\\\28'
  break
```

In JavaScript, `'\\\\2A'` is the four-character string `\\2A` — a *double*
backslash followed by `2A`. RFC 4515 requires a single backslash: `\2a`. A double
backslash escapes the backslash itself, leaving the special character live.

Immediately adjacent, at `lib/components/utilities.js:290` and `:304`, escaping for
backslash and `#` is commented out entirely:

```js
/*  backslash should be escaped, but doing it breaks the unittest
case '\\':
  char = '\\\\'
  break
 */
```

**Impact.** The one defence the library had against injection did not work, and
the comment records that a failing test was resolved by disabling the fix rather
than correcting the test.

**What replaced it.** A correct RFC 4514 implementation in `src/dn/index.ts`, which
escapes by codepoint rather than by byte offset. Round-trip properties are
asserted over arbitrary Unicode input.

---

## 3. Offset-based DN parsing

**Where:** `lib/components/utilities.js:285`

```js
const compvalue = component[i].substr(3)
```

The code assumes every attribute type is exactly three characters (`CN=`). Any
other length — `OU=`, `street=`, `objectClass=` — escapes the wrong substring.
Splitting on `,` (line 273) also breaks the common `CN=Doe\, John` form, patched
afterwards by a heuristic that re-joins components not matching `/^(CN|OU|DC)=/i`.

**What replaced it.** A real parser that walks the string honouring backslash and
hex escapes, treats only the first `=` as the type/value separator, validates
attribute types against RFC 4512, and supports compound RDNs.

---

## 4. Over-permissive DN detection, with a ReDoS shape

**Where:** `lib/components/utilities.js:185`

```js
const regex = /(([^=]+=.+),?)+/gi
```

**Impact.** This matches any string containing an `=` anywhere, so
`user=x` — or a username containing `=` — was treated as a distinguished name and
took a different code path than intended. The nested quantifier over an
overlapping character class is also a classic catastrophic-backtracking shape.

**What replaced it.** `isDistinguishedName()` answers by attempting a real parse.
A regression test asserts a pathological 4,000-character input returns in under
250 ms.

---

## 5. Credentials written to logs

**Where:** `lib/activedirectory.js:248-249`, `:921`, `:951-953`

```js
log.trace('authenticate(%j,%s)', username, isPasswordLoggingEnabled ? password : '********')
```

A module-level flag causes plaintext passwords to be written to the log stream.

**What replaced it.** No such code path exists. There is no flag, because there is
no branch that could log a credential. Credentials are never passed to the logger.

---

## 6. Silent downgrade to anonymous bind

**Where:** `lib/activedirectory.js:205`, `:213`, `:221`

```js
bindCredentials: options.password || '',
```

**Impact.** A missing password — an unset environment variable, a typo in a config
key — becomes an empty-password simple bind, which is an *anonymous* bind. The
application then runs with anonymous privileges and fails later with a confusing
permissions error rather than an authentication one.

Relatedly, `authenticate()` guarded empty input with `if ((!username) || (!password))`
(`lib/activedirectory.js:924`), which is correct for `''` but treats a
whitespace-only password as valid input.

**What replaced it.** Configuration validation rejects a username without a
password and tells you to set `anonymous: true` if that is what you meant.
`authenticate()` rejects empty credentials before opening a socket, and a test
asserts the directory receives no operation at all in that case.

---

## 7. Process-global mutable configuration

**Where:** `lib/activedirectory.js:54-84`

```js
let defaultAttributes, originalDefaultAttributes
defaultAttributes = originalDefaultAttributes = { user: [...], group: [...] }
// ...
ActiveDirectory.defaultAttributes = defaultAttributes
```

**Impact.** Reassignable statics backed by module-level `let` bindings. One
instance changing its defaults changed them for every other instance in the
process — including instances owned by unrelated code in the same application.

**What replaced it.** Configuration is resolved once per instance and frozen.
There are no mutable module-level bindings.

---

## 8. The dependency tree

`npm audit` on the final lockfile reported **44 advisories (4 critical, 25 high)**.
`engines` declared `node >= 4`.

The root cause is not neglect but structure: `ldapjs` is
[decommissioned](https://www.npmjs.com/package/ldapjs), so there was no upgrade
path. This project depends on `ldapts`, giving a runtime tree of two packages
(`ldapts` → `strict-event-emitter-types`).

`ldapjs` remains as a **dev-only** dependency, used solely by the test suite's mock
server. CI gates on `npm audit --omit=dev`, which proves it never reaches consumers.

---

## Reporting

If you find a defect in *this* library, please follow [SECURITY.md](../SECURITY.md).
Both guarantees — read-only access and closed injection — are things we want to
hear about if they can be broken.
