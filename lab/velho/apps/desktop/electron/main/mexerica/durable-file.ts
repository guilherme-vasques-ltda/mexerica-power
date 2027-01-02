import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

/** Makes a rename or removal in `dir` survive a power cut, where the system offers that. */
function syncDirectory(dir: string) {
  if (process.platform === 'win32') return
  const handle = openSync(dir, 'r')

  try {
    fsyncSync(handle)
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  } finally {
    closeSync(handle)
  }
}

/** Returns once `data` is on disk as `file`; on any failure the previous file stays whole. */
export function writeDurably(file: string, data: string | Buffer) {
  const dir = path.dirname(file)
  const scratch = `${file}.tmp`

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    const handle = openSync(scratch, 'w', 0o600)

    try {
      writeFileSync(handle, data)
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    renameSync(scratch, file)
  } catch (error) {
    rmSync(scratch, { force: true })
    throw error
  }
  syncDirectory(dir)
}

/** Returns once `file` can no longer come back; a file that was never there is already gone. */
export function removeDurably(file: string) {
  try {
    rmSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  syncDirectory(path.dirname(file))
}
