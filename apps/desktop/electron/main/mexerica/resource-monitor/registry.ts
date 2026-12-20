import { randomUUID } from 'node:crypto'

import { RESOURCE_MONITOR_BATCH } from '../../../../shared/mexerica/resource-monitor.ts'

import type {
  ResourceAction,
  ResourceActionResult,
  ResourceRow,
  ResourceUsage,
} from '../../../../shared/mexerica/resource-monitor.ts'

type Scope = { account: AbortSignal; team: string }
type Worker = Record<ResourceAction, () => boolean | Promise<boolean>> & {
  sample: () => Promise<ResourceUsage>
}
type Entry = { scope: Scope; chat: string; worker: Worker; acting?: boolean }

const unavailable: ResourceUsage = { cpu: null, memory: null }
const isIn = ({ scope }: Entry, { account, team }: Scope) =>
  !account.aborted && scope.account === account && scope.team === team

export class ResourceMonitor {
  private readonly entries = new Map<string, Entry>()

  register(scope: Scope, chat: string, worker: Worker) {
    const id = randomUUID()

    if (!scope.account.aborted) this.entries.set(id, { scope, chat, worker })

    return () => this.entries.delete(id)
  }

  async list(scope: Scope): Promise<ResourceRow[]> {
    const rows = [...this.entries].filter(([, entry]) => isIn(entry, scope))
    const measured = await Promise.all(
      rows.map(async ([id, entry]) => {
        const usage = await entry.worker.sample().catch(() => unavailable)

        return { id, chat: entry.chat, ...usage }
      }),
    )

    return measured.filter(({ id }) => {
      const entry = this.entries.get(id)

      return entry && isIn(entry, scope)
    })
  }

  async act(
    scope: Scope,
    action: ResourceAction,
    ids: readonly string[],
    confirm: () => Promise<boolean>,
  ): Promise<ResourceActionResult> {
    if (!ids.length || ids.length > RESOURCE_MONITOR_BATCH || new Set(ids).size !== ids.length)
      return 'unavailable'
    const batch = ids.map((id) => {
      const entry = this.entries.get(id)

      return entry && !entry.acting && isIn(entry, scope) ? { id, entry } : null
    })

    if (batch.some((item) => item === null)) return { done: 0, failed: ids.length }
    const targets = batch.filter((item) => item !== null)

    for (const { entry } of targets) entry.acting = true
    try {
      if (action === 'end' && !(await confirm())) return 'cancelled'
      const results = await Promise.all(
        targets.map(async ({ id, entry }) => {
          if (!isIn(entry, scope) || this.entries.get(id) !== entry) return false
          try {
            return await entry.worker[action]()
          } catch {
            return false
          }
        }),
      )
      const done = results.filter(Boolean).length

      return { done, failed: ids.length - done }
    } finally {
      for (const { entry } of targets) entry.acting = false
    }
  }
}

export const resourceMonitor = new ResourceMonitor()
