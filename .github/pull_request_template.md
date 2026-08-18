## What this changes

<!-- A sentence or two. Link the issue if there is one. -->

## Why

<!-- The problem being solved. -->

## Checklist

- [ ] `npm run check` passes (lint, typecheck, tests)
- [ ] Tests added or updated for the change
- [ ] Anything touching filters, DN parsing, or escaping has a **property-based** test
- [ ] Public API changes are reflected in the README and types
- [ ] Commits follow [Conventional Commits](https://www.conventionalcommits.org/)

## Invariants

Confirm these still hold — both are enforced by CI, so this is a prompt rather than a promise:

- [ ] No LDAP write operation is reachable (`add`/`del`/`modify`/`modifyDN`/`compare`/`exop`)
- [ ] No filter is built by string concatenation or bare interpolation
