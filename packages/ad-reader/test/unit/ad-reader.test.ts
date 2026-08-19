/**
 * Behavioural conformance for the public API.
 *
 * The cases mirror the intent of `node-activedirectory2`'s suite (MIT, © 2014
 * George Heeres) — authenticate, findUser(s), findGroup(s), membership,
 * existence checks, rootDSE — run against the mock directory in
 * `test/mock-server`.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ActiveDirectory } from '../../src/ActiveDirectory.js'
import { ConfigurationError } from '../../src/errors.js'
import { equals } from '../../src/filters/build.js'
import { BASE_DN, CREDENTIALS, KNOWN_GROUP, KNOWN_USER } from '../mock-server/fixture.js'
import { type MockDirectory, startMockDirectory } from '../mock-server/index.js'

describe('ActiveDirectory', () => {
  let directory: MockDirectory
  let ad: ActiveDirectory

  beforeEach(async () => {
    directory = await startMockDirectory()
    ad = new ActiveDirectory({
      url: directory.url,
      baseDN: BASE_DN,
      username: CREDENTIALS.bindDn,
      password: CREDENTIALS.bindPassword,
      allowPlaintextCredentials: true,
    })
  })

  afterEach(async () => {
    await ad.dispose()
    await directory.close()
  })

  describe('authenticate', () => {
    it('accepts a valid userPrincipalName and password', async () => {
      await expect(
        ad.authenticate(KNOWN_USER.userPrincipalName, KNOWN_USER.password),
      ).resolves.toBe(true)
    })

    it('accepts a valid distinguished name and password', async () => {
      await expect(ad.authenticate(KNOWN_USER.dn, KNOWN_USER.password)).resolves.toBe(true)
    })

    it('accepts a DOMAIN\\username', async () => {
      await expect(
        ad.authenticate(KNOWN_USER.domainUsername, KNOWN_USER.password),
      ).resolves.toBe(true)
    })

    it('rejects a wrong password', async () => {
      await expect(ad.authenticate(KNOWN_USER.dn, 'wrong')).resolves.toBe(false)
    })

    it('rejects an unknown user', async () => {
      await expect(ad.authenticate('nobody@domain.com', 'password')).resolves.toBe(false)
    })

    it.each([
      ['empty password', KNOWN_USER.dn, ''],
      ['empty username', '', 'password'],
      ['both empty', '', ''],
    ])('rejects %s without contacting the directory', async (_label, username, password) => {
      directory.resetOperations()

      await expect(ad.authenticate(username, password)).resolves.toBe(false)

      // An empty-password simple bind is an *anonymous* bind, which the
      // directory would accept — so forwarding it would report success. The
      // check must happen before the network call.
      expect(directory.operations).toEqual([])
    })

    it('does not disturb the shared search connection when it fails', async () => {
      await ad.findUser(KNOWN_USER.username)
      await ad.authenticate(KNOWN_USER.dn, 'wrong')

      await expect(ad.findUser(KNOWN_USER.username)).resolves.toBeDefined()
    })
  })

  describe('findUser', () => {
    it('finds by sAMAccountName', async () => {
      const user = await ad.findUser(KNOWN_USER.username)
      expect(user?.dn).toBe(KNOWN_USER.dn)
    })

    it('finds by userPrincipalName', async () => {
      const user = await ad.findUser(KNOWN_USER.userPrincipalName)
      expect(user?.dn).toBe(KNOWN_USER.dn)
    })

    it('finds by distinguished name', async () => {
      const user = await ad.findUser(KNOWN_USER.dn)
      expect(user?.dn).toBe(KNOWN_USER.dn)
    })

    it('returns undefined for an unknown user', async () => {
      await expect(ad.findUser('nosuchuser')).resolves.toBeUndefined()
    })

    it('returns the requested attributes', async () => {
      const user = await ad.findUser(KNOWN_USER.username, { attributes: ['cn', 'mail'] })

      expect(user?.cn).toBeDefined()
      expect(user?.mail).toBeDefined()
      expect(user?.description).toBeUndefined()
    })

    it('does not match every user when given an asterisk', async () => {
      // The headline regression from the library this replaces.
      await expect(ad.findUser('*')).resolves.toBeUndefined()
    })

    it.each(['*', '*)(objectClass=*', 'admin)(|(objectClass=*', ')(cn=*'])(
      'treats %j as a literal name',
      async (payload) => {
        await expect(ad.findUser(payload)).resolves.toBeUndefined()
      },
    )

    it('rejects an empty username rather than returning the directory', async () => {
      await expect(ad.findUser('')).rejects.toThrow(ConfigurationError)
      await expect(ad.findUser('   ')).rejects.toThrow(ConfigurationError)
    })
  })

  describe('findUsers', () => {
    it('returns every user', async () => {
      const users = await ad.findUsers()

      expect(users.length).toBeGreaterThan(1)
      expect(users.every((user) => typeof user.dn === 'string')).toBe(true)
    })

    it('narrows with an additional filter', async () => {
      const users = await ad.findUsers({
        filter: equals('sAMAccountName', KNOWN_USER.username),
      })

      expect(users).toHaveLength(1)
      expect(users[0]?.dn).toBe(KNOWN_USER.dn)
    })
  })

  describe('findGroup', () => {
    it('finds by cn', async () => {
      const group = await ad.findGroup(KNOWN_GROUP.cn)
      expect(group?.dn).toBe(KNOWN_GROUP.dn)
    })

    it('finds by distinguished name', async () => {
      const group = await ad.findGroup(KNOWN_GROUP.dn)
      expect(group?.dn).toBe(KNOWN_GROUP.dn)
    })

    it('returns undefined for an unknown group', async () => {
      await expect(ad.findGroup('No Such Group')).resolves.toBeUndefined()
    })
  })

  describe('findGroups', () => {
    it('returns every group', async () => {
      const groups = await ad.findGroups()
      expect(groups.length).toBeGreaterThan(10)
    })
  })

  describe('existence checks', () => {
    it('reports a known user as existing', async () => {
      await expect(ad.userExists(KNOWN_USER.username)).resolves.toBe(true)
    })

    it('reports an unknown user as absent', async () => {
      await expect(ad.userExists('nosuchuser')).resolves.toBe(false)
    })

    it('reports a known group as existing', async () => {
      await expect(ad.groupExists(KNOWN_GROUP.cn)).resolves.toBe(true)
    })

    it('reports an unknown group as absent', async () => {
      await expect(ad.groupExists('No Such Group')).resolves.toBe(false)
    })
  })

  describe('group membership', () => {
    it('lists the groups a user belongs to', async () => {
      const groups = await ad.getGroupMembershipForUser(KNOWN_USER.username, { recursive: false })
      const names = groups.map((group) => String(group.cn))

      expect(names).toContain('My Users')
      expect(names).toContain('VPN Users')
      expect(names).toContain('Authors')
    })

    it('resolves nested membership recursively', async () => {
      // username is in VPN Users, which is nested under My Users. A recursive
      // query must surface the parent too.
      const groups = await ad.getGroupMembershipForUser(KNOWN_USER.username, { recursive: true })
      const names = groups.map((group) => String(group.cn))

      expect(names).toContain('My Group')
    })

    it('returns an empty list for an unknown user', async () => {
      await expect(ad.getGroupMembershipForUser('nosuchuser')).resolves.toEqual([])
    })

    it('lists the groups a group belongs to', async () => {
      const groups = await ad.getGroupMembershipForGroup('My Nested Users', { recursive: false })
      expect(groups.map((group) => String(group.cn))).toContain('My Users')
    })

    it('terminates on a membership cycle', async () => {
      // grpa and grpb reference each other. A client-side recursion without
      // cycle detection hangs here; the server-side matching rule does not.
      const groups = await ad.getGroupMembershipForGroup('grpa', { recursive: true })
      expect(Array.isArray(groups)).toBe(true)
    })

    it('reports direct membership', async () => {
      await expect(
        ad.isUserMemberOf(KNOWN_USER.username, 'My Users', { recursive: false }),
      ).resolves.toBe(true)
    })

    it('reports nested membership', async () => {
      await expect(
        ad.isUserMemberOf(KNOWN_USER.username, 'My Group', { recursive: true }),
      ).resolves.toBe(true)
    })

    it('reports a non-membership', async () => {
      await expect(
        ad.isUserMemberOf(KNOWN_USER.username, 'Parking Users', { recursive: true }),
      ).resolves.toBe(false)
    })

    it('accepts a group DN as well as a cn', async () => {
      await expect(
        ad.isUserMemberOf(KNOWN_USER.username, KNOWN_GROUP.dn, { recursive: false }),
      ).resolves.toBe(true)
    })
  })

  describe('getUsersForGroup', () => {
    it('lists the members of a group', async () => {
      const users = await ad.getUsersForGroup(KNOWN_GROUP.cn, { recursive: false })
      expect(users.map((user) => String(user.sAMAccountName))).toContain(KNOWN_USER.username)
    })

    it('returns an empty list for an unknown group', async () => {
      await expect(ad.getUsersForGroup('No Such Group')).resolves.toEqual([])
    })
  })

  describe('find', () => {
    it('partitions results by object type', async () => {
      const result = await ad.find({ filter: equals('objectClass', 'user') })

      expect(result.users.length).toBeGreaterThan(0)
      expect(result.users.every((user) => typeof user.dn === 'string')).toBe(true)
    })

    it('refuses a string filter', async () => {
      await expect(
         
        ad.find({ filter: '(objectClass=user)' as any }),
      ).rejects.toThrow(ConfigurationError)
    })
  })

  describe('getRootDSE', () => {
    it('returns the root DSE', async () => {
      const rootDSE = await ad.getRootDSE()
      expect(rootDSE).toBeDefined()
    })
  })

  describe('connection reuse', () => {
    it('binds once for many concurrent operations', async () => {
      directory.resetOperations()

      await Promise.all([
        ad.findUser(KNOWN_USER.username),
        ad.findUser('username1'),
        ad.findGroup(KNOWN_GROUP.cn),
        ad.findGroups(),
      ])

      // Racing callers must share one bind rather than each opening a
      // connection — a problem that only appears under concurrency.
      const binds = directory.operations.filter((entry) => entry.name === 'bind')
      expect(binds).toHaveLength(1)
    })
  })
})

describe('ActiveDirectory against a directory without AD extensions', () => {
  let directory: MockDirectory
  let ad: ActiveDirectory

  beforeEach(async () => {
    // Models a plain LDAP server: bind names must parse as distinguished names.
    directory = await startMockDirectory({ strictBindDn: true })
    ad = new ActiveDirectory({
      url: directory.url,
      baseDN: BASE_DN,
      username: CREDENTIALS.bindDn,
      password: CREDENTIALS.bindPassword,
      allowPlaintextCredentials: true,
    })
  })

  afterEach(async () => {
    await ad.dispose()
    await directory.close()
  })

  it('reports a rejected bind name as a failed authentication, not an exception', async () => {
    // Found by the live e2e suite: binding by userPrincipalName is an Active
    // Directory extension, and a directory that rejects it returns
    // `invalidDNSyntax`. Letting that escape means any login form is one odd
    // username away from an unhandled exception.
    await expect(ad.authenticate('someone@domain.com', 'password')).resolves.toBe(false)
    await expect(ad.authenticate('DOMAIN\\someone', 'password')).resolves.toBe(false)
    await expect(ad.authenticate('not a dn at all', 'password')).resolves.toBe(false)
  })

  it('still authenticates a well-formed distinguished name', async () => {
    await expect(ad.authenticate(KNOWN_USER.dn, KNOWN_USER.password)).resolves.toBe(true)
  })
})
