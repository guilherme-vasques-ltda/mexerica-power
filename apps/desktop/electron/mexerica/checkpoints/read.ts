// Reading the rounds of a folder's vault (MEP-1305), and nothing else: nothing here writes.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import type { CheckpointRecord } from './types.ts'

export const readJson = async <T>(file: string) => {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return undefined
  }
}

const isRecord = (value: CheckpointRecord | undefined): value is CheckpointRecord =>
  value?.v === 1 &&
  typeof value.sessionId === 'string' &&
  typeof value.turnKey === 'string' &&
  typeof value.endedAt === 'number' &&
  Array.isArray(value.files)

/** Every round written in a folder's vault, oldest first. */
export async function readTurns(vault: string) {
  const turns: { file: string; record: CheckpointRecord }[] = []
  const dir = path.join(vault, 'turns')

  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue
    const record = await readJson<CheckpointRecord>(path.join(dir, name))

    if (isRecord(record)) turns.push({ file: path.join(dir, name), record })
  }

  return turns.sort((a, b) => a.record.endedAt - b.record.endedAt)
}
