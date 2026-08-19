/**
 * Connection configuration for the TUI.
 *
 * Resolved from, in order of precedence: command-line flags, environment
 * variables, then a config file. Passwords are the deliberate exception —
 * see {@link loadConfig}.
 */

import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface ConnectionProfile {
  name?: string
  url: string
  baseDN: string
  username?: string
  /**
   * Present only when supplied via the environment.
   *
   * Never read from, or written to, the config file. A directory password in a
   * dotfile outlives the session, gets copied between machines, and ends up in
   * backups and shell history. The TUI prompts instead.
   */
  password?: string
  anonymous?: boolean
  insecureSkipTlsVerify?: boolean
  startTls?: boolean
}

export interface TuiConfig {
  profiles: ConnectionProfile[]
  defaultProfile?: string
}

const CONFIG_PATH = join(homedir(), '.config', 'ad-reader', 'config.json')

/** Flags accepted on the command line. */
export interface CliFlags {
  url?: string
  baseDN?: string
  username?: string
  profile?: string
  anonymous?: boolean
  insecure?: boolean
  startTls?: boolean
  help?: boolean
  version?: boolean
}

export function parseFlags(argv: string[]): CliFlags {
  const flags: CliFlags = {}

  /** Assigns only when a value was actually supplied, so `--url` with no
   * argument does not record an explicit `undefined` that would shadow the
   * environment variable and config file behind it. */
  const set = (key: 'url' | 'baseDN' | 'username' | 'profile', value: string | undefined): void => {
    if (value !== undefined) flags[key] = value
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = (): string | undefined => argv[++i]

    switch (arg) {
      case '--url':
      case '-u':
        set('url', next())
        break
      case '--base-dn':
      case '-b':
        set('baseDN', next())
        break
      case '--username':
      case '-U':
        set('username', next())
        break
      case '--profile':
      case '-p':
        set('profile', next())
        break
      case '--anonymous':
        flags.anonymous = true
        break
      case '--insecure':
        flags.insecure = true
        break
      case '--start-tls':
        flags.startTls = true
        break
      case '--help':
      case '-h':
        flags.help = true
        break
      case '--version':
      case '-v':
        flags.version = true
        break
      default:
        break
    }
  }

  return flags
}

/** Reads the config file, tolerating its absence. */
export async function readConfigFile(path = CONFIG_PATH): Promise<TuiConfig> {
  try {
    const raw = await readFile(path, 'utf8')
    const parsed = JSON.parse(raw) as TuiConfig
    return { profiles: parsed.profiles ?? [], ...(parsed.defaultProfile !== undefined ? { defaultProfile: parsed.defaultProfile } : {}) }
  } catch {
    return { profiles: [] }
  }
}

/**
 * Resolves the connection profile to use.
 *
 * A password is accepted from `AD_PASSWORD` for non-interactive use, but is
 * never persisted. When absent, the caller prompts for it.
 */
export async function loadConfig(flags: CliFlags): Promise<ConnectionProfile | undefined> {
  const file = await readConfigFile()
  const profileName = flags.profile ?? file.defaultProfile
  const fromFile = profileName
    ? file.profiles.find((profile) => profile.name === profileName)
    : file.profiles[0]

  const url = flags.url ?? process.env.AD_URL ?? fromFile?.url
  const baseDN = flags.baseDN ?? process.env.AD_BASE_DN ?? fromFile?.baseDN

  if (!url || !baseDN) return undefined

  const username = flags.username ?? process.env.AD_USERNAME ?? fromFile?.username
  const password = process.env.AD_PASSWORD

  return {
    url,
    baseDN,
    ...(username !== undefined ? { username } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(flags.anonymous ?? fromFile?.anonymous ? { anonymous: true } : {}),
    ...(flags.insecure ?? fromFile?.insecureSkipTlsVerify ? { insecureSkipTlsVerify: true } : {}),
    ...(flags.startTls ?? fromFile?.startTls ? { startTls: true } : {}),
  }
}

export const CONFIG_FILE_PATH = CONFIG_PATH

export const HELP_TEXT = `
  ad-reader — a read-only Active Directory explorer

  Usage
    $ ad-reader [options]

  Options
    -u, --url <url>          Directory URL (ldaps://dc1.example.com)
    -b, --base-dn <dn>       Base DN (DC=example,DC=com)
    -U, --username <name>    Bind username (UPN, DN, or DOMAIN\\user)
    -p, --profile <name>     Named profile from the config file
        --anonymous          Bind without credentials
        --start-tls          Upgrade a plaintext connection with StartTLS
        --insecure           Disable TLS certificate verification (testing only)
    -h, --help               Show this help
    -v, --version            Show version

  Environment
    AD_URL, AD_BASE_DN, AD_USERNAME, AD_PASSWORD

  Config file
    ${CONFIG_PATH}

  This tool cannot modify your directory. Every operation is a read.
`
