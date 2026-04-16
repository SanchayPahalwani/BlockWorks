import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  blockIndexTemplate,
  blockPackageJsonTemplate,
  blockTsconfigTemplate,
} from './templates.js'

export interface ScaffoldInput {
  name: string
  id: string
  dir: string
}

export function scaffoldBlock({ name, id, dir }: ScaffoldInput): void {
  if (existsSync(dir) && readdirSync(dir).length > 0) {
    throw new Error(`Directory already exists and is not empty: ${dir}`)
  }

  mkdirSync(dir, { recursive: true })

  writeFileSync(join(dir, 'index.ts'), blockIndexTemplate({ name, id }), 'utf-8')
  writeFileSync(join(dir, 'package.json'), blockPackageJsonTemplate({ name, id }), 'utf-8')
  writeFileSync(join(dir, 'tsconfig.json'), blockTsconfigTemplate(), 'utf-8')
}
