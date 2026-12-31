import { appendFileSync, readFileSync } from 'node:fs'

// Record effective settings at prompt acceptance, not catalog or session setup.
export function receipt(assistant, turn, model, effort) {
  if (!process.env.FIXTURE_RECEIPTS) return
  const marker = readFileSync('marker', 'utf8').trim()
  const entry = { marker, assistant, turn, model, effort: effort ?? null }
  appendFileSync(process.env.FIXTURE_RECEIPTS, JSON.stringify(entry) + '\n')
}
