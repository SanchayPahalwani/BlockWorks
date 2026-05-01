import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scaffoldBlock } from '../src/scaffold.js'

describe('scaffoldBlock', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'blockwork-cli-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('creates index.ts, package.json, and tsconfig.json', () => {
    const out = join(tempDir, 'my-block')
    scaffoldBlock({ name: 'My Block', id: '@blockwork/my-block', dir: out })
    expect(existsSync(join(out, 'index.ts'))).toBe(true)
    expect(existsSync(join(out, 'package.json'))).toBe(true)
    expect(existsSync(join(out, 'tsconfig.json'))).toBe(true)
  })

  it('embeds the name and id into the generated index.ts', () => {
    const out = join(tempDir, 'my-block')
    scaffoldBlock({ name: 'My Fancy Block', id: '@acme/fancy', dir: out })
    const indexContent = readFileSync(join(out, 'index.ts'), 'utf-8')
    expect(indexContent).toContain("id: '@acme/fancy'")
    expect(indexContent).toContain("name: 'My Fancy Block'")
    expect(indexContent).toContain("import { defineBlock, input, port } from '@blockwork/sdk'")
  })

  it('embeds the id into package.json', () => {
    const out = join(tempDir, 'my-block')
    scaffoldBlock({ name: 'My Block', id: '@acme/thing', dir: out })
    const pkg = JSON.parse(readFileSync(join(out, 'package.json'), 'utf-8'))
    expect(pkg.name).toBe('@acme/thing')
    expect(pkg.dependencies['@blockwork/sdk']).toBe('workspace:*')
  })

  it('refuses to overwrite an existing non-empty directory', () => {
    const out = join(tempDir, 'existing')
    scaffoldBlock({ name: 'First', id: '@blockwork/first', dir: out })
    expect(() =>
      scaffoldBlock({ name: 'Second', id: '@blockwork/second', dir: out }),
    ).toThrow(/already exists/i)
  })

  it('creates nested parent directories if needed', () => {
    const out = join(tempDir, 'deep', 'nested', 'path', 'my-block')
    scaffoldBlock({ name: 'Nested', id: '@blockwork/nested', dir: out })
    expect(existsSync(join(out, 'index.ts'))).toBe(true)
  })
})
