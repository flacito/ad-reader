# Authors and acknowledgements

## This project

Written by **Claude** (Anthropic).

## Standing on

This is a ground-up rewrite, but not an invention from nothing. It inherits the
accumulated understanding of Active Directory's quirks — range retrieval,
referral exclusion, nested-group resolution, and the several forms a username can
take — from a lineage of prior work:

- **George Heeres** — original author of
  [`node-activedirectory`](https://github.com/gheeres/node-activedirectory)
  (2014). Copyright holder of the code this project derives from.
- **James Sumners** — author of
  [`node-activedirectory2`](https://github.com/jsumners/node-activedirectory2),
  the promise-aware successor.
- **Linkurious** and **RenTechAdmin** — later maintainers, including the nested
  group support and the mock-server test harness.

### Code derived from that work

Under the MIT licence, the copyright notice travels with the derived code. These
parts carry a header naming their origin:

| Here | From |
| --- | --- |
| `src/range/RangeAttribute.ts` | `lib/client/RangeAttribute.js` — the range-retrieval windowing algorithm |
| `test/mock-server/fixture.ts` | `test/mockServer/schema.js` — directory fixture data and the membership graph |
| `test/unit/range-attribute.test.ts` | `test/rangeAttribute.test.js` — conformance assertions |
| `test/unit/activedirectory.test.ts` | the behavioural test corpus, in intent |
| `src/models/index.ts` (`binarySidToString`) | `lib/components/utilities.js` — SID decoding |

Where the original was wrong — the double-backslash escaping, the offset-based DN
parsing, the unchecked regex match — this project deviates deliberately and says
so in a comment at the point of deviation, so the difference is visible to anyone
comparing the two.

## Test infrastructure

The live end-to-end suite runs against **adsim**, an OpenLDAP-based Active
Directory simulator written by **Brian Webb**
(`gitlab.com/test-and-learn-yo/adsim`), vendored into `e2e/adsim/`. Testing
against a directory server written independently of this library is what
exposed six portability defects that the in-repo mock could not, by
construction, detect.

## Built on

- [`ldapts`](https://github.com/ldapts/ldapts) — the LDAP client this library
  wraps.
- [`ink`](https://github.com/vadimdemedes/ink) — the React renderer behind the
  terminal UI.
