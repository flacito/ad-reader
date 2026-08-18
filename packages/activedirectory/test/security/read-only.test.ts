/**
 * Proof of the read-only invariant.
 *
 * Three independent checks, because a guarantee this load-bearing should not
 * rest on one mechanism:
 *
 *   1. The public export surface exposes no operation that could mutate a
 *      directory.
 *   2. Exercising every operation the library offers results in the server
 *      receiving zero write PDUs.
 *   3. The wrapper around ldapts does not re-expose the underlying client, so
 *      write verbs cannot be reached indirectly.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import * as publicApi from '../../src/index.js'
import { ActiveDirectory } from '../../src/ActiveDirectory.js'
import { ReadOnlyClient } from '../../src/client/ReadOnlyClient.js'
import { equals } from '../../src/filters/build.js'
import { BASE_DN, CREDENTIALS, KNOWN_GROUP, KNOWN_USER } from '../mock-server/fixture.js'
import { type MockDirectory, startMockDirectory } from '../mock-server/index.js'

/** Operation names that would modify a directory. */
const WRITE_VERBS = ['add', 'del', 'delete', 'modify', 'modifyDN', 'modifyDn', 'compare', 'exop']

describe('read-only invariant', () => {
  describe('export surface', () => {
    it('exposes no write operation at the top level', () => {
      const exported = Object.keys(publicApi)

      for (const verb of WRITE_VERBS) {
        expect(exported).not.toContain(verb)
      }
    })

    it('exposes no write method on ActiveDirectory', () => {
      const methods = Object.getOwnPropertyNames(ActiveDirectory.prototype)

      for (const verb of WRITE_VERBS) {
        expect(methods).not.toContain(verb)
      }
    })

    it('exposes no write method on the ldapts wrapper', () => {
      const methods = Object.getOwnPropertyNames(ReadOnlyClient.prototype)

      for (const verb of WRITE_VERBS) {
        expect(methods).not.toContain(verb)
      }

      // Only these may exist. A new one appearing here is a deliberate change
      // to the security posture and should fail until someone justifies it.
      expect(methods.sort()).toEqual(
        ['bind', 'bindAnonymous', 'constructor', 'isBound', 'search', 'searchPaginated', 'unbind'].sort(),
      )
    })

    it('does not hand out the underlying ldapts client', () => {
      const client = new ReadOnlyClient({ url: 'ldap://127.0.0.1:1' })

      // Anything returning the raw client would defeat the type-level
      // guarantee, so no property may expose an object carrying write verbs.
      // Inspecting the shape of each property, never invoking it.
      for (const key of Object.keys(client) as (keyof typeof client)[]) {
        // eslint-disable-next-line @typescript-eslint/unbound-method
        const value = client[key] as unknown
        if (value && typeof value === 'object') {
          for (const verb of WRITE_VERBS) {
            expect(value).not.toHaveProperty(verb)
          }
        }
      }
    })
  })

  describe('wire behaviour', () => {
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

    it('sends no write operation while exercising the entire API', async () => {
      await ad.authenticate(KNOWN_USER.userPrincipalName, KNOWN_USER.password)
      await ad.authenticate(KNOWN_USER.userPrincipalName, 'wrong')
      await ad.findUser(KNOWN_USER.username)
      await ad.findUsers()
      await ad.findGroup(KNOWN_GROUP.cn)
      await ad.findGroups()
      await ad.userExists(KNOWN_USER.username)
      await ad.groupExists(KNOWN_GROUP.cn)
      await ad.getGroupMembershipForUser(KNOWN_USER.username)
      await ad.getGroupMembershipForGroup(KNOWN_GROUP.cn)
      await ad.getUsersForGroup(KNOWN_GROUP.cn)
      await ad.isUserMemberOf(KNOWN_USER.username, KNOWN_GROUP.cn)
      await ad.getRootDSE()
      await ad.find({ filter: equals('objectClass', 'user') })

      expect(directory.writeOperations).toEqual([])
    })

    it('sends nothing outside bind, search, and unbind', async () => {
      await ad.findUser(KNOWN_USER.username)
      await ad.getUsersForGroup(KNOWN_GROUP.cn)
      await ad.dispose()

      // Asserted as a subset rather than an exact set: the unbind PDU may still
      // be in flight when this runs. The security claim is that nothing outside
      // this set is ever sent, which a subset check states exactly — waiting on
      // a timer to make an equality check pass would test the sleep, not the
      // invariant.
      const allowed = new Set(['bind', 'search', 'unbind'])
      const seen = new Set(directory.operations.map((entry) => entry.name))

      expect([...seen].filter((name) => !allowed.has(name))).toEqual([])
      expect(seen.has('search')).toBe(true)
    })
  })
})
