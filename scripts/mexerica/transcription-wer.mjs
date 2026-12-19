#!/usr/bin/env node
// Word error rate per provider (MEP-944) over a folder of clip.ogg + clip.txt; keys from MAMUTE_API_KEY
// and DEEPGRAM_API_KEY, never printed. Each run spends the account's credit: only with approval.
import { readdir, readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const AUDIO = new Set(['.mp3', '.m4a', '.ogg', '.oga', '.opus', '.wav', '.webm', '.mp4', '.flac'])
const MAMUTE = 'https://api.mamutecloud.com'
const DEEPGRAM =
  'https://api.deepgram.com/v1/listen?model=nova-3&detect_language=true&smart_format=true&mip_opt_out=true'

/** A word without the apostrophes and hyphens around it. */
function trimMarks(word) {
  let start = 0
  let end = word.length

  while (start < end && "'-".includes(word[start])) start += 1
  while (end > start && "'-".includes(word[end - 1])) end -= 1

  return word.slice(start, end)
}

/** Lower case, accents kept, punctuation dropped: the words a listener would count. */
export function words(text) {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/u)
    .map(trimMarks)
    .filter(Boolean)
}

/** Fewest substitutions, deletions and insertions turning `reference` into `hypothesis`. */
export function editDistance(reference, hypothesis) {
  let previous = Array.from({ length: hypothesis.length + 1 }, (_, index) => index)

  for (let i = 1; i <= reference.length; i++) {
    const current = [i]

    for (let j = 1; j <= hypothesis.length; j++) {
      const swap = previous[j - 1] + (reference[i - 1] === hypothesis[j - 1] ? 0 : 1)

      current[j] = Math.min(swap, previous[j] + 1, current[j - 1] + 1)
    }
    previous = current
  }

  return previous[hypothesis.length]
}

/** Word error rate: edits over the reference's word count; null for an empty reference. */
export function wordErrorRate(reference, hypothesis) {
  const expected = words(reference)

  if (expected.length === 0) return null

  return editDistance(expected, words(hypothesis)) / expected.length
}

/** All files' edits over all reference words, so long files weigh more than short ones. */
export function pooledRate(results) {
  let edits = 0
  let total = 0

  for (const { reference, hypothesis } of results) {
    const expected = words(reference)

    edits += editDistance(expected, words(hypothesis))
    total += expected.length
  }

  return total === 0 ? null : edits / total
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms))

async function mamute(key, bytes) {
  const call = async (path, init = {}) => {
    const response = await fetch(`${MAMUTE}${path}`, {
      ...init,
      headers: { Authorization: key, 'Content-Type': 'application/json' },
    })

    if (!response.ok) throw new Error(`mamute answered ${response.status}`)

    return (await response.json()).data
  }
  const upload = await call('/v1/transcripts/upload', { method: 'POST' })
  const put = await fetch(upload.uploadUrl, { method: 'PUT', body: bytes })

  if (!put.ok) throw new Error(`mamute upload answered ${put.status}`)
  let state = await call('/v1/transcripts?wait=false', {
    method: 'POST',
    body: JSON.stringify({ uploadKey: upload.uploadKey }),
  })

  for (let tries = 0; state.status !== 'done' && tries < 120; tries++) {
    if (state.status === 'error' || state.status === 'failed') throw new Error('mamute failed')
    await pause(5_000)
    state = await call(`/v1/transcripts/${state.id}`)
  }

  return String(state.text ?? '')
}

async function deepgram(key, bytes) {
  const response = await fetch(DEEPGRAM, {
    method: 'POST',
    headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/octet-stream' },
    body: bytes,
  })

  if (!response.ok) throw new Error(`deepgram answered ${response.status}`)
  const answer = await response.json()

  return String(answer?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '')
}

const PROVIDERS = { mamute: [mamute, 'MAMUTE_API_KEY'], deepgram: [deepgram, 'DEEPGRAM_API_KEY'] }

async function main(argv) {
  const folder = argv.find((arg) => !arg.startsWith('--'))
  const listed = argv.find((arg) => arg.startsWith('--providers='))?.slice(12)
  const names = (listed ?? 'mamute,deepgram').split(',').filter((name) => PROVIDERS[name])

  if (!folder)
    throw new Error('usage: transcription-wer.mjs <folder> [--providers=mamute,deepgram]')
  const files = (await readdir(folder)).filter((name) => AUDIO.has(extname(name).toLowerCase()))
  const rows = []

  for (const name of names) {
    const [transcribe, variable] = PROVIDERS[name]
    const key = process.env[variable]

    if (!key) {
      console.log(`${name}: skipped, ${variable} is not set`)
      continue
    }
    const results = []

    for (const file of files.sort()) {
      const stem = basename(file, extname(file))
      const reference = await readFile(join(folder, `${stem}.txt`), 'utf8').catch(() => null)

      if (reference === null) continue
      try {
        const hypothesis = await transcribe(key, await readFile(join(folder, file)))
        const rate = wordErrorRate(reference, hypothesis)

        results.push({ reference, hypothesis })
        rows.push({ provider: name, file, wer: rate === null ? '-' : rate.toFixed(3) })
      } catch (error) {
        rows.push({ provider: name, file, wer: `error: ${error.message}` })
      }
    }
    const pooled = pooledRate(results)

    rows.push({
      provider: name,
      file: '(all files)',
      wer: pooled === null ? '-' : pooled.toFixed(3),
    })
  }
  console.table(rows)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
