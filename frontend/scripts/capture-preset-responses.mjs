#!/usr/bin/env node
/**
 * Saves real backend responses for presets A, B, C and E (and the preset list) to
 * src/test/live/, for the Copilot's evidence and hallucination tests. The backend is
 * deterministic, so a regenerated file differs only in solve-time fields.
 *
 * Usage (backend running): node scripts/capture-preset-responses.mjs [base-url]
 */
import { mkdirSync, writeFileSync } from 'node:fs'

const base = process.argv[2] ?? 'http://127.0.0.1:8000'
const out = 'src/test/live'
const presets = ['normal_day', 'evening_grid_failure', 'extended_grid_failure', 'combined_extreme_stress']

mkdirSync(out, { recursive: true })
const list = await fetch(`${base}/api/energy/presets`)
if (!list.ok) {
  console.error(`Could not read ${base}/api/energy/presets: HTTP ${list.status}. Start the backend first.`)
  process.exit(1)
}
writeFileSync(`${out}/presets.json`, JSON.stringify(await list.json(), null, 2) + '\n')
for (const preset of presets) {
  const response = await fetch(`${base}/api/optimization/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preset }),
  })
  if (!response.ok) {
    console.error(`Run of ${preset} failed: HTTP ${response.status}`)
    process.exit(1)
  }
  writeFileSync(`${out}/${preset}.json`, JSON.stringify(await response.json(), null, 2) + '\n')
  console.log(`Saved ${out}/${preset}.json`)
}
