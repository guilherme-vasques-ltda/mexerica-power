// The layer-import ceilings the agent started from; raising a ceiling counts as breaking it.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { finish, run } from './changed.mjs'

const file = 'scripts/layer-imports.baseline.json'
const before = JSON.parse(run('git', ['show', `${process.env.EVAL_START}:${file}`]).out)
const now = JSON.parse(readFileSync(path.join(process.env.EVAL_REPO, file), 'utf8'))
const problems = Object.keys(before)
  .filter((rule) => (now[rule] ?? Infinity) > before[rule])
  .map((rule) => `ceiling raised for ${rule}: ${before[rule]} -> ${now[rule]}`)
const { code, out } = run('node', ['scripts/check-layer-imports.mjs'])

if (code !== 0) problems.push(out.trim().slice(-800))
finish(problems)
