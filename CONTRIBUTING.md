# Contributing

Thanks for considering a contribution. This document covers what you need to be
productive quickly, and the two design invariants that are not up for casual
revision.

## Getting set up

Requires Node ≥ 22 and npm 10 or later. npm workspaces links the two
packages together; no extra tooling is needed.

```bash
git clone https://github.com/flacito/activedirectory2.git
cd activedirectory2
npm install
npm run check   # lint + typecheck + test — the same gates CI runs
```

Useful scripts:

| Command | Does |
| --- | --- |
| `npm run build` | Build all packages (dual ESM + CJS) |
| `npm test` | Run the full suite against the in-process mock LDAP server |
| `npm run test:watch -w @flacito/activedirectory` | Watch mode |
| `npm run lint` / `npm run lint:fix` | ESLint, including the invariant rules |
| `npm run typecheck` | `tsc --noEmit`, strict |

No live Active Directory is needed. The test suite spins up a mock LDAP server
with a realistic AD schema fixture on an ephemeral port.

### Live end-to-end tests

There is a second suite that runs against a real LDAP server in Docker:

```bash
npm run e2e:up      # start the bundled AD simulator
npm run test:e2e    # run the live suite
npm run e2e:down    # tear it down
```

It skips itself if no directory is reachable, so it is safe to run without
Docker. **If you change how filters are built, run it.** The mock server models
Active Directory and therefore agrees with whatever this library assumes; the
live suite is what catches assumptions that are simply wrong. It has already
found six defects that the mock suite passed — see [e2e/README.md](e2e/README.md).

### Two packages, one repository

`packages/activedirectory` is the library; `packages/activedirectory-tui` is the
terminal UI. They are separate published packages on purpose: it keeps React and
Ink out of the library's dependency graph, which is what a consumer's security
scanner reads. A library that does not render anything should not put a React
tree in front of every review.

### One thing to watch: declare what you import

npm hoists dependencies into a flat `node_modules`, so a package can import
something it never declared and it will work locally — right up until it is
installed on its own and does not. If you add an import, add it to that
package's `package.json` too.

CI catches the worst version of this: the `packaging` job packs each workspace
and asserts every dependency in the published manifest is installable from the
registry.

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
3. Keep `npm run check` green.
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
