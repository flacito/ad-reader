# Security Policy — AD Reader

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.x     | ✅        |

## Reporting a vulnerability

**Please do not open a public issue for security reports.**

Use GitHub's private vulnerability reporting: go to the **Security** tab →
**Report a vulnerability**. That opens a private channel visible only to
maintainers.

Please include a description of the issue, reproduction steps or a proof of
concept, the affected version, and the impact as you see it. You can expect an
initial response within 7 days, an assessment within 14 days, and a released
fix with an advisory and CVE where warranted.

## Design guarantees

This library makes two structural security commitments. If you find a way to
break either one, that is a vulnerability and we want to hear about it.

### 1. It cannot write to your directory

Every operation is read-only. `add`, `del`, `modify`, `modifyDN`, `compare` and
`exop` are unreachable — not merely unused. This is enforced at three levels:

- **Types** — the internal `ReadOnlyClient` never exposes them, and the raw
  `ldapts` client is never handed out.
- **Lint** — an ESLint rule rejects any call to a write verb on a client.
- **Tests + CI** — the export surface is walked and asserted free of write
  operations, the mock LDAP server asserts it receives zero write PDUs across
  the entire suite, and CI greps the built bundle as a final backstop.

A bind is performed for authentication. Nothing else touches your directory.

### 2. Filter injection is closed by construction

LDAP filters are built exclusively through `ldapts`' `escapeFilter` tagged
template and `Filter` classes. String concatenation into a filter is rejected
by lint rule, so the failure mode cannot be reintroduced casually.

This is verified with property-based tests: adversarial inputs (`*`, `)(`,
backslashes, embedded NUL, unicode) are generated and the resulting **parsed
filter tree** is asserted to have exactly the expected shape and arity. An
injected clause changes the tree structurally, so injection fails the test
rather than relying on anyone having imagined the right attack string.

For context, both guarantees exist because the library that inspired this one
lacked them — see [`docs/SECURITY-NOTES.md`](docs/SECURITY-NOTES.md) for the
specific defects and how they were addressed.

## Hardened defaults

- TLS certificate verification is **on** by default; disabling it requires an
  explicitly named option.
- Sending credentials over plaintext `ldap://` emits a warning.
- There is no empty-password fallback to anonymous bind — anonymous requires
  `anonymous: true`.
- Credentials are never logged. There is no flag to enable it, because there is
  no code path that does it.
