# Live end-to-end testing

The unit suite runs against an in-process mock server that models Active
Directory. That mock is useful and fast, but it has a structural weakness: it
was written alongside this library, so it agrees with whatever the library
assumes. A mock cannot tell you your assumptions are wrong.

This directory holds an **independently written LDAP server** to test against,
so it can.

## Running it

```bash
npm run e2e:up      # build and start the simulator (Docker required)
npm run test:e2e    # run the live suite against it
npm run e2e:down    # stop it and destroy the volumes
```

The suite skips itself with a clear message if no directory is reachable, so
`npm run test:e2e` is safe to run without Docker.

| Setting | Value |
| --- | --- |
| LDAP | `ldap://127.0.0.1:3389` |
| LDAPS | `ldaps://127.0.0.1:6636` (self-signed) |
| Base DN | `dc=corp,dc=adsim,dc=local` |
| Bind DN | `cn=admin,dc=corp,dc=adsim,dc=local` |
| Password | `P@ssw0rd!` |

High ports are used deliberately: no elevated privileges, and no collision with
a real directory service already listening on 389/636.

### Pointing at a different directory

The suite reads `AD_E2E_URL`, `AD_E2E_BASE_DN`, `AD_E2E_USERNAME`, and
`AD_E2E_PASSWORD`. Running it against a real (read-only!) Active Directory is
the highest-fidelity check available — though the fixture-specific assertions in
`test-e2e/setup.ts` will need adjusting to match your data.

## What it caught

These are not hypothetical. Every one of these passed the mock suite and failed
against a real directory:

| Defect | Consequence |
| --- | --- |
| `(objectCategory=User)` | **Every user lookup returned nothing.** AD resolves the bare class name to a DN; other servers compare it literally. |
| `(!(objectClass=computer))` added unconditionally | **Every user lookup returned nothing** on directories whose schema lacks a `computer` class — an unrecognised value makes the filter item *Undefined*, and `NOT Undefined` is Undefined too (RFC 4511 §4.5.1). |
| `LDAP_MATCHING_RULE_IN_CHAIN` assumed present | `recursive: true` (the default) **silently returned no groups** on non-AD directories. The library now detects AD and falls back to a cycle-safe client-side walk. |
| Filtering on `distinguishedName` | DN lookups found nothing, because that attribute is synthesised by AD and absent elsewhere. Now a base-scoped read, which is portable. |
| `getRootDSE()` requesting only `'*'` | Returned an almost-empty entry: `namingContexts` and friends are *operational* attributes needing `'+'`. |
| `authenticate()` throwing on an unparseable bind name | **A login form was one odd username away from an unhandled exception.** Now returns `false`. |

The common thread is that all six failed *silently and emptily* rather than
loudly, which is precisely the class of bug a self-agreeing mock cannot find.

## The simulator

`adsim/` is a Docker image built on OpenLDAP with Microsoft AD schema
definitions loaded — real MS OIDs, `sAMAccountName`, `userPrincipalName`,
`userAccountControl`, `objectCategory`, `memberOf`, and the rest. It is
populated with 70 users, 300 service accounts, and 40 groups, generated with a
fixed seed so the data is reproducible.

It is vendored here rather than referenced as a submodule so that a public clone
is self-contained and contributors can run the suite without extra access.

**It is a simulator, not Active Directory.** Its differences are the point —
they are what expose portability bugs — but they also mean a green e2e run is
not proof of AD compatibility. Known differences:

- No support for `LDAP_MATCHING_RULE_IN_CHAIN`
- No `objectCategory` shorthand resolution
- No `distinguishedName` attribute
- No range retrieval (`member;range=0-1499`)
- No binding by `userPrincipalName` or `DOMAIN\user`
- No nested groups in the fixture data

Range retrieval and nested-group resolution are therefore covered by the mock
suite, which *can* model them, and the two suites are complementary rather than
redundant.

## Credits

`adsim/` was written by Brian Webb and is vendored from
`gitlab.com/test-and-learn-yo/adsim`.
