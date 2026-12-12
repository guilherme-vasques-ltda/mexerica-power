// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Offline child process. The parent owns timeouts, admission and cancellation.
import { once } from 'node:events'
import { stdin, stdout } from 'node:process'
import { fileURLToPath } from 'node:url'

import { env, LogLevel, pipeline } from '@huggingface/transformers'

env.allowRemoteModels = false
env.localModelPath = fileURLToPath(new URL('.', import.meta.url))
env.useFSCache = false
env.logLevel = LogLevel.NONE
env.fetch = () => {
  throw new Error('Offline worker')
}

async function emit(value) {
  if (!stdout.write(JSON.stringify(value) + '\n')) await once(stdout, 'drain')
}

// Bound even a malformed line without a newline. A valid batch fits with
// every UTF-16 unit escaped in JSON (16 x 1000 x 6 bytes plus framing).
async function* lines() {
  const maxBytes = 128 * 1024
  let line = ''
  let oversized = false

  stdin.setEncoding('utf8')
  for await (const chunk of stdin) {
    const parts = chunk.split('\n')

    for (const [index, part] of parts.entries()) {
      if (index) {
        yield oversized ? '' : line
        line = ''
        oversized = false
      }
      if (!oversized) {
        line += part
        oversized = Buffer.byteLength(line) > maxBytes
      }
    }
  }
  if (line) yield oversized ? '' : line
}

async function encode(model, texts) {
  const result = await model(texts, { pooling: 'mean', normalize: true })
  const vectors = result.tolist()

  if (
    vectors.length !== texts.length ||
    vectors.some((v) => v.length !== 384 || !(Math.abs(Math.hypot(...v) - 1) < 0.0001))
  )
    throw new Error('Invalid encoder output')

  return vectors
}

async function respond(model, line) {
  let id = null

  try {
    const request = JSON.parse(line)

    if (!Number.isSafeInteger(request?.id)) return { id, error: true }
    id = request.id
    const { texts } = request

    if (
      !Array.isArray(texts) ||
      !texts.length ||
      texts.length > 16 ||
      texts.some((text) => typeof text !== 'string' || text.length > 1000)
    )
      return { id, error: true }

    return { id, vectors: await encode(model, texts) }
  } catch {
    // No document, request or encoder error is logged or echoed.
    return { id, error: true }
  }
}

async function run() {
  const model = await pipeline('feature-extraction', 'encoder', {
    local_files_only: true,
    device: 'cpu',
    dtype: 'q8',
    session_options: { intraOpNumThreads: 2 },
  })

  try {
    await encode(model, ['warmup'])
    await emit({ ready: true })
    for await (const line of lines()) await emit(await respond(model, line))
  } finally {
    await model.dispose()
  }
}

run().catch(() => {
  process.exitCode = 1
})
