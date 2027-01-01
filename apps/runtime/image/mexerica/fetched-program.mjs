// Mexerica: the one way a program the computer lacks is downloaded: from its own project's address,
// at a fixed version and digest, into the person's folder. None of them ships with Mexerica (NOTICE).
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'

const DOWNLOAD_TIMEOUT_MS = 30 * 60_000

/** One copy for every agent, account and conversation of this user, whatever home an agent is given. */
export function programsFolder(platform = process.platform, home = userInfo().homedir) {
  if (platform === 'win32') return join(home, 'AppData', 'Local', 'Mexerica')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Mexerica')

  return join(home, '.local', 'share', 'mexerica')
}

export async function download({ url, sha256 }, file, signal) {
  const limit = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, limit]) : limit })
  const { host } = new URL(url)

  if (!response.ok || !response.body) throw new Error(`${host} answered ${response.status}`)
  const hash = createHash('sha256')
  const out = await open(file, 'w')

  try {
    for await (const chunk of response.body) {
      hash.update(chunk)
      await out.writeFile(chunk)
    }
  } finally {
    await out.close()
  }
  if (hash.digest('hex') !== sha256)
    throw new Error(`the file from ${host} is not the one that was published`)
}

/** An antivirus can hold the files it is still reading, which stops a rename for a moment. */
async function settle(from, to, ready) {
  for (let tries = 0; ; tries++)
    try {
      return await rename(from, to)
    } catch (error) {
      // Another conversation finished it first.
      if (existsSync(join(to, ready))) return undefined
      if (tries === 20) throw error
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
}

/**
 * Downloads `files` and opens each with its `unpack(archive, folder, signal)`, which may answer with
 * another folder where the program landed. `folder` appears only whole. `ready` is the file in it that
 * proves the program is there.
 */
export async function fetchProgram({ folder, ready, files, signal }) {
  if (existsSync(join(folder, ready))) return
  const partial = `${folder}.${process.pid}`
  let unpacked = join(partial, 'program')

  try {
    await mkdir(unpacked, { recursive: true })
    for (const file of files) {
      // A program that unpacks itself has to end in .exe to run.
      const archive = join(partial, 'archive.exe')

      await download(file, archive, signal)
      unpacked = (await file.unpack(archive, unpacked, signal)) ?? unpacked
      await rm(archive, { force: true, maxRetries: 5 }).catch(() => {})
    }
    if (!existsSync(join(unpacked, ready))) throw new Error('it did not unpack')
    await settle(unpacked, folder, ready)
  } finally {
    await rm(partial, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  }
}
