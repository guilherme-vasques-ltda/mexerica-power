import type { InstanceKey } from './store'

export type ResourceKind = 'handler' | 'timer' | 'listener'
export type Dispose = () => void | Promise<void>
export type Handler = (input: unknown) => unknown

type Entry = { kind: ResourceKind; name?: string; handler?: Handler; dispose: Dispose }

export class StaleGeneration extends Error {
  constructor() {
    super('plugin generation is no longer current')
    this.name = 'StaleGeneration'
  }
}

export const resourceKey = (k: InstanceKey) =>
  [k.teamId, k.pluginId, k.instanceId, k.subjectKind, k.subjectId].join('\u0000')

async function disposeAll(entries: Entry[]): Promise<Entry[]> {
  const failed: Entry[] = []

  for (const entry of entries) {
    try {
      await entry.dispose()
    } catch {
      failed.push(entry)
    }
  }

  return failed
}

/** Resources allocated while preparing an activation. Nothing here can be reached until `publish`. */
export class ResourceDraft {
  readonly entries: Entry[] = []
  published = false

  constructor(
    readonly key: string,
    readonly generation: number,
  ) {}

  handler(name: string, fn: Handler) {
    this.entries.push({ kind: 'handler', name, handler: fn, dispose: () => {} })
  }

  timer(everyMs: number, fn: () => void) {
    const id = setInterval(fn, everyMs)

    id.unref?.()
    this.entries.push({ kind: 'timer', dispose: () => clearInterval(id) })
  }

  listener(subscribe: () => () => void) {
    this.entries.push({ kind: 'listener', dispose: subscribe() })
  }

  /** Undoes everything allocated so far. Returns how many disposers failed. */
  async discard(): Promise<number> {
    if (this.published) return 0
    const failed = await disposeAll(this.entries.splice(0))

    return failed.length
  }
}

/**
 * Disposable resources per instance, tagged with the generation that made them. A generation at or
 * below the instance's floor is dead: it cannot publish, and its handlers are not found.
 */
export class ResourceTable {
  private live = new Map<string, { generation: number; entries: Entry[] }>()
  private floor = new Map<string, number>()

  isStale(key: string, generation: number) {
    return generation <= (this.floor.get(key) ?? -1)
  }

  prepare(key: string, generation: number): ResourceDraft {
    if (this.isStale(key, generation)) throw new StaleGeneration()

    return new ResourceDraft(key, generation)
  }

  /** Makes a prepared set visible. Only one set per instance exists; a second is refused. */
  publish(draft: ResourceDraft): 'published' | 'stale' | 'exists' {
    if (draft.published || this.isStale(draft.key, draft.generation)) return 'stale'
    if (this.live.has(draft.key)) return 'exists'
    draft.published = true
    this.live.set(draft.key, { generation: draft.generation, entries: draft.entries })

    return 'published'
  }

  handler(key: string, name: string): { generation: number; fn: Handler } | undefined {
    const set = this.live.get(key)

    if (!set || this.isStale(key, set.generation)) return undefined
    const found = set.entries.find((e) => e.kind === 'handler' && e.name === name)

    return found?.handler ? { generation: set.generation, fn: found.handler } : undefined
  }

  count(key: string) {
    return this.live.get(key)?.entries.length ?? 0
  }

  /** Kills every generation up to `generation` and disposes what they held. Returns what is left. */
  async release(key: string, generation: number): Promise<number> {
    this.floor.set(key, Math.max(generation, this.floor.get(key) ?? -1))
    const set = this.live.get(key)

    if (!set || set.generation > generation) return 0
    const failed = await disposeAll(set.entries)

    if (failed.length) this.live.set(key, { generation: set.generation, entries: failed })
    else this.live.delete(key)

    return failed.length
  }
}
