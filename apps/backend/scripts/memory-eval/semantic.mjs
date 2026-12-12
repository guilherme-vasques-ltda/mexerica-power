// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Offline experiment with a standalone Transformers.js installation and local ONNX weights.
// Input is restricted to public synthetic examples, never production embeddings.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'))
const [path, lexical] = process.argv.slice(2)
const { env, pipeline } = await import(
  createRequire(resolve(path, 'package.json')).resolve('@huggingface/transformers')
)
env.allowRemoteModels = false
env.localModelPath = resolve(path) + '/'
const model = await pipeline('feature-extraction', 'encoder', {
  device: 'cpu',
  dtype: 'q8',
  session_options: { intraOpNumThreads: 2 },
})
const encode = async (values) =>
  (await model(values, { pooling: 'mean', normalize: true })).tolist()
const rows = Object.values(cases).flat()
const docs = await encode(rows.map(([text]) => text))
const ranks = lexical
  ? JSON.parse(readFileSync(lexical, 'utf8').trim().split('\n').at(-1)).top
  : null
const hits = { semantic: [0, 0], hybrid: [0, 0] }
const time = []
for (const [index, [, query]] of rows.entries()) {
  const start = performance.now()
  const [vector] = await encode([query])
  const scores = docs.map((doc, id) => ({
    id,
    score: doc.reduce((sum, v, i) => sum + v * vector[i], 0),
  }))
  const sorted = scores.sort((a, b) => b.score - a.score).map((s) => s.id)
  time.push(performance.now() - start)
  const bucket = index % 10 < 5 ? 0 : 1
  if (sorted.slice(0, 5).includes(index)) hits.semantic[bucket]++
  if (!ranks) continue
  const combined = new Map()
  for (const list of [ranks[index], sorted.slice(0, 5)])
    for (const [pos, id] of list.entries())
      combined.set(id, (combined.get(id) ?? 0) + 1 / (60 + pos))
  if (
    [...combined]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .some(([id]) => id === index)
  )
    hits.hybrid[bucket]++
}
time.sort((a, b) => a - b)
console.log(JSON.stringify({ hits, p95Ms: time[Math.ceil(0.95 * time.length) - 1] }))
await model.dispose()
