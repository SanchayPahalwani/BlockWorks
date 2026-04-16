import { describe, it, expect } from 'vitest'
import { parseArgs } from '../src/parse-args.js'

describe('parseArgs', () => {
  it('parses the command', () => {
    const result = parseArgs(['create', 'my-block'])
    expect(result.command).toBe('create')
    expect(result.name).toBe('my-block')
  })

  it('uses kebab-case from a name with spaces as default id suffix', () => {
    const result = parseArgs(['create', 'My Fancy Block'])
    expect(result.id).toBe('@blockwork/my-fancy-block')
  })

  it('respects explicit --id flag', () => {
    const result = parseArgs(['create', 'foo', '--id', '@acme/thing'])
    expect(result.id).toBe('@acme/thing')
  })

  it('respects explicit --dir flag', () => {
    const result = parseArgs(['create', 'foo', '--dir', 'custom/path'])
    expect(result.dir).toBe('custom/path')
  })

  it('defaults --dir to blocks/<kebab-name>', () => {
    const result = parseArgs(['create', 'My Block'])
    expect(result.dir).toBe('blocks/my-block')
  })

  it('throws on unknown command', () => {
    expect(() => parseArgs(['delete', 'x'])).toThrow(/unknown command/i)
  })

  it('throws when create is missing a name', () => {
    expect(() => parseArgs(['create'])).toThrow(/name is required/i)
  })

  it('throws on unknown flag', () => {
    expect(() => parseArgs(['create', 'foo', '--bogus', 'x'])).toThrow(/unknown flag/i)
  })

  it('throws on --id without a value', () => {
    expect(() => parseArgs(['create', 'foo', '--id'])).toThrow(/--id requires a value/i)
  })

  it('throws when name has no alphanumeric characters', () => {
    expect(() => parseArgs(['create', '---'])).toThrow(/alphanumeric/i)
  })
})
