import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { cli: 'src/cli.tsx', index: 'src/index.ts' },
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'node22',
  external: ['react', 'ink', '@btwebb/activedirectory'],
  banner: { js: '#!/usr/bin/env node' },
})
