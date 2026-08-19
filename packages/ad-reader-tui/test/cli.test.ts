/**
 * Tests the built binary, not the source.
 *
 * The rest of the TUI suite imports `App` directly, which means it never
 * executes `dist/cli.js` — and a bundle can be broken in ways the source is
 * not. It was: tsup's `banner` option emits a shebang, the source carried one
 * too, and the duplicate landed on line 2 of the output where it is a syntax
 * error rather than a comment. `npx @flacito/ad-reader-tui` failed instantly
 * while every other test passed.
 *
 * So this suite runs the artefact that actually ships.
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { describe, expect, it } from 'vitest'

const run = promisify(execFile)
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js')

const built = existsSync(CLI)

if (!built) {
  console.warn(`\n  Skipping CLI tests: ${CLI} not found. Run \`npm run build\` first.\n`)
}

describe.skipIf(!built)('built CLI', () => {
  it('starts without a syntax error and prints help', async () => {
    const { stdout } = await run(process.execPath, [CLI, '--help'])

    expect(stdout).toContain('ad-reader')
    expect(stdout).toContain('Usage')
    expect(stdout).toContain('--base-dn')
  })

  it('prints a version', async () => {
    const { stdout } = await run(process.execPath, [CLI, '--version'])
    expect(stdout.trim()).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('says plainly that it cannot modify the directory', async () => {
    const { stdout } = await run(process.execPath, [CLI, '--help'])
    expect(stdout).toContain('cannot modify')
  })

  it('carries exactly one shebang, on the first line', async () => {
    const { readFile } = await import('node:fs/promises')
    const source = await readFile(CLI, 'utf8')
    const lines = source.split('\n')

    expect(lines[0]).toBe('#!/usr/bin/env node')
    expect(lines.filter((line) => line.startsWith('#!'))).toHaveLength(1)
  })
})
