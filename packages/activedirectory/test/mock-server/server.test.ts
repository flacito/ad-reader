/**
 * Tests for the mock directory itself.
 *
 * The mock server is the oracle every other suite is measured against, so it
 * needs its own tests. An oracle nobody verified is just a second bug surface.
 */

import { Client, EqualityFilter } from 'ldapts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { BASE_DN, CREDENTIALS, KNOWN_GROUP, KNOWN_USER } from './fixture.js'
import type { MockDirectory} from './index.js';
import { startMockDirectory } from './index.js'

describe('MockDirectory', () => {
  let directory: MockDirectory
  let client: Client

  beforeEach(async () => {
    directory = await startMockDirectory()
    client = new Client({ url: directory.url })
  })

  afterEach(async () => {
    await client.unbind().catch(() => undefined)
    await directory.close()
  })

  describe('bind', () => {
    it('accepts a distinguished name', async () => {
      await expect(client.bind(KNOWN_USER.dn, KNOWN_USER.password)).resolves.toBeUndefined()
    })

    it('accepts a userPrincipalName', async () => {
      await expect(
        client.bind(KNOWN_USER.userPrincipalName, KNOWN_USER.password),
      ).resolves.toBeUndefined()
    })

    it('accepts a DOMAIN\\username', async () => {
      // The form that made ldapjs's own server unusable as an AD test double.
      await expect(
        client.bind(KNOWN_USER.domainUsername, KNOWN_USER.password),
      ).resolves.toBeUndefined()
    })

    it('accepts a bare username', async () => {
      await expect(client.bind(KNOWN_USER.username, KNOWN_USER.password)).resolves.toBeUndefined()
    })

    it('rejects a wrong password', async () => {
      await expect(client.bind(KNOWN_USER.dn, 'wrong')).rejects.toThrow()
    })

    it('rejects an unknown account', async () => {
      await expect(client.bind('nobody@domain.com', 'password')).rejects.toThrow()
    })

    it('permits an anonymous bind', async () => {
      await expect(client.bind('', '')).resolves.toBeUndefined()
    })
  })

  describe('search', () => {
    beforeEach(async () => {
      await client.bind(CREDENTIALS.bindDn, CREDENTIALS.bindPassword)
    })

    it('finds a user by sAMAccountName', async () => {
      const { searchEntries } = await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'sAMAccountName', value: KNOWN_USER.username }),
      })

      expect(searchEntries).toHaveLength(1)
      expect(searchEntries[0]?.dn).toBe(KNOWN_USER.dn)
    })

    it('finds a group by cn', async () => {
      const { searchEntries } = await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'cn', value: KNOWN_GROUP.cn }),
      })

      expect(searchEntries).toHaveLength(1)
      expect(searchEntries[0]?.dn).toBe(KNOWN_GROUP.dn)
    })

    it('returns nothing for a username of *', async () => {
      // The injection regression, observed end to end: a literal asterisk is an
      // account name, and no account is named that.
      const { searchEntries } = await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'sAMAccountName', value: '*' }),
      })

      expect(searchEntries).toHaveLength(0)
    })

    it('honours requested attributes', async () => {
      const { searchEntries } = await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'sAMAccountName', value: KNOWN_USER.username }),
        attributes: ['cn', 'mail'],
      })

      const entry = searchEntries[0]
      expect(entry?.cn).toBeDefined()
      expect(entry?.mail).toBeDefined()
      expect(entry?.description).toBeUndefined()
    })

    it('scopes a base search to a single entry', async () => {
      const { searchEntries } = await client.search(KNOWN_USER.dn, {
        scope: 'base',
        filter: new EqualityFilter({ attribute: 'objectClass', value: 'user' }),
      })

      expect(searchEntries).toHaveLength(1)
    })

    it('populates membership on both ends of an edge', async () => {
      const { searchEntries } = await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'cn', value: KNOWN_GROUP.cn }),
        attributes: ['member'],
      })

      const members = searchEntries[0]?.member
      expect(Array.isArray(members) ? members : [members]).toContain(KNOWN_USER.dn)
    })
  })

  describe('operation recording', () => {
    it('records the operations it receives', async () => {
      await client.bind(CREDENTIALS.bindDn, CREDENTIALS.bindPassword)
      await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'cn', value: 'My Users' }),
      })

      expect(directory.operations.map((entry) => entry.name)).toEqual(['bind', 'search'])
    })

    it('reports no write operations for a read-only session', async () => {
      await client.bind(CREDENTIALS.bindDn, CREDENTIALS.bindPassword)
      await client.search(BASE_DN, {
        filter: new EqualityFilter({ attribute: 'cn', value: 'My Users' }),
      })

      expect(directory.writeOperations).toEqual([])
    })

    it('would detect a write if one were attempted', async () => {
      // Proves the invariant test can actually fail, rather than passing
      // because the server never observes writes in the first place.
      await client.bind(CREDENTIALS.bindDn, CREDENTIALS.bindPassword)
      // The one place a write is intentional: it proves the invariant test can
      // fail, rather than passing merely because the server never observes a
      // write. Issued on a raw ldapts client, never through this library.
      const attempt = { objectClass: 'user', cn: 'Intruder' }
      // eslint-disable-next-line no-restricted-syntax
      await client.add(`CN=Intruder,${BASE_DN}`, attempt).catch(() => undefined)

      expect(directory.writeOperations.map((entry) => entry.name)).toContain('add')
    })
  })
})
