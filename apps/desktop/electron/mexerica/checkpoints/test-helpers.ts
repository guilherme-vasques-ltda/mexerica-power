// Shared by the checkpoint tests: a real temporary folder and its vault.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { folderIdentity } from '../../project-workspaces/paths.ts'

import { begin, end } from './engine.ts'

import type { Folder } from './types.ts'

export function sandbox() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-checkpoints-')))
  const root = path.join(dir, 'project')
  const base = path.join(dir, 'data', 'mexerica', 'checkpoints')
  const vault = path.join(base, 'a'.repeat(32), 'b'.repeat(32))

  mkdirSync(root, { recursive: true })
  const write = (rel: string, data: string | Buffer) => {
    const file = path.join(root, ...rel.split('/'))

    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, data)

    return file
  }
  const folder: Folder = { root, identity: 'identity', vault }

  return {
    dir,
    root,
    base,
    vault,
    folder,
    write,
    done: () => rmSync(dir, { recursive: true, force: true }),
  }
}

const plenty = { free: () => Promise.resolve(Number.MAX_SAFE_INTEGER) }

/** A sandbox whose folder has its real identity, as an accepted folder does. */
export async function realBox() {
  const box = sandbox()

  box.folder.identity = (await folderIdentity(box.root)).identity

  return box
}

/** One round of a conversation that runs `work`. */
export async function round(box: ReturnType<typeof sandbox>, work: () => void, turnKey = 'r1') {
  const budget = { totalUsed: 0 }
  const begun = await begin(box.folder, [box.base], budget, new AbortController().signal, plenty)

  work()
  const record = await end(
    box.folder,
    [box.base],
    budget,
    { begun, turn: { teamId: 't', sessionId: 'c1', turnKey }, flags: [] },
    { ...plenty, now: () => begun.at + Number(turnKey.slice(1)) },
  )

  if (!record) throw new Error('No change')

  return record
}
