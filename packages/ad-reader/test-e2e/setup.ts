/**
 * Shared setup for the live end-to-end suite.
 *
 * These tests run against a real LDAP server — by default the AD simulator in
 * `e2e/adsim`, started with `npm run e2e:up`. They are deliberately kept out of
 * the default `npm test` run, which must stay hermetic and fast.
 *
 * Point them at a different directory (including a real AD) by setting the
 * `AD_E2E_*` environment variables.
 */

import net from 'node:net'

import { ActiveDirectory, type ActiveDirectoryOptions } from '../src/index.js'

export const E2E = {
  url: process.env.AD_E2E_URL ?? 'ldap://127.0.0.1:3389',
  baseDN: process.env.AD_E2E_BASE_DN ?? 'dc=corp,dc=adsim,dc=local',
  username: process.env.AD_E2E_USERNAME ?? 'cn=admin,dc=corp,dc=adsim,dc=local',
  password: process.env.AD_E2E_PASSWORD ?? 'P@ssw0rd!',
} as const

/**
 * Fixture facts about the bundled simulator.
 *
 * Only used when running against adsim; a different directory needs its own
 * expectations, which is why they are collected here rather than scattered
 * through the assertions.
 */
export const ADSIM = {
  user: {
    sAMAccountName: 'dmurphy',
    userPrincipalName: 'dmurphy@corp.adsim.local',
    dn: 'cn=Dade Murphy,ou=IT,ou=Corp Users,dc=corp,dc=adsim,dc=local',
    displayName: 'Dade Murphy',
    password: 'P@ssw0rd!',
    /** Groups this user is a direct member of. */
    memberOf: ['Domain Admins', 'Domain Users', 'IT Operations', 'Hackers Elite'],
    notMemberOf: 'Executive Team',
  },
  group: {
    cn: 'IT Operations',
    dn: 'cn=IT Operations,ou=Groups,dc=corp,dc=adsim,dc=local',
  },
  /** The largest group in the fixture, useful for paging. */
  largestGroup: { cn: 'Domain Users', minMembers: 70 },
  counts: { users: 373, groups: 40 },
} as const

/** Whether the directory is reachable, so the suite can skip rather than fail. */
export async function directoryReachable(timeoutMs = 1500): Promise<boolean> {
  const { hostname, port, protocol } = new URL(E2E.url)
  const resolvedPort = Number(port || (protocol === 'ldaps:' ? 636 : 389))

  return new Promise((resolve) => {
    const socket = net.connect({ host: hostname, port: resolvedPort })
    const done = (ok: boolean): void => {
      socket.destroy()
      resolve(ok)
    }

    socket.setTimeout(timeoutMs)
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
    socket.once('timeout', () => done(false))
  })
}

/** Builds a client against the e2e directory. */
export function client(overrides: Partial<ActiveDirectoryOptions> = {}): ActiveDirectory {
  return new ActiveDirectory({
    url: E2E.url,
    baseDN: E2E.baseDN,
    username: E2E.username,
    password: E2E.password,
    // The simulator speaks plaintext on a loopback port; the warning would be
    // noise here, and silencing it is exactly what the option is for.
    allowPlaintextCredentials: true,
    ...overrides,
  })
}
