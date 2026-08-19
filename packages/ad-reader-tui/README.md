# AD Reader TUI

**A read-only terminal UI for exploring Active Directory.** Built with Ink and React.

Part of [AD Reader](https://github.com/flacito/ad-reader) — tooling to keep
Active Directory queryable, safely, at shops still waiting on their identity
migration.

[![npm version](https://img.shields.io/npm/v/@flacito/ad-reader-tui.svg)](https://www.npmjs.com/package/@flacito/ad-reader-tui)
[![license](https://img.shields.io/npm/l/@flacito/ad-reader-tui.svg)](LICENSE)
[![read-only](https://img.shields.io/badge/directory%20access-read--only-brightgreen)](https://github.com/flacito/ad-reader/blob/main/SECURITY.md)

```bash
npx @flacito/ad-reader-tui
```

## What it does

- **Find users** — by `sAMAccountName`, `userPrincipalName`, or DN, with the full attribute set
- **Find groups** — by `cn` or DN
- **Group members** — who belongs to a group, resolving nested groups
- **Check membership** — is a user in a group, and *why* (the resolved chain)
- **Test authentication** — verify a credential binds, without touching anything
- **Root DSE** — naming contexts and supported controls

## Usage

```bash
ad-reader --url ldaps://dc1.example.com --base-dn "DC=example,DC=com" --username svc@example.com
```

| Flag | Meaning |
| --- | --- |
| `-u, --url` | Directory URL |
| `-b, --base-dn` | Base DN |
| `-U, --username` | Bind username (UPN, DN, or `DOMAIN\user`) |
| `-p, --profile` | Named profile from the config file |
| `--anonymous` | Bind without credentials |
| `--start-tls` | Upgrade a plaintext connection |
| `--insecure` | Disable TLS verification (testing only) |

Also reads `AD_URL`, `AD_BASE_DN`, `AD_USERNAME`, and `AD_PASSWORD`.

### Config file

`~/.config/ad-reader/config.json`:

```json
{
  "defaultProfile": "prod",
  "profiles": [
    { "name": "prod", "url": "ldaps://dc1.example.com", "baseDN": "DC=example,DC=com", "username": "svc@example.com" }
  ]
}
```

**Passwords are never stored here.** They are prompted at startup and held only for
the session — a directory password in a dotfile outlives the session, gets copied
between machines, and ends up in backups.

## It cannot modify your directory

Every operation is a read. This is enforced by the underlying
[`@flacito/ad-reader`](https://www.npmjs.com/package/@flacito/ad-reader)
library, whose client type does not expose `add`, `del`, `modify`, `modifyDN`,
`compare`, or `exop` at all — so they are unreachable rather than merely unused.

## License

MIT © Claude (Anthropic)
