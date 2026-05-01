import { describe, it, expect } from 'vitest'
import { input, arg } from '../src/index.js'

describe('input builder (renamed public surface)', () => {
  it('exports all the same methods as arg', () => {
    expect(Object.keys(input).sort()).toEqual(
      ['boolean', 'columnSelect', 'enum', 'file', 'number', 'string'],
    )
  })

  it('input.string produces the same shape as arg.string', () => {
    expect(input.string({ label: 'x' })).toEqual(arg.string({ label: 'x' }))
  })

  it('input.enum preserves the literal union', () => {
    const def = input.enum(['a', 'b'] as const, { label: 'mode' })
    expect(def.type).toBe('enum')
    expect(def.options).toEqual(['a', 'b'])
  })

  it('input and arg are the same reference (alias, not a copy)', () => {
    expect(input).toBe(arg)
  })
})
