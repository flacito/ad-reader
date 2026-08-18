# Contributing

Thanks for considering a contribution. This document covers what you need to be
productive quickly, and the two design invariants that are not up for casual
revision.

## Getting set up

Requires Node ≥ 22 and pnpm 10.

```bash
git clone https://github.com/flacito/activedirectory2.git
cd activedirectory2
pnpm install
pnpm check     # lint + typecheck + test — the same gates CI runs
```

Useful scripts:

| Command | Does |
| --- | --- |
| `pnpm build` | Build all packages (dual ESM + CJS) |
| `pnpm test` | Run the full suite against the in-process mock LDAP server |
| `pnpm --filter @flacito/activedirectory test:watch` | Watch mode |
| `pnpm lint` / `pnpm lint:fix` | ESLint, including the invariant rules |
| `pnpm typecheck` | `tsc --noEmit`, strict |

No live Active Directory is needed. The test suite spins up a mock LDAP server
with a realistic AD schema fixture on an ephemeral port.

## The two invariants

Contributions that break these will be declined, so it saves us both time to
know them up front.

### This library is read-only

No `add`, `del`, `modify`, `modifyDN`, `compare`, or `exop` — ever. This is a
deliberate scope boundary, not an unfinished feature. Users rely on being able
to say "this library is incapable of modifying our directory," which is a
property worth more than the convenience of a write API.

If you need writes, use `ldapts` directly alongside this library.

### Filters are never built by string manipulation

Use `escapeFilter` from `ldapts`, or the helpers in
[`src/filters/build.ts`](packages/activedirectory/src/filters/build.ts):

```ts
// Correct
import { escapeFilter } from 'ldapts'
const filter = escapeFilter`(sAMAccountName=${username})`

// Rejected by lint, and rightly so
const filter = `(sAMAccountName=${username})`
const filter = '(sAMAccountName=' + username + ')'
```

The library this one replaces did exactly that second thing, which meant a
username of `*` matched the entire directory. See
[`docs/SECURITY-NOTES.md`](docs/SECURITY-NOTES.md).

## Making a change

1. Branch from `main`.
2. Write the test first where practical. For anything touching filters, DN
   parsing, or escaping, add a **property-based** test (`fast-check`) rather
   than only example-based ones — the interesting inputs are the ones nobody
   thought of.
3. Keep `pnpm check` green.
4. Use [Conventional Commits](https://www.conventionalcommits.org/) —
   `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`. Release notes are
   generated from these.
5. Open a PR and fill in the template.

## Porting from the original library

Some code is derived from `node-activedirectory2` (MIT, © 2014 George Heeres) —
the range-retrieval algorithm, the mock server's schema fixtures, and the
behavioural test corpus. If you port more, the licence requires the notice
travel with it: add a header naming the origin, as the existing ported files do.

Note that upstream behaviour is the conformance target but not the correctness
target. Where upstream was wrong — the double-backslash escaping, for instance —
we deviate deliberately and document why in the test.

## Reporting security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
