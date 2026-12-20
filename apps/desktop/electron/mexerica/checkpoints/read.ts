// Reading the copies (MEP-1305), and nothing else: the rounds of a folder and a copy by its sha.
// Nothing here writes, so other views (the changes panel, MEP-1381) can read the same vault.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { LIMITS } from './limits.ts'
import { readBlob } from './store.ts'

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

/** The round a conversation's prompt started, by the key the server gave it. */
export async function findTurn(vault: string, sessionId: string, turnKey: string) {
  return (await readTurns(vault)).find(
    ({ record }) => record.sessionId === sessionId && record.turnKey === turnKey,
  )?.record
}

/** A conversation's last round in this folder. */
export async function latestTurn(vault: string, sessionId: string) {
  return (await readTurns(vault)).findLast(({ record }) => record.sessionId === sessionId)?.record
}

/** A copy by its sha, at most 5 MB, checked against the sha as it is read. */
export const readCopy = (vault: string, hash: string) => readBlob(vault, hash, LIMITS.fileBytes)
