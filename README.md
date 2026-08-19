<div align="center">

# AD Reader

**A read-only Active Directory client for Node.js.**
TypeScript-native, promise-first, and structurally incapable of modifying your directory.

[![CI](https://github.com/flacito/ad-reader/actions/workflows/ci.yml/badge.svg)](https://github.com/flacito/ad-reader/actions/workflows/ci.yml)
[![CodeQL](https://github.com/flacito/ad-reader/actions/workflows/codeql.yml/badge.svg)](https://github.com/flacito/ad-reader/actions/workflows/codeql.yml)
[![npm version](https://img.shields.io/npm/v/@flacito/ad-reader.svg)](https://www.npmjs.com/package/@flacito/ad-reader)
[![npm downloads](https://img.shields.io/npm/dm/@flacito/ad-reader.svg)](https://www.npmjs.com/package/@flacito/ad-reader)
[![provenance](https://img.shields.io/badge/npm-provenance-blue)](https://docs.npmjs.com/generating-provenance-statements)

[![node](https://img.shields.io/node/v/@flacito/ad-reader)](https://nodejs.org)
[![types](https://img.shields.io/npm/types/@flacito/ad-reader)](https://www.typescriptlang.org)
[![license](https://img.shields.io/npm/l/@flacito/ad-reader.svg)](LICENSE)
[![runtime deps](https://img.shields.io/badge/runtime%20deps-1-brightgreen)](#why-this-exists)
[![read-only](https://img.shields.io/badge/directory%20access-read--only-brightgreen)](SECURITY.md)

[Quick start](#quick-start) · [Why this exists](#why-this-exists) · [API](#api) · [TUI](#terminal-ui) · [Migrating](docs/MIGRATION.md) · [Security](SECURITY.md)

</div>

---

## The intent

Active Directory is not the future. Nobody is arguing otherwise.

But "not the future" and "not still running your company" are very different
statements, and plenty of shops are living in the gap between them. Manufacturing
plants, hospitals, credit unions, universities, local government, the long tail of
firms whose IT budget is a rounding error. The identity migration is on a roadmap.
The roadmap slips. Meanwhile the payroll app still needs to know whether someone is
in `Finance-Approvers`, and it needs to know that today.

**AD Reader exists to keep that working, safely, until the sunset finally comes.**

The library everyone reached for is at the end of its life: it sits on `ldapjs`,
which is formally decommissioned, and its final dependency tree carries 44 known
advisories. That is not a maintenance problem anyone can fix — there is no version
to upgrade to. So teams get a choice between shipping known-vulnerable
dependencies and rewriting an integration nobody wants to touch, in service of a
system they are trying to leave.

This is meant to be the boring third option. Swap one import, keep your code, and
have your scanner go quiet.

The design follows from that goal:

- **It reads and nothing else.** Directory writes are unreachable, not merely
  unused, so a security review of a legacy integration can stop at "this cannot
  modify anything."
- **The dependency tree is two packages.** Less to audit each quarter, less to
  break the build when an advisory lands.
- **A compatibility layer, so migration is one line.** Nobody should have to
  rewrite working code to stop shipping CVEs.
- **It works against non-AD directories too.** When you *do* migrate — to Samba,
  to an LDAP-backed IdP, to whatever comes next — the queries keep working. The
  end-to-end suite runs against a non-AD server precisely to prove that.

Keeping the lights on is real engineering work. It deserves tools that are
maintained, and it deserves not to be a security liability while you wait.

---

## Quick start

```bash
npm install @flacito/ad-reader
```

```ts
import { ActiveDirectory } from '@flacito/ad-reader'

const ad = new ActiveDirectory({
  url: 'ldaps://dc1.example.com',
  baseDN: 'DC=example,DC=com',
  username: 'service@example.com',
  password: process.env.AD_PASSWORD,
})

// Authenticate someone
const ok = await ad.authenticate('jdoe@example.com', password)

// Look things up
const user = await ad.findUser('jdoe')
const group = await ad.findGroup('Domain Admins')
const members = await ad.getUsersForGroup('Domain Admins')

// Ask the question you actually care about
if (await ad.isUserMemberOf('jdoe', 'Domain Admins')) {
  // …
}

await ad.dispose()
```

Nested groups are resolved by default, server-side, in a single round trip.

## Why this exists

AD Reader is a ground-up rewrite inspired by [`node-activedirectory2`](https://github.com/RenTechAdmin/node-activedirectory2), which many of us have shipped for years and which is no longer maintainable. Its foundation, `ldapjs`, is [formally decommissioned](https://www.npmjs.com/package/ldapjs) — so there is no version to upgrade *to*, and every dependency-bump path dead-ends.

The differences that matter:

|  | Before | Here |
| --- | --- | --- |
| Runtime dependencies | tree carrying **44 advisories** (4 critical) | **1** (`ldapts`) |
| LDAP foundation | `ldapjs` — decommissioned | `ldapts` — actively maintained |
| Filter injection | username interpolated into filter strings | **structurally impossible** — filters are objects |
| Username `*` | matched **every account in the directory** | matches an account named `*` |
| Empty username | returned the entire directory | throws |
| Types | none | TypeScript, `strict`, no `any` on the surface |
| Write operations | none, by convention | none, **by construction** |
| Credential logging | behind a flag | no such code path exists |
| TLS verification | inherited | on by default, opt-out is explicit |
| Config isolation | process-global mutable statics | frozen, per instance |
| API | callbacks | promises (+ a callback shim) |

The specific defects, with line references, are catalogued in [`docs/SECURITY-NOTES.md`](docs/SECURITY-NOTES.md).

### It cannot write to your directory

Not "does not" — *cannot*. `add`, `del`, `modify`, `modifyDN`, `compare` and `exop` are unreachable, enforced at four levels: the internal client's type never exposes them and the raw `ldapts` client is never handed out; an ESLint rule rejects any call to one; a test walks the public surface and asserts none exist; and the test suite's mock directory asserts it receives **zero write PDUs** across every operation the library offers.

If you need writes, use `ldapts` directly alongside this library. That is a feature.

### Injection is closed by construction

Filters are built from `Filter` *objects*, never assembled as strings:

```ts
// A value goes here, where it is a value and can be nothing else.
new EqualityFilter({ attribute: 'sAMAccountName', value: username })
```

There is no string for a payload to break out of, so injection is not escaped — it is unrepresentable. Verified with property-based tests that generate adversarial input and assert the **parsed filter tree** keeps its exact shape and arity: an injected clause changes the tree, so injection fails structurally rather than depending on anyone having guessed the right attack string.

## API

Every method is `async`. Full signatures ship with the types.

| Method | Returns |
| --- | --- |
| `authenticate(username, password)` | `boolean` — `false` for bad credentials, throws only on real failures |
| `findUser(username, opts?)` | `User \| undefined` |
| `findUsers(opts?)` | `User[]` |
| `findGroup(name, opts?)` | `Group \| undefined` |
| `findGroups(opts?)` | `Group[]` |
| `userExists(username)` / `groupExists(name)` | `boolean` |
| `isUserMemberOf(username, group, opts?)` | `boolean` |
| `getGroupMembershipForUser(username, opts?)` | `Group[]` |
| `getGroupMembershipForGroup(name, opts?)` | `Group[]` |
| `getUsersForGroup(name, opts?)` | `User[]` |
| `find({ filter, ...opts })` | `{ users, groups, other }` |
| `getRootDSE(attributes?)` | `Entry \| undefined` |
| `dispose()` | closes the shared connection |

### Options

```ts
new ActiveDirectory({
  url: 'ldaps://dc1.example.com',   // required
  baseDN: 'DC=example,DC=com',      // required
  username, password,               // or: anonymous: true
  startTls: true,                   // upgrade a plaintext connection
  pageSize: 1000,
  timeout: 30_000,
  logger: pino(),                   // credentials are never passed to it
})
```

Large groups are handled automatically: paged searches and AD range retrieval (`member;range=0-1499`) are reassembled transparently, so a 5,000-member group returns 5,000 members rather than silently truncating at 1,500.

## Terminal UI

```bash
npx @flacito/ad-reader-tui
```

A read-only explorer built with Ink and React — search users and groups, inspect attributes, list group members, check nested membership, test authentication, and view the root DSE.

```
Active Directory Explorer
ldaps://dc1.example.com · DC=example,DC=com

❯ Find users          — search by name, UPN, or DN
  Find groups         — search by cn or DN
  Group members       — who belongs to a group
  Check membership    — is a user in a group
  Test authentication — verify credentials bind
  Root DSE            — server capabilities

↑↓ to move · Enter to select · q to quit          read-only
```

Passwords are prompted and held only for the session — never written to the config file.

## Migrating

Existing `node-activedirectory2` code keeps working by changing one import:

```diff
- const ActiveDirectory = require('activedirectory2')
+ const ActiveDirectory = require('@flacito/ad-reader/compat')
```

The callback API, argument overloading included, is reproduced. Three behaviours are deliberately *not* reproduced, because they were the bugs — see [`docs/MIGRATION.md`](docs/MIGRATION.md).

## Requirements

Node.js **≥ 22**. Ships dual ESM and CommonJS builds with full type declarations.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). No live directory is needed — the test suite runs against an in-process mock AD server with a realistic schema fixture.

```bash
npm install && npm run check
```

There is also a live end-to-end suite that runs against a real LDAP server in Docker (`npm run e2e:up && npm run test:e2e`). It exists because a mock written alongside a library agrees with whatever that library assumes — the live suite is what catches assumptions that are wrong, and it has already found six defects the mock suite passed. See [e2e/README.md](e2e/README.md).

## Credits

Inspired by [`node-activedirectory2`](https://github.com/RenTechAdmin/node-activedirectory2), and through it the original [`node-activedirectory`](https://github.com/gheeres/node-activedirectory) by **George Heeres**, with later work by **James Sumners** and **Linkurious**. This project is a rewrite rather than a fork, but it inherits their hard-won knowledge of Active Directory's quirks — range retrieval, referral handling, and the many shapes a username can take — and it uses their behavioural test corpus as its conformance oracle.

Those projects are MIT licensed, and their notice travels with the code derived from them. See [LICENSE](LICENSE).

## License

MIT © Claude (Anthropic)
