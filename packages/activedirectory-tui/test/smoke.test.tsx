/**
 * End-to-end smoke test: the TUI driven against a live mock directory.
 *
 * Renders the real app, types into the real inputs, and asserts on the frames
 * Ink produces. Snapshot-free on purpose — assertions are about behaviour a
 * user would notice, not about exact spacing.
 */

import { render } from 'ink-testing-library'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  BASE_DN,
  CREDENTIALS,
  KNOWN_GROUP,
  KNOWN_USER,
} from '../../activedirectory/test/mock-server/fixture.js'
import {
  type MockDirectory,
  startMockDirectory,
} from '../../activedirectory/test/mock-server/index.js'
import { App } from '../src/app.js'

/** Lets Ink flush effects and pending directory round trips. */
const settle = (ms = 120): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** ANSI down-arrow. A bare '[B' is literal text, not a key press. */
const DOWN = '\u001B[B'

/**
 * Sends one key press and yields.
 *
 * Escape sequences written back-to-back arrive as a single chunk, which Ink
 * parses as one key — so a loop of five synchronous writes moves the selection
 * once, not five times.
 */
async function press(stdin: { write: (data: string) => void }, key: string): Promise<void> {
  stdin.write(key)
  await settle(25)
}

describe('adtui', () => {
  let directory: MockDirectory

  beforeEach(async () => {
    directory = await startMockDirectory()
  })

  afterEach(async () => {
    await directory.close()
  })

  const profile = () => ({
    url: directory.url,
    baseDN: BASE_DN,
    username: CREDENTIALS.bindDn,
    password: CREDENTIALS.bindPassword,
  })

  it('connects automatically and shows the menu', async () => {
    const { lastFrame, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    expect(lastFrame()).toContain('Active Directory Explorer')
    expect(lastFrame()).toContain('Find users')
    unmount()
  })

  it('always advertises that it is read-only', async () => {
    const { lastFrame, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    expect(lastFrame()).toContain('read-only')
    unmount()
  })

  it('finds a user and shows their attributes', async () => {
    const { lastFrame, stdin, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    stdin.write('\r') // select "Find users"
    await settle(60)

    stdin.write(KNOWN_USER.username)
    await settle(60)
    stdin.write('\r') // search
    await settle()

    expect(lastFrame()).toContain('1 result')

    stdin.write('\r') // inspect
    await settle(60)

    expect(lastFrame()).toContain(KNOWN_USER.dn)
    expect(lastFrame()).toContain('sAMAccountName')
    unmount()
  })

  it('reports no results for an injection payload', async () => {
    const { lastFrame, stdin, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    stdin.write('\r')
    await settle(60)

    stdin.write('*')
    await settle(60)
    stdin.write('\r')
    await settle()

    // The wildcard is a literal name, so it matches nothing — the behaviour the
    // library this replaces got wrong.
    expect(lastFrame()).toContain('No results')
    unmount()
  })

  it('lists the members of a group', async () => {
    const { lastFrame, stdin, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    await press(stdin, DOWN) // Find groups
    await press(stdin, DOWN) // Group members
    stdin.write('\r')
    await settle(60)

    stdin.write(KNOWN_GROUP.cn)
    await settle(60)
    stdin.write('\r')
    await settle()

    expect(lastFrame()).toContain('result')
    unmount()
  })

  it('shows the root DSE', async () => {
    const { lastFrame, stdin, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    for (let i = 0; i < 5; i += 1) await press(stdin, DOWN)
    stdin.write('\r')
    await settle()

    expect(lastFrame()).toContain('Root DSE')
    expect(lastFrame()).toContain('namingContexts')
    unmount()
  })

  it('never sends a write operation while being driven', async () => {
    const { stdin, unmount } = render(<App initialProfile={profile()} />)
    await settle()

    stdin.write('\r')
    await settle(60)
    stdin.write(KNOWN_USER.username)
    stdin.write('\r')
    await settle()

    expect(directory.writeOperations).toEqual([])
    unmount()
  })

  it('surfaces a connection failure instead of pretending to be connected', async () => {
    const { lastFrame, unmount } = render(
      <App initialProfile={{ ...profile(), url: 'ldap://127.0.0.1:1' }} />,
    )
    await settle(300)

    expect(lastFrame()).toContain('Connect')
    unmount()
  })
})
