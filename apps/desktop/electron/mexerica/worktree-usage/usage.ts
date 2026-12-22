// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { constants } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import path from 'node:path'

import {
  expectedRoot,
  folderIdentity,
  requireUuid,
  setRootPath,
} from '../../project-workspaces/paths.ts'

import type { StoredWorktree } from '../../project-workspaces/registry.ts'

export type UsageLimits = { maxEntries: number; maxMs: number; ttlMs: number; parallel: number }

export const defaultLimits: UsageLimits = {
  maxEntries: 400_000,
  maxMs: 60_000,
  ttlMs: 30_000,
  parallel: 2,
}

const cacheSize = 200

/** The folders above a copy must be real directories, not links, or the copy is not measured. */
async function verifyStorageParents(directory: string, record: StoredWorktree) {
  const parents = record.setId
    ? [directory, path.join(directory, 'sets'), setRootPath(directory, requireUuid(record.setId))]
    : [
        directory,
        path.join(directory, 'worktrees'),
        path.join(directory, 'worktrees', record.repositoryId),
      ]

  for (const parent of parents) {
    const physical = await lstat(parent)

    if (!physical.isDirectory() || (await realpath(parent)) !== parent)
      throw new Error('Worktree storage identity changed')
  }
}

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

type Mark = { dev: bigint; ino: bigint }
export type MeasureHooks = {
  beforeOpen?: (directory: string) => void | Promise<void>
  platform?: NodeJS.Platform
}

const same = (a: Mark, b: Mark) => a.dev === b.dev && a.ino === b.ino

/**
 * Opens a directory without following a link, checks the opened handle is the expected one and
 * lists it through that same handle. Only Linux gives that guarantee, so only Linux measures.
 */
async function bindDirectory(directory: string, mark: Mark, device: bigint) {
  const file = await open(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  )

  try {
    const opened = await file.stat({ bigint: true })

    if (!opened.isDirectory() || !same(opened, mark) || opened.dev !== device) {
      await file.close()

      return null
    }
    const access = `/proc/self/fd/${String(file.fd)}`
    const handle = await opendir(access)

    return {
      access,
      entries: handle,
      close: async () => {
        await handle.close().catch(() => {})
        await file.close().catch(() => {})
      },
    }
  } catch (error) {
    await file.close().catch(() => {})
    throw error
  }
}

/** Sums file sizes below `root` without following links; null when it cannot be trusted. */
export async function measureFolder(
  root: string,
  stopped: () => boolean,
  limits: Pick<UsageLimits, 'maxEntries' | 'maxMs'>,
  hooks: MeasureHooks = {},
) {
  if ((hooks.platform ?? process.platform) !== 'linux') return null
  const deadline = Date.now() + limits.maxMs
  const start = await lstat(root, { bigint: true })

  if (!start.isDirectory()) return null
  const pending: { directory: string; mark: Mark }[] = [{ directory: root, mark: start }]
  let entries = 0
  let bytes = 0n

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { directory, mark } = next
    const before = await lstat(directory, { bigint: true })

    if (!before.isDirectory() || !same(before, mark) || before.dev !== start.dev) return null
    await hooks.beforeOpen?.(directory)
    const bound = await bindDirectory(directory, mark, start.dev)

    if (!bound) return null
    try {
      for await (const entry of bound.entries) {
        entries += 1
        if (entries > limits.maxEntries || Date.now() > deadline || stopped()) return null
        const stat = await lstat(path.join(bound.access, entry.name), { bigint: true })

        if (stat.dev !== start.dev) return null
        if (stat.isDirectory())
          pending.push({ directory: path.join(directory, entry.name), mark: stat })
        else bytes += stat.size
      }
    } finally {
      await bound.close()
    }
    const after = await lstat(directory, { bigint: true })

    if (!after.isDirectory() || !same(after, mark)) return null
  }
  const total = Number(bytes)

  return Number.isSafeInteger(total) ? total : null
}

export class UsageMeter {
  private readonly limits: UsageLimits
  private readonly queue: Limiter
  private readonly hooks: MeasureHooks
  private readonly cache = new Map<string, { identity: string; bytes: number; expires: number }>()

  constructor(limits: UsageLimits = defaultLimits, hooks: MeasureHooks = {}) {
    this.limits = limits
    this.hooks = hooks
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
      const bytes = await this.queue.run(() =>
        measureFolder(root, stopped, this.limits, this.hooks),
      )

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

  private remember(id: string, identity: string, bytes: number) {
    if (this.cache.size >= cacheSize) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(id, { identity, bytes, expires: Date.now() + this.limits.ttlMs })
  }
}
