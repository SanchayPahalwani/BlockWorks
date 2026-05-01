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

const TISSUES = ['blood', 'tumor', 'normal', 'liver', 'lung', 'kidney', 'brain'] as const
const CONDITIONS = ['healthy', 'disease', 'treated', 'control'] as const
const SEXES = ['M', 'F'] as const

function pick<T>(rand: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)]
}

function rangeInt(rand: () => number, min: number, max: number): number {
  return Math.floor(min + rand() * (max - min + 1))
}

interface Sample {
  sample_id: string
  patient_id: string
  tissue: string
  condition: string
  age: number
  sex: string
  sequencing_depth: number
  pass_qc: boolean
}

function generateRow(rand: () => number, sampleIndex: number, patientMap: Map<number, string>): Sample {
  // Sample ID: S000001, S000002, ...
  const sample_id = `S${String(sampleIndex + 1).padStart(6, '0')}`

  // Patient ID: shared across ~5 samples on average
  // For every 5 samples, assign to a new patient
  const patientIndex = Math.floor(sampleIndex / 5)
  let patient_id = patientMap.get(patientIndex)
  if (!patient_id) {
    patient_id = `P${String(patientIndex + 1).padStart(5, '0')}`
    patientMap.set(patientIndex, patient_id)
  }

  const tissue = pick(rand, TISSUES)
  const condition = pick(rand, CONDITIONS)
  const age = rangeInt(rand, 18, 89)
  const sex = pick(rand, SEXES)
  const sequencing_depth = rangeInt(rand, 5000000, 50000000)
  // pass_qc: true ~88% of the time
  const pass_qc = rand() < 0.88

  return { sample_id, patient_id, tissue, condition, age, sex, sequencing_depth, pass_qc }
}

function generate(rows: number, seed: number): string {
  const rand = mulberry32(seed)
  const patientMap = new Map<number, string>()
  const lines = ['sample_id,patient_id,tissue,condition,age,sex,sequencing_depth,pass_qc']
  for (let i = 0; i < rows; i++) {
    const r = generateRow(rand, i, patientMap)
    lines.push([r.sample_id, r.patient_id, r.tissue, r.condition, r.age, r.sex, r.sequencing_depth, r.pass_qc].join(','))
  }
  return lines.join('\n') + '\n'
}

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// Generate 10K and 100K CSVs
const csv10k = generate(10000, 42)
const outPath10k = join(__dirname, '..', 'fixtures', 'rnaseq-10k.csv')
writeFileSync(outPath10k, csv10k, 'utf-8')
// eslint-disable-next-line no-console
console.log(`Wrote ${outPath10k} (${csv10k.split('\n').length - 2} rows)`)

const csv100k = generate(100000, 42)
const outPath100k = join(__dirname, '..', 'fixtures', 'rnaseq-100k.csv')
writeFileSync(outPath100k, csv100k, 'utf-8')
// eslint-disable-next-line no-console
console.log(`Wrote ${outPath100k} (${csv100k.split('\n').length - 2} rows)`)
