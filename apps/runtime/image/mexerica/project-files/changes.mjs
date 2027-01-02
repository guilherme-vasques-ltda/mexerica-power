// Mexerica (MEP-2716): what one request prepared, for the single confirmation at its end, and the
// saving of only what the person kept ticked. A yes names each file by what was shown, new and
// original; it saves into the project's saved layer, never into the person's folder, and runs nothing.
import fs from 'node:fs'
import path from 'node:path'

import { sensitivePath, UNSEEN } from './names.mjs'
import { closeStaging, digestOf, fileIn, readBases, writeInto } from './write.mjs'

export function warningsOf(key, before, after) {
  const texts = [before ?? '', after ?? '']

  return [
    ...(sensitivePath(key) || texts.some((text) => text.startsWith('#!')) ? ['runs'] : []),
    ...(UNSEEN.test(after ?? '') ? ['hidden'] : []),
  ]
}

const roots = (folders) =>
  folders.filter((one) => fs.existsSync(one)).map((one) => fs.realpathSync.native(one))

const currentOf = (layers, parts) => {
  for (const layer of layers) {
    const text = fileIn(layer, parts)

    if (text !== null) return text
  }

  return null
}

/**
 * One entry per prepared file, and the request closes: what is shown is what can be saved. `ticked`
 * is how each starts on the confirmation; no warning only means none of these was found.
 */
export function stagedChanges({ staging, saved, base }) {
  const [top] = roots([staging])

  if (!top) return []
  closeStaging(top)
  const below = roots([saved, base])

  return Object.entries(readBases(top)).map(([key, was]) => {
    const parts = key.split('/')
    const before = currentOf(below, parts)
    const after = fileIn(top, parts)
    const original = before === null ? null : digestOf(before)
    const stale = after === null || original !== was
    const warnings = warningsOf(key, before, after)

    return {
      key,
      kind: was === null ? 'new' : 'changed',
      before,
      after,
      original,
      shown: after === null ? null : digestOf(after),
      stale,
      warnings,
      ticked: !stale && !warnings.length,
    }
  })
}

/**
 * For each saved file: `from`, what the person's folder held before any of it, and `to`, what the
 * yes approved. Bringing it into the folder checks both.
 */
const ORIGINS = '.mexerica-origin.json'

export function readOrigins(saved) {
  try {
    return JSON.parse(fs.readFileSync(path.join(saved, ORIGINS), 'utf8'))
  } catch {
    return {}
  }
}

export const writeOrigins = (saved, origins) =>
  fs.writeFileSync(path.join(saved, ORIGINS), JSON.stringify(origins))

/** Saves the chosen files exactly as shown; any other, and any changed since, stays out. */
export function saveStaged(folders, chosen) {
  const changes = new Map(stagedChanges(folders).map((one) => [one.key, one]))
  const kept = []
  const dropped = []

  fs.mkdirSync(folders.saved, { recursive: true, mode: 0o700 })
  const saved = fs.realpathSync.native(folders.saved)

  for (const { key, shown, original } of chosen) {
    const change = changes.get(key)

    if (!change || change.stale || change.shown !== shown || change.original !== original) {
      dropped.push(key)
      continue
    }
    const parts = key.split('/')
    const origins = readOrigins(saved)
    const held = folders.base && roots([folders.base])[0]
    const first = held ? fileIn(held, parts) : null

    origins[key] = {
      ...origins[key],
      from: origins[key] ? origins[key].from : first === null ? null : digestOf(first),
      to: change.shown,
    }
    writeInto(saved, parts, change.after)
    writeOrigins(saved, origins)
    kept.push(key)
  }
  fs.rmSync(folders.staging, { recursive: true, force: true })

  return { saved: kept, dropped }
}
