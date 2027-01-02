// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Says whether this machine has the memory and the disk for a heavy step.
import { statfsSync } from 'node:fs'
import os from 'node:os'

const GB = 1024 ** 3

/** What a shared machine keeps free; a small one, with nobody else on it, keeps a part of what it has. */
const KEEP = {
  memory: { most: 6 * GB, part: 0.6 },
  disk: { most: 20 * GB, part: 0.2 },
}

const gb = (bytes) => `${(bytes / GB).toFixed(1)} GB`

export function measure(folder = os.tmpdir()) {
  const { bavail, blocks, bsize } = statfsSync(folder)

  return {
    // macOS counts memory it can give back as used, so its number says nothing here.
    ...(os.platform() === 'linux' && { memory: { free: os.freemem(), total: os.totalmem() } }),
    disk: { free: bavail * bsize, total: blocks * bsize },
  }
}

/** What is missing for a heavy step, in words, or null when there is room. CI machines are never held. */
export function noRoom(has = measure(), env = process.env) {
  if (env.GITHUB_ACTIONS) return null

  const missing = Object.entries(has).flatMap(([what, { free, total }]) => {
    const needed = Math.min(KEEP[what].most, total * KEEP[what].part)

    return free < needed ? [`${gb(free)} of ${what} free, needs ${gb(needed)}`] : []
  })

  return missing.length > 0 ? missing.join('; ') : null
}
