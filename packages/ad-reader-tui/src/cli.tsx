/**
 * Entry point for `ad-reader`.
 *
 * No shebang here: tsup's `banner` option adds one to the bundle. A second copy
 * in the source lands on line 2 of the output, where it is a syntax error
 * rather than a comment — which breaks the published binary completely.
 */

import { render } from 'ink'

import { App } from './app.js'
import { HELP_TEXT, loadConfig, parseFlags } from './config.js'

const VERSION = '1.0.0'

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2))

  if (flags.help) {
    process.stdout.write(`${HELP_TEXT}\n`)
    return
  }

  if (flags.version) {
    process.stdout.write(`${VERSION}\n`)
    return
  }

  const profile = await loadConfig(flags)

  const { waitUntilExit } = render(<App {...(profile ? { initialProfile: profile } : {})} />)
  await waitUntilExit()
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
