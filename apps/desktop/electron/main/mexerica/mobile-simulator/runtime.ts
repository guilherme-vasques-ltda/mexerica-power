// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { shutdownIosCommand } from './commands.ts'
import { MobileSimulatorFailure } from './errors.ts'
import { ProcessRegistry } from './processes.ts'

import type { CommandSpec, ExecOptions, Runner } from './commands.ts'
import type { ProcessOwner, ProcessRegistry as Registry } from './processes.ts'

export const MAX_BOOTS = 2
export const MAX_CHILDREN = 4

export type MobileSimulatorContext = { teamId?: string; account?: string }
export type Owner = ProcessOwner
export type IosRecord = { owner: Owner; xcrun: string }
type PendingBoot = { owner: Owner; cancelled: boolean }

export function ownerOf(ownerId: string, context?: MobileSimulatorContext): Owner {
  return { ownerId, teamId: context?.teamId, account: context?.account }
}

export function sameOwner(entry: ProcessOwner, owner: Owner): boolean {
  return (
    entry.ownerId === owner.ownerId &&
    entry.teamId === owner.teamId &&
    entry.account === owner.account
  )
}

export type SimulatorRuntimeOptions = {
  run: Runner
  registry?: Registry
  execOptions?: ExecOptions
}

export function createSimulatorRuntime({
  run,
  registry = new ProcessRegistry(),
  execOptions,
}: SimulatorRuntimeOptions) {
  const bootedIos = new Map<string, IosRecord>()
  const pendingBoots = new Set<PendingBoot>()
  const screenshots = new Map<string, Promise<Uint8Array<ArrayBuffer>>>()
  let activeBoots = 0
  let activeCommands = 0

  const childrenActive = () => activeCommands + registry.activePids().length

  const exec: Runner = async (spec: CommandSpec, extra?: ExecOptions) => {
    if (childrenActive() >= MAX_CHILDREN) throw new MobileSimulatorFailure('failed')
    activeCommands += 1
    try {
      return await run(spec, { ...execOptions, ...extra })
    } finally {
      activeCommands -= 1
    }
  }

  const cancelPending = (matches: (pending: PendingBoot) => boolean) => {
    for (const pending of pendingBoots) if (matches(pending)) pending.cancelled = true
  }

  const shutdownRecord = async (udid: string, record: IosRecord): Promise<void> => {
    await exec(shutdownIosCommand(record.xcrun, udid))
    bootedIos.delete(udid)
  }

  const releaseIos = async (matches: (record: IosRecord) => boolean): Promise<boolean> => {
    let released = false

    for (const [udid, record] of [...bootedIos]) {
      if (!matches(record)) continue
      try {
        await shutdownRecord(udid, record)
        released = true
      } catch {
        // Kept so a later stop retries the shutdown.
      }
    }

    return released
  }

  return {
    registry,
    exec,
    childrenActive,
    bootedIos,
    hasIos: (udid: string) => bootedIos.has(udid),
    iosRecord: (udid: string) => bootedIos.get(udid),
    cancelPending,
    shutdownRecord,
    canSpawn: () => childrenActive() < MAX_CHILDREN,
    withBootSlot: async <T>(
      owner: Owner,
      operation: (pending: { cancelled: boolean }) => Promise<T>,
    ): Promise<T> => {
      if (activeBoots >= MAX_BOOTS) throw new MobileSimulatorFailure('failed')
      const pending: PendingBoot = { owner, cancelled: false }

      activeBoots += 1
      pendingBoots.add(pending)
      try {
        return await operation(pending)
      } finally {
        activeBoots -= 1
        pendingBoots.delete(pending)
      }
    },
    screenshot: (
      targetId: string,
      capture: () => Promise<Uint8Array<ArrayBuffer>>,
    ): Promise<Uint8Array<ArrayBuffer>> => {
      const existing = screenshots.get(targetId)

      if (existing) return existing
      const slot: { promise?: Promise<Uint8Array<ArrayBuffer>> } = {}
      const promise = capture().finally(() => {
        if (screenshots.get(targetId) === slot.promise) screenshots.delete(targetId)
      })

      slot.promise = promise
      screenshots.set(targetId, promise)

      return promise
    },
    releaseOwner: async (owner: Owner): Promise<boolean> => {
      cancelPending((pending) => sameOwner(pending.owner, owner))
      const stopped = await registry.release(owner.ownerId, {
        teamId: owner.teamId,
        account: owner.account,
      })
      const releasedIos = await releaseIos((record) => sameOwner(record.owner, owner))

      return stopped > 0 || releasedIos
    },
    releaseAccount: async (account: string): Promise<boolean> => {
      cancelPending((pending) => pending.owner.account === account)
      const stopped = await registry.releaseAccount(account)
      const releasedIos = await releaseIos((record) => record.owner.account === account)

      return stopped > 0 || releasedIos
    },
    stopAll: async (): Promise<void> => {
      cancelPending(() => true)
      await registry.stopAll()
      await releaseIos(() => true)
    },
  }
}

export type SimulatorRuntime = ReturnType<typeof createSimulatorRuntime>
