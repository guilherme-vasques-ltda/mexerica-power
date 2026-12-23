// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'

/** Past the longest a send may take, so a file still being sent is never touched. */
const LEFT_MS = 10 * 60_000

/**
 * The WhatsApp library writes a file it sends to the temporary folder and removes it afterwards,
 * unless the program stops halfway. A folder of our own is where those are looked for.
 */
export async function useOwnTempDir(dir: string): Promise<void> {
  await mkdir(dir, { mode: 0o700, recursive: true })
  for (const name of ['TMPDIR', 'TMP', 'TEMP']) process.env[name] = dir
}

export async function dropLeftFiles(dir: string, now = Date.now()): Promise<void> {
  for (const name of await readdir(dir).catch(() => [])) {
    const file = path.join(dir, name)
    const { mtimeMs } = await stat(file).catch(() => ({ mtimeMs: now }))

    if (now - mtimeMs > LEFT_MS) await rm(file, { force: true, recursive: true }).catch(() => {})
  }
}
