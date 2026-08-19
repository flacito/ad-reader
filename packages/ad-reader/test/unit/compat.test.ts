/**
 * The compatibility shim, exercised the way legacy code actually calls it.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { CompatActiveDirectory } from '../../src/compat/index.js'
import { BASE_DN, CREDENTIALS, KNOWN_GROUP, KNOWN_USER } from '../mock-server/fixture.js'
import { type MockDirectory, startMockDirectory } from '../mock-server/index.js'

/** Promisifies a callback call so the tests read linearly. */
function call<T>(invoke: (cb: (err: Error | null, result?: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    invoke((error, result) => (error ? reject(error) : resolve(result as T)))
  })
}

describe('compat layer', () => {
  let directory: MockDirectory
  let ad: CompatActiveDirectory

  beforeEach(async () => {
    directory = await startMockDirectory()
    ad = new CompatActiveDirectory({
      url: directory.url,
      baseDN: BASE_DN,
      username: CREDENTIALS.bindDn,
      password: CREDENTIALS.bindPassword,
      allowPlaintextCredentials: true,
    })
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => ad.dispose(() => resolve()))
    await directory.close()
  })

  it('authenticates with a callback', async () => {
    const result = await call<boolean>((cb) =>
      ad.authenticate(KNOWN_USER.userPrincipalName, KNOWN_USER.password, cb),
    )
    expect(result).toBe(true)
  })

  it('reports a bad password as false rather than an error', async () => {
    const result = await call<boolean>((cb) => ad.authenticate(KNOWN_USER.dn, 'wrong', cb))
    expect(result).toBe(false)
  })

  it('finds a user with the (username, callback) form', async () => {
    const user = await call<{ dn: string }>((cb) => ad.findUser(KNOWN_USER.username, cb))
    expect(user.dn).toBe(KNOWN_USER.dn)
  })

  it('finds a user with the (opts, username, callback) form', async () => {
    // The original's argument overloading, preserved.
    const user = await call<{ cn: string; description?: string }>((cb) =>
      ad.findUser({ attributes: ['cn'] }, KNOWN_USER.username, cb),
    )

    expect(user.cn).toBeDefined()
    expect(user.description).toBeUndefined()
  })

  it('finds groups', async () => {
    const groups = await call<unknown[]>((cb) => ad.findGroups(cb))
    expect(groups.length).toBeGreaterThan(1)
  })

  it('checks membership', async () => {
    const isMember = await call<boolean>((cb) =>
      ad.isUserMemberOf(KNOWN_USER.username, KNOWN_GROUP.cn, cb),
    )
    expect(isMember).toBe(true)
  })

  it('checks existence', async () => {
    expect(await call<boolean>((cb) => ad.userExists(KNOWN_USER.username, cb))).toBe(true)
    expect(await call<boolean>((cb) => ad.userExists('nosuchuser', cb))).toBe(false)
  })

  it('lists group membership', async () => {
    const groups = await call<{ cn: string }[]>((cb) =>
      ad.getGroupMembershipForUser({ recursive: false }, KNOWN_USER.username, cb),
    )
    expect(groups.map((group) => String(group.cn))).toContain('My Users')
  })

  it('exposes the promise API alongside the callback one', async () => {
    // So a migration can proceed file by file.
    await expect(ad.promises.findUser(KNOWN_USER.username)).resolves.toBeDefined()
  })

  describe('deliberate departures from the original', () => {
    it('reports an error for an empty username instead of returning everything', async () => {
      await expect(call((cb) => ad.findUser('', cb))).rejects.toThrow(/non-empty/)
    })

    it('treats a wildcard username as a literal name', async () => {
      const user = await call<unknown>((cb) => ad.findUser('*', cb))
      expect(user).toBeUndefined()
    })
  })
})
