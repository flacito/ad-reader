# Migrating from node-activedirectory2

Two routes. Pick based on how much code you have.

## Route 1: change one line

```diff
- const ActiveDirectory = require('activedirectory2')
+ const ActiveDirectory = require('@flacito/activedirectory/compat')
```

The callback API is reproduced, including the `(opts, arg, callback)` argument
overloading. Most codebases need nothing else.

```js
const ad = new ActiveDirectory(config)

ad.authenticate(username, password, (err, ok) => { /* … */ })
ad.findUser('jdoe', (err, user) => { /* … */ })
ad.findUser({ attributes: ['cn'] }, 'jdoe', (err, user) => { /* … */ })
ad.isUserMemberOf('jdoe', 'Domain Admins', (err, isMember) => { /* … */ })
```

### Three behaviours deliberately not reproduced

These were the bugs, so reproducing them would defeat the point.

**1. An empty username throws instead of returning the directory.**

```js
ad.findUser('', cb)   // before: every user in the directory
                      // now:    Error — "username must be a non-empty string"
```

If a lookup is driven by user input, check the field before calling. If you
genuinely want every user, call `findUsers()`, which says so.

**2. Wildcards are literal.**

```js
ad.findUser('*', cb)  // before: an arbitrary user (filter matched everything)
                      // now:    undefined — no account is named "*"
```

Code relying on the old behaviour to enumerate users should call `findUsers()`.

**3. Configuration errors surface immediately.**

A `username` without a `password` now throws at construction rather than silently
binding anonymously. Set `anonymous: true` if that was the intent.

### Also new in the compat layer

- `ad.dispose(cb)` closes the shared connection. The original leaked one per
  instance; calling this is good hygiene, though not required.
- `ad.promises` exposes the modern API on the same instance, so you can migrate
  file by file rather than all at once.

## Route 2: use the modern API

```ts
import { ActiveDirectory } from '@flacito/activedirectory'

const ad = new ActiveDirectory({
  url: 'ldaps://dc1.example.com',
  baseDN: 'DC=example,DC=com',
  username: 'service@example.com',
  password: process.env.AD_PASSWORD,
})

const user = await ad.findUser('jdoe')
await ad.dispose()
```

### Method mapping

| Before | Now |
| --- | --- |
| `authenticate(u, p, cb)` | `await authenticate(u, p)` |
| `findUser(opts, u, cb)` | `await findUser(u, opts)` |
| `findUsers(opts, incl, cb)` | `await findUsers(opts)` |
| `findGroup(opts, g, cb)` | `await findGroup(g, opts)` |
| `findGroups(opts, cb)` | `await findGroups(opts)` |
| `userExists(opts, u, cb)` | `await userExists(u, opts)` |
| `groupExists(opts, g, cb)` | `await groupExists(g, opts)` |
| `isUserMemberOf(opts, u, g, cb)` | `await isUserMemberOf(u, g, opts)` |
| `getUsersForGroup(opts, g, cb)` | `await getUsersForGroup(g, opts)` |
| `getGroupMembershipForUser(opts, u, cb)` | `await getGroupMembershipForUser(u, opts)` |
| `getGroupMembershipForGroup(opts, g, cb)` | `await getGroupMembershipForGroup(g, opts)` |
| `getRootDSE(url, attrs, cb)` | `await getRootDSE(attrs)` |
| `find(opts, cb)` | `await find({ filter, ...opts })` |
| `ActiveDirectory.promiseWrapper` | not needed — everything returns a promise |

The options object is unchanged apart from the additions below.

### Notable differences

**`includeMembership` is gone.** Membership is resolved through the dedicated
methods, which use AD's server-side matching rule — one round trip instead of a
client-side walk, and immune to the membership cycles that hang a naive recursion.

```js
// before
ad.findUser({ includeMembership: ['all'] }, 'jdoe', (err, user) => user.groups)

// now
const groups = await ad.getGroupMembershipForUser('jdoe')
```

**`find()` requires a `Filter` object, not a string.** Accepting a string would
reopen the injection surface this library exists to close.

```ts
import { all, equals } from '@flacito/activedirectory'

await ad.find({ filter: all(equals('objectClass', 'user'), equals('department', dept)) })
```

`dept` is untrusted input here and is safe: it becomes a filter value, never
filter syntax.

**New options.**

| Option | Purpose |
| --- | --- |
| `anonymous: true` | Bind without credentials — now explicit |
| `startTls: true` | Upgrade a plaintext connection |
| `insecureSkipTlsVerify` | Disable certificate verification (named to be greppable) |
| `allowPlaintextCredentials` | Silence the plaintext-credentials warning |

**Errors are typed.** `AuthenticationError`, `ConnectionError`,
`ConfigurationError`, `InvalidDistinguishedNameError`, `SearchError` — all
extending `ActiveDirectoryError`, so you can `instanceof` rather than match on
message text.

Note that `authenticate()` still returns `false` for bad credentials rather than
throwing; a rejected password is an expected outcome of an authentication check,
not an exceptional one. Genuine failures — an unreachable directory, a TLS
problem — do throw.

## Checklist

- [ ] Node ≥ 22
- [ ] Swap the import (compat) or migrate call sites (modern)
- [ ] Add `anonymous: true` anywhere you relied on the empty-password fallback
- [ ] Guard lookups driven by user input against empty values
- [ ] Replace `includeMembership` with the membership methods
- [ ] Convert any string filters passed to `find()` into `Filter` objects
- [ ] Call `dispose()` when finished with an instance
- [ ] Check anything that relied on `*` matching every account
