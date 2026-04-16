import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let x = t
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

const SECTORS = ['AI/ML', 'Biotech', 'Fintech', 'SaaS', 'Climate', 'Cybersecurity'] as const
const STAGES = ['Seed', 'Series A', 'Series B', 'Series C', 'Series D+'] as const
const COUNTRIES = ['USA', 'UK', 'Germany', 'Israel', 'Spain', 'Japan', 'India', 'Brazil'] as const

// Weights for stage distribution — more early-stage startups than late-stage
const STAGE_WEIGHTS = [40, 30, 15, 10, 5]

// Funding ranges (millions) per stage — tuples of [min, max]
const FUNDING_RANGES: Record<(typeof STAGES)[number], [number, number]> = {
  'Seed':      [0.5,   5],
  'Series A':  [3,    25],
  'Series B':  [15,   80],
  'Series C':  [50,  200],
  'Series D+': [100, 500],
}

// Valuation multipliers per stage — tuples of [min, max] applied to funding
const VALUATION_MULTIPLIERS: Record<(typeof STAGES)[number], [number, number]> = {
  'Seed':      [4,  12],
  'Series A':  [5,  15],
  'Series B':  [6,  20],
  'Series C':  [8,  25],
  'Series D+': [10, 30],
}

const EMPLOYEE_RANGES: Record<(typeof STAGES)[number], [number, number]> = {
  'Seed':      [5,   30],
  'Series A':  [20,  100],
  'Series B':  [80,  400],
  'Series C':  [300, 1500],
  'Series D+': [1000, 5000],
}

const NAME_PREFIXES = ['Neuro', 'Quantum', 'Helio', 'Astra', 'Lumen', 'Vero', 'Kairo', 'Omni', 'Cyto', 'Tera', 'Forge', 'Vita', 'Orbit', 'Nexa', 'Pulse', 'Synth', 'Atlas', 'Echo', 'Prism', 'Zenith']
const NAME_SUFFIXES = ['Labs', 'AI', 'Bio', 'Dynamics', 'Works', 'Systems', 'Health', 'Cloud', 'Core', 'Analytics', 'Robotics', 'Materials', 'Networks', 'Sciences', 'Studios', 'Technologies', 'Security', 'Ventures']

function pick<T>(rand: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)]
}

function weightedPick<T extends string>(rand: () => number, values: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((a, b) => a + b, 0)
  const r = rand() * total
  let acc = 0
  for (let i = 0; i < values.length; i++) {
    acc += weights[i]
    if (r < acc) return values[i]
  }
  return values[values.length - 1]
}

function rangeFloat(rand: () => number, min: number, max: number): number {
  return min + rand() * (max - min)
}

function rangeInt(rand: () => number, min: number, max: number): number {
  return Math.floor(rangeFloat(rand, min, max + 1))
}

interface Startup {
  company: string
  sector: string
  stage: string
  funding_m: number
  valuation_m: number
  employees: number
  founded_year: number
  hq_country: string
}

function generateRow(rand: () => number, usedNames: Set<string>): Startup {
  let company: string
  do {
    company = `${pick(rand, NAME_PREFIXES)}${pick(rand, NAME_SUFFIXES)}`
  } while (usedNames.has(company))
  usedNames.add(company)

  const stage = weightedPick(rand, STAGES, STAGE_WEIGHTS)
  const [fundMin, fundMax] = FUNDING_RANGES[stage]
  const funding_m = Number(rangeFloat(rand, fundMin, fundMax).toFixed(1))
  const [multMin, multMax] = VALUATION_MULTIPLIERS[stage]
  const valuation_m = Number((funding_m * rangeFloat(rand, multMin, multMax)).toFixed(1))
  const [empMin, empMax] = EMPLOYEE_RANGES[stage]
  const employees = rangeInt(rand, empMin, empMax)
  const founded_year = rangeInt(rand, 2015, 2024)
  const sector = pick(rand, SECTORS)
  const hq_country = pick(rand, COUNTRIES)

  return { company, sector, stage, funding_m, valuation_m, employees, founded_year, hq_country }
}

function generate(rows: number, seed: number): string {
  const rand = mulberry32(seed)
  const usedNames = new Set<string>()
  const lines = ['company,sector,stage,funding_m,valuation_m,employees,founded_year,hq_country']
  for (let i = 0; i < rows; i++) {
    const r = generateRow(rand, usedNames)
    lines.push([r.company, r.sector, r.stage, r.funding_m, r.valuation_m, r.employees, r.founded_year, r.hq_country].join(','))
  }
  return lines.join('\n') + '\n'
}

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const outPath = join(__dirname, '..', 'fixtures', 'startups.csv')
const csv = generate(200, 1337)
writeFileSync(outPath, csv, 'utf-8')
// eslint-disable-next-line no-console
console.log(`Wrote ${outPath} (${csv.split('\n').length - 2} rows)`)
