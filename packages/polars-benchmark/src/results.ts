import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export interface QueryResult {
  query: string
  rows: number
  runs: number
  ms: number[]
  peakRssMb: number
  resultRows: number
}

export function summarize(ms: number[]): { min: number; median: number; p95: number } {
  const sorted = [...ms].sort((a, b) => a - b)
  const min = sorted[0]
  const median = sorted[Math.floor(sorted.length / 2)]
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
  return { min, median, p95 }
}

export function formatRow(r: QueryResult): string {
  const s = summarize(r.ms)
  return [
    r.query.padEnd(48),
    `${r.rows.toLocaleString('en-US')} rows`.padEnd(15),
    `min ${s.min} ms`.padEnd(13),
    `med ${s.median} ms`.padEnd(13),
    `p95 ${s.p95} ms`.padEnd(13),
    `peak ${r.peakRssMb} MB`.padEnd(15),
    `→ ${r.resultRows.toLocaleString('en-US')} rows`,
  ].join('  ')
}

export function writeResultsJson(path: string, results: QueryResult[]): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
}
