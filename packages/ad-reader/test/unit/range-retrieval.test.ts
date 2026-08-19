/**
 * Range retrieval, end to end.
 *
 * Active Directory caps the values it returns for a multi-valued attribute
 * (`MaxValRange`, 1500 by default) and signals the truncation by renaming the
 * attribute — `member` comes back as `member;range=0-1499`. A client that does
 * not walk the remaining windows silently reads a 3,500-member group as a
 * 1,500-member group, and the missing 2,000 are simply invisible.
 *
 * These tests exercise that walk against a mock directory that reproduces the
 * behaviour, because a range-walking implementation that is never run against a
 * ranged response is not an implementation, it is an intention.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ActiveDirectory } from '../../src/ActiveDirectory.js'
import { BASE_DN, CREDENTIALS, HUGE_GROUP, KNOWN_GROUP } from '../mock-server/fixture.js'
import { type MockDirectory, startMockDirectory } from '../mock-server/index.js'

describe('range retrieval', () => {
  let directory: MockDirectory
  let ad: ActiveDirectory

  const connect = (): ActiveDirectory =>
    new ActiveDirectory({
      url: directory.url,
      baseDN: BASE_DN,
      username: CREDENTIALS.bindDn,
      password: CREDENTIALS.bindPassword,
      allowPlaintextCredentials: true,
    })

  afterEach(async () => {
    await ad?.dispose()
    await directory?.close()
  })

  describe('with the default 1500-value window', () => {
    beforeEach(async () => {
      directory = await startMockDirectory()
      ad = connect()
    })

    it('returns every member of an oversized group', async () => {
      const group = await ad.findGroup(HUGE_GROUP.cn, { attributes: ['cn', 'member'] })
      const members = group?.member

      expect(Array.isArray(members)).toBe(true)
      expect(members as string[]).toHaveLength(HUGE_GROUP.memberCount)
    })

    it('collapses the ranged attribute back to its real name', async () => {
      const group = await ad.findGroup(HUGE_GROUP.cn, { attributes: ['cn', 'member'] })

      // Callers should never have to know range retrieval happened.
      expect(group?.member).toBeDefined()
      const rangedKeys = Object.keys(group ?? {}).filter((key) => key.includes(';range='))
      expect(rangedKeys).toEqual([])
    })

    it('preserves member order across window boundaries', async () => {
      const group = await ad.findGroup(HUGE_GROUP.cn, { attributes: ['member'] })
      const members = (group?.member ?? []) as string[]

      expect(members[0]).toBe(`CN=Bulk Member 0,OU=Domain Users,${BASE_DN}`)
      expect(members[1499]).toBe(`CN=Bulk Member 1499,OU=Domain Users,${BASE_DN}`)
      // The first value after the initial window — where an off-by-one in the
      // walk would drop or duplicate an entry.
      expect(members[1500]).toBe(`CN=Bulk Member 1500,OU=Domain Users,${BASE_DN}`)
      expect(members.at(-1)).toBe(
        `CN=Bulk Member ${HUGE_GROUP.memberCount - 1},OU=Domain Users,${BASE_DN}`,
      )
    })

    it('returns no duplicates', async () => {
      const group = await ad.findGroup(HUGE_GROUP.cn, { attributes: ['member'] })
      const members = (group?.member ?? []) as string[]

      expect(new Set(members).size).toBe(members.length)
    })

    it('issues more than one search to collect them', async () => {
      directory.resetOperations()
      await ad.findGroup(HUGE_GROUP.cn, { attributes: ['member'] })

      const searches = directory.operations.filter((entry) => entry.name === 'search')
      // One for the group, then one per additional window.
      expect(searches.length).toBeGreaterThan(1)
    })

    it('leaves small groups untouched', async () => {
      directory.resetOperations()
      const group = await ad.findGroup(KNOWN_GROUP.cn, { attributes: ['member'] })

      expect(group).toBeDefined()
      // A group under the cap needs exactly one search — no speculative
      // follow-up queries.
      expect(directory.operations.filter((entry) => entry.name === 'search')).toHaveLength(1)
    })

    it('can be turned off for callers that want the raw response', async () => {
      const entries = await ad.findGroups({
        attributes: ['cn', 'member'],
        resolveRanges: false,
      })
      const huge = entries.find((entry) => entry.cn === HUGE_GROUP.cn)

      const rangedKeys = Object.keys(huge ?? {}).filter((key) => key.includes(';range='))
      expect(rangedKeys.length).toBeGreaterThan(0)
    })
  })

  describe('with a small window, forcing many round trips', () => {
    beforeEach(async () => {
      // A 100-value cap turns 3,500 members into dozens of windows, which
      // stresses the walk far harder than the realistic default does.
      directory = await startMockDirectory({ maxValRange: 100 })
      ad = connect()
    })

    it('still returns every member', async () => {
      const group = await ad.findGroup(HUGE_GROUP.cn, { attributes: ['member'] })
      const members = (group?.member ?? []) as string[]

      expect(members).toHaveLength(HUGE_GROUP.memberCount)
      expect(new Set(members).size).toBe(HUGE_GROUP.memberCount)
    })
  })
})
