export interface ParsedArgs {
  command: 'create'
  name: string
  id: string
  dir: string
}

function toKebab(s: string): string {
  return s
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const command = argv[0]
  if (command !== 'create') {
    throw new Error(`Unknown command: ${command ?? '(none)'}. Usage: blockwork create <name> [--id <id>] [--dir <dir>]`)
  }

  const name = argv[1]
  if (!name || /^--[a-z]/i.test(name)) {
    throw new Error('name is required. Usage: blockwork create <name> [--id <id>] [--dir <dir>]')
  }

  let id: string | undefined
  let dir: string | undefined

  for (let i = 2; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--id') {
      const value = argv[++i]
      if (!value) throw new Error('--id requires a value')
      id = value
    } else if (flag === '--dir') {
      const value = argv[++i]
      if (!value) throw new Error('--dir requires a value')
      dir = value
    } else {
      throw new Error(`Unknown flag: ${flag}`)
    }
  }

  const kebab = toKebab(name)
  if (kebab === '') {
    throw new Error('name must contain at least one alphanumeric character')
  }
  return {
    command: 'create',
    name,
    id: id ?? `@blockwork/${kebab}`,
    dir: dir ?? `blocks/${kebab}`,
  }
}
