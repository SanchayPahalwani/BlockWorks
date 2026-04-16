#!/usr/bin/env node
import { parseArgs } from './parse-args.js'
import { scaffoldBlock } from './scaffold.js'

function main(argv: readonly string[]): number {
  try {
    const parsed = parseArgs(argv)
    if (parsed.command === 'create') {
      scaffoldBlock({ name: parsed.name, id: parsed.id, dir: parsed.dir })
      process.stdout.write(
        `Created block at ${parsed.dir}\n` +
        `  id:   ${parsed.id}\n` +
        `  name: ${parsed.name}\n\n` +
        `Next:\n` +
        `  1. Edit ${parsed.dir}/index.ts to implement the block\n` +
        `  2. Add "${parsed.id}" to packages/desktop/package.json dependencies\n` +
        `  3. Register the block in packages/desktop/electron/ipc.ts\n` +
        `  4. Run \`pnpm install\` and \`pnpm build\`\n`,
      )
      return 0
    }
    return 1
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    process.stderr.write(`blockwork: ${message}\n`)
    return 1
  }
}

process.exit(main(process.argv.slice(2)))
