// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'

import { expectedRoot, folderIdentity } from '../../project-workspaces/paths.ts'
import { verifyStorageParents } from '../../project-workspaces/worktree-cleanup.ts'

import type { StoredWorktree } from '../../project-workspaces/registry.ts'

export type UsageLimits = { maxEntries: number; maxMs: number; ttlMs: number; parallel: number }

export const defaultLimits: UsageLimits = {
  maxEntries: 400_000,
  maxMs: 60_000,
  ttlMs: 30_000,
  parallel: 2,
}

const cacheSize = 200

class Limiter {
  private running = 0
  private readonly waiting: (() => void)[] = []
  private readonly size: number

  constructor(size: number) {
    this.size = size
  }

  async run<T>(job: () => Promise<T>) {
    if (this.running >= this.size) await new Promise<void>((resolve) => this.waiting.push(resolve))
    this.running += 1
    try {
      return await job()
    } finally {
      this.running -= 1
      this.waiting.shift()?.()
    }
  }
}

/** Sums file sizes below `root` without following links; null when it cannot be trusted. */
export async function measureFolder(
  root: string,
  stopped: () => boolean,
  limits: Pick<UsageLimits, 'maxEntries' | 'maxMs'>,
) {
  const deadline = Date.now() + limits.maxMs
  const device = (await lstat(root, { bigint: true })).dev
  const pending = [root]
  let entries = 0
  let bytes = 0n

  for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
    for (const name of await readdir(directory)) {
      entries += 1
      if (entries > limits.maxEntries || Date.now() > deadline || stopped()) return null
      const location = path.join(directory, name)
      const stat = await lstat(location, { bigint: true })

      if (stat.dev !== device) return null
      if (stat.isDirectory()) pending.push(location)
      else bytes += stat.size
    }
  }
  const total = Number(bytes)

  return Number.isSafeInteger(total) ? total : null
}

export class UsageMeter {
  private readonly limits: UsageLimits
  private readonly queue: Limiter
  private readonly cache = new Map<string, { identity: string; bytes: number; expires: number }>()

  constructor(limits: UsageLimits = defaultLimits) {
    this.limits = limits
    this.queue = new Limiter(limits.parallel)
  }

  async folder(directory: string, record: StoredWorktree, stopped: () => boolean) {
    try {
      if (record.state !== 'ready' || stopped()) return null
      const root = expectedRoot(directory, record)

      if (root !== record.worktreeRoot) return null
      await verifyStorageParents(directory, record)
      const before = await folderIdentity(root)

      if (before.path !== root || (record.identity && before.identity !== record.identity))
        return null
      const cached = this.cache.get(record.id)

      if (cached?.identity === before.identity && cached.expires > Date.now()) return cached.bytes
      const bytes = await this.queue.run(() => measureFolder(root, stopped, this.limits))

      if (bytes === null) return null
      await verifyStorageParents(directory, record)
      const after = await folderIdentity(root)

      if (after.path !== root || after.identity !== before.identity) return null
      this.remember(record.id, before.identity, bytes)

      return bytes
    } catch {
      return null
    }
  }

  async members(directory: string, members: StoredWorktree[], stopped: () => boolean) {
    const open = members.filter((member) => member.state !== 'closed')

    if (open.length === 0) return null
    const sizes = await Promise.all(open.map((member) => this.folder(directory, member, stopped)))

    return sizes.every((size) => size !== null) ? sizes.reduce((sum, size) => sum + size, 0) : null
  }

  private remember(id: string, identity: string, bytes: number) {
    if (this.cache.size >= cacheSize) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(id, { identity, bytes, expires: Date.now() + this.limits.ttlMs })
  }
}
