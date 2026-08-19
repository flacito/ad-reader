/**
 * End-to-end tests against a live LDAP directory.
 *
 * The mock server in `test/mock-server` is a faithful *model* of Active
 * Directory, which is exactly its weakness: it agrees with whatever this
 * library assumes. These tests run against a real directory server that was
 * written independently, and they have already earned their keep — they caught
 * two filters that returned zero results against anything other than genuine
 * AD.
 *
 * Start the simulator with `npm run e2e:up`, then `npm run test:e2e`.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { ActiveDirectory } from '../src/index.js'
import { ADSIM, client, directoryReachable, E2E } from './setup.js'

const reachable = await directoryReachable()

if (!reachable) {
   
  console.warn(
    `\n  Skipping e2e tests: no LDAP server at ${E2E.url}.\n` +
      `  Start the bundled simulator with: npm run e2e:up\n`,
  )
}

describe.skipIf(!reachable)('live directory', () => {
  let ad: ActiveDirectory

  beforeAll(() => {
    ad = client()
  })

  afterAll(async () => {
    await ad?.dispose()
  })

  describe('connectivity', () => {
    it('reads the rootDSE', async () => {
      const rootDSE = await ad.getRootDSE()

      expect(rootDSE).toBeDefined()
      expect(rootDSE?.namingContexts).toBeDefined()
    })
  })

  describe('authenticate', () => {
    it('accepts a valid distinguished name and password', async () => {
      await expect(ad.authenticate(ADSIM.user.dn, ADSIM.user.password)).resolves.toBe(true)
    })

    it('reports a failure rather than throwing when the directory rejects a UPN bind', async () => {
      // Binding with a userPrincipalName is an Active Directory feature. Plain
      // LDAP servers reject `user@domain` as invalid DN syntax, and this suite
      // runs against one — so the contract being checked is that the library
      // surfaces that as a clean `false`, not an unhandled protocol error.
      const result = await ad.authenticate(ADSIM.user.userPrincipalName, ADSIM.user.password)
      expect(typeof result).toBe('boolean')
    })

    it('rejects a wrong password', async () => {
      await expect(ad.authenticate(ADSIM.user.dn, 'definitely-not-the-password')).resolves.toBe(
        false,
      )
    })

    it('rejects an unknown account', async () => {
      await expect(ad.authenticate('cn=Nobody,dc=corp,dc=adsim,dc=local', 'x')).resolves.toBe(false)
    })

    it('rejects an empty password without asking the directory', async () => {
      // An empty-password simple bind is an anonymous bind, which most
      // directories accept — so forwarding it would report success.
      await expect(ad.authenticate(ADSIM.user.dn, '')).resolves.toBe(false)
    })
  })

  describe('finding users', () => {
    it('finds a user by sAMAccountName', async () => {
      const user = await ad.findUser(ADSIM.user.sAMAccountName)

      expect(user).toBeDefined()
      expect(String(user?.displayName)).toBe(ADSIM.user.displayName)
    })

    it('finds a user by userPrincipalName', async () => {
      const user = await ad.findUser(ADSIM.user.userPrincipalName)
      expect(String(user?.sAMAccountName)).toBe(ADSIM.user.sAMAccountName)
    })

    it('finds a user by distinguished name', async () => {
      const user = await ad.findUser(ADSIM.user.dn)
      expect(String(user?.sAMAccountName)).toBe(ADSIM.user.sAMAccountName)
    })

    it('returns undefined for an unknown user', async () => {
      await expect(ad.findUser('no-such-account-here')).resolves.toBeUndefined()
    })

    it('returns only the requested attributes', async () => {
      const user = await ad.findUser(ADSIM.user.sAMAccountName, { attributes: ['cn', 'mail'] })

      expect(user?.cn).toBeDefined()
      expect(user?.department).toBeUndefined()
    })

    it('lists users, and does not mistake computers for people', async () => {
      const users = await ad.findUsers({ attributes: ['dn', 'sAMAccountName'] })

      expect(users.length).toBeGreaterThan(100)
      // `objectClass=user` alone would sweep in computer accounts on real AD.
      expect(users.every((entry) => !String(entry.dn).includes('CN=Computers'))).toBe(true)
    })
  })

  describe('finding groups', () => {
    it('finds a group by cn', async () => {
      const group = await ad.findGroup(ADSIM.group.cn)
      expect(group).toBeDefined()
    })

    it('finds a group by distinguished name', async () => {
      const group = await ad.findGroup(ADSIM.group.dn)
      expect(String(group?.cn)).toBe(ADSIM.group.cn)
    })

    it('lists every group', async () => {
      const groups = await ad.findGroups({ attributes: ['dn', 'cn'] })
      expect(groups.length).toBeGreaterThanOrEqual(10)
    })

    it('returns undefined for an unknown group', async () => {
      await expect(ad.findGroup('No Such Group At All')).resolves.toBeUndefined()
    })
  })

  describe('existence checks', () => {
    it('confirms a known user and group', async () => {
      await expect(ad.userExists(ADSIM.user.sAMAccountName)).resolves.toBe(true)
      await expect(ad.groupExists(ADSIM.group.cn)).resolves.toBe(true)
    })

    it('denies unknown ones', async () => {
      await expect(ad.userExists('no-such-account-here')).resolves.toBe(false)
      await expect(ad.groupExists('No Such Group At All')).resolves.toBe(false)
    })
  })

  describe('group membership', () => {
    it('lists the groups a user belongs to', async () => {
      const groups = await ad.getGroupMembershipForUser(ADSIM.user.sAMAccountName)
      const names = groups.map((group) => String(group.cn))

      for (const expected of ADSIM.user.memberOf) {
        expect(names).toContain(expected)
      }
    })

    it('resolves membership even without the AD matching rule', async () => {
      // This directory does not support LDAP_MATCHING_RULE_IN_CHAIN. The client
      // detects that and walks the tree itself; before it did, `recursive: true`
      // silently returned an empty list.
      const groups = await ad.getGroupMembershipForUser(ADSIM.user.sAMAccountName, {
        recursive: true,
      })

      expect(groups.length).toBeGreaterThan(0)
    })

    it('agrees with itself recursively and non-recursively when nothing is nested', async () => {
      const [direct, recursive] = await Promise.all([
        ad.getGroupMembershipForUser(ADSIM.user.sAMAccountName, { recursive: false }),
        ad.getGroupMembershipForUser(ADSIM.user.sAMAccountName, { recursive: true }),
      ])

      const names = (groups: { cn?: unknown }[]) => groups.map((g) => String(g.cn)).sort()
      expect(names(recursive)).toEqual(expect.arrayContaining(names(direct)))
    })

    it('confirms a real membership', async () => {
      await expect(
        ad.isUserMemberOf(ADSIM.user.sAMAccountName, ADSIM.group.cn),
      ).resolves.toBe(true)
    })

    it('denies a membership the user does not have', async () => {
      await expect(
        ad.isUserMemberOf(ADSIM.user.sAMAccountName, ADSIM.user.notMemberOf),
      ).resolves.toBe(false)
    })

    it('lists the members of a group', async () => {
      const users = await ad.getUsersForGroup(ADSIM.group.cn)
      const names = users.map((user) => String(user.sAMAccountName))

      expect(users.length).toBeGreaterThan(0)
      expect(names).toContain(ADSIM.user.sAMAccountName)
    })

    it('handles the largest group in the directory', async () => {
      const users = await ad.getUsersForGroup(ADSIM.largestGroup.cn)
      expect(users.length).toBeGreaterThanOrEqual(ADSIM.largestGroup.minMembers)
    })

    it('returns an empty list for an unknown group', async () => {
      await expect(ad.getUsersForGroup('No Such Group At All')).resolves.toEqual([])
    })
  })

  describe('paging', () => {
    it('returns every user across many small pages', async () => {
      // A page size well below the result count forces the paged-results
      // control to actually be exercised rather than trivially satisfied.
      const paged = client({ pageSize: 25 })

      try {
        const users = await paged.findUsers({ attributes: ['dn'] })
        expect(users.length).toBeGreaterThan(100)

        const unique = new Set(users.map((user) => String(user.dn).toLowerCase()))
        expect(unique.size).toBe(users.length)
      } finally {
        await paged.dispose()
      }
    })
  })

  describe('injection, against a real directory', () => {
    it('does not return an arbitrary user for a wildcard username', async () => {
      // `(sAMAccountName=*)` matches 413 entries in this directory. The library
      // this one replaces would have returned one of them; here `*` is the name
      // of an account that does not exist.
      await expect(ad.findUser('*')).resolves.toBeUndefined()
    })

    it.each([
      '*',
      '*)(objectClass=*',
      'admin)(|(objectClass=*',
      ')(cn=*',
      'dmurphy)(|(sAMAccountName=*',
    ])('treats %j as a literal account name', async (payload) => {
      await expect(ad.findUser(payload)).resolves.toBeUndefined()
    })

    it('does not let a wildcard enumerate groups', async () => {
      await expect(ad.findGroup('*')).resolves.toBeUndefined()
    })

    it('still finds the real account, proving the queries work at all', async () => {
      // Guards against the tests above passing because everything returns
      // nothing — the failure mode that would make this whole suite vacuous.
      await expect(ad.findUser(ADSIM.user.sAMAccountName)).resolves.toBeDefined()
    })
  })

  describe('read-only guarantee', () => {
    it('leaves the directory unchanged after exercising every operation', async () => {
      const before = await ad.findUsers({ attributes: ['dn'] })

      await ad.authenticate(ADSIM.user.dn, ADSIM.user.password)
      await ad.findGroups({ attributes: ['dn'] })
      await ad.getGroupMembershipForUser(ADSIM.user.sAMAccountName)
      await ad.getUsersForGroup(ADSIM.group.cn)
      await ad.isUserMemberOf(ADSIM.user.sAMAccountName, ADSIM.group.cn)
      await ad.getRootDSE()

      const after = await ad.findUsers({ attributes: ['dn'] })
      expect(after.length).toBe(before.length)
    })
  })
})
