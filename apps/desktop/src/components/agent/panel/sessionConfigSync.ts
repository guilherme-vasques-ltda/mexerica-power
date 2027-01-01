// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../../i18n/index.ts'
import { bounded, refusedByReply, writeFailure } from '../../../mexerica/chat/configRequest.ts'

import { applyPreset } from '../../../mexerica/chat/presetChoices.ts'
import { withEffortPicks, stillOffered, INITIAL } from '../../../mexerica/chat/configPicks.ts'

import type {
  SessionConfigSelection,
  SessionConfigState,
  SessionConfigPick,
} from '../../../api/session-config-types'

import type { ConfigSnapshot, Transport } from '../../../mexerica/chat/configPicks.ts'

/** One request at a time, independent of menu/focus changes. Never invent model values. */
export class SessionConfigSync {
  private snapshot: ConfigSnapshot = INITIAL
  private listeners = new Set<() => void>()
  private streaming = false
  private active = false
  private version = 0
  private pending = false
  private failures = 0
  private poll?: ReturnType<typeof setTimeout>
  private slowTimer?: ReturnType<typeof setTimeout>

  private transport: Transport
  private heldKey?: string
  private storage: () => Storage

  /** `heldKey` keeps a pick held during a reply across a restart (#5623). */
  constructor(transport: Transport, heldKey?: string, storage: () => Storage = () => localStorage) {
    this.transport = transport
    this.heldKey = heldKey
    this.storage = storage
    if (heldKey)
      try {
        const queued = JSON.parse(storage().getItem(heldKey) ?? 'null') as
          SessionConfigSelection[] | null

        if (Array.isArray(queued) && queued.length) this.snapshot = { ...INITIAL, queued }
      } catch {
        /* Storage is optional. */
      }
  }

  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)

    return () => this.listeners.delete(listener)
  }

  private publish(patch: Partial<ConfigSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
    if (this.heldKey && 'queued' in patch)
      try {
        if (patch.queued) this.storage().setItem(this.heldKey, JSON.stringify(patch.queued))
        else this.storage().removeItem(this.heldKey)
      } catch {
        /* Storage is optional. */
      }
    for (const listener of this.listeners) listener()
  }

  start() {
    this.active = true
    void this.refresh()

    return () => {
      this.active = false
      ++this.version
      this.pending = false
      clearTimeout(this.poll)
      clearTimeout(this.slowTimer)
    }
  }

  private schedule() {
    clearTimeout(this.poll)
    // Picks, completed replies and focus changes refresh settled sessions.
    const { data, error } = this.snapshot
    const settled =
      !error && (data?.status === 'ready' || data?.status === 'dormant') && data.options.length

    if (this.active && !settled)
      this.poll = setTimeout(
        () => void this.refresh(),
        Math.min(10_000 * 2 ** this.failures, 60_000),
      )
  }

  async refresh() {
    if (!this.active || this.pending || this.snapshot.saving) return
    clearTimeout(this.poll)
    this.pending = true
    const version = ++this.version

    // Only a first read can be slow. A write supersedes a background read.
    this.publish({ loading: !this.snapshot.data && !this.snapshot.error, slow: false })
    if (!this.snapshot.data)
      this.slowTimer = setTimeout(() => {
        if (this.active && version === this.version) this.publish({ slow: true })
      }, 2_000)
    try {
      // The backend already falls back to the session's last confirmed options;
      // an empty list means this session has none, e.g. after moving agents.
      const data = await bounded(this.transport.read(), 15_000)

      if (!this.active || version !== this.version) return
      this.failures = 0
      this.publish({ data, loading: false, slow: false, error: undefined })
    } catch {
      if (!this.active || version !== this.version) return
      ++this.failures
      this.publish({
        loading: false,
        slow: false,
        error: t('Could not connect to the runtime. Reconnecting automatically.'),
      })
    } finally {
      if (this.active && version === this.version) {
        this.pending = false
        clearTimeout(this.slowTimer)
        this.schedule()
        this.applyQueued()
      }
    }
  }

  setStreaming(streaming: boolean) {
    this.streaming = streaming
    if (!streaming) void this.refresh()
  }

  /** Drop a refused change's reason, e.g. once the picker that showed it closes. */
  dismissWriteError() {
    if (this.snapshot.writeError !== undefined) this.publish({ writeError: undefined })
  }

  private applyQueued() {
    if (
      !this.snapshot.queued ||
      this.streaming ||
      this.snapshot.saving ||
      this.snapshot.error ||
      !['ready', 'dormant'].includes(this.snapshot.data?.status ?? '')
    )
      return
    // A pick made for another agent, e.g. before the Task moved, is only kept if this one offers it.
    const queued = stillOffered(this.snapshot.queued, this.snapshot.data)

    if (!queued.length) {
      this.publish({ queued: undefined })

      return
    }
    const modelId = this.snapshot.data?.options.find((option) => option.kind === 'model')?.id
    const next = queued.find((selection) => selection.configId === modelId) ?? queued[0]
    const remaining = queued.filter((selection) => selection !== next)

    this.publish({ queued: remaining.length ? remaining : undefined })
    void this.select(next)
  }

  /** Keeps a pick for when the reply under way ends. */
  private hold(selection: SessionConfigSelection, nextEffort?: SessionConfigSelection) {
    this.publish({
      queued: [
        ...(this.snapshot.queued ?? []).filter(
          (pending) =>
            pending.configId !== selection.configId && pending.configId !== nextEffort?.configId,
        ),
        selection,
        ...(nextEffort ? [nextEffort] : []),
      ],
      writeError: undefined,
    })
  }

  async selectPreset(pick: SessionConfigPick) {
    const { data, queued, saving, error } = this.snapshot
    if (!this.active || !data || this.streaming || queued || saving || error) return false
    const version = ++this.version
    const current = () => this.active && this.version === version
    this.pending = false
    clearTimeout(this.poll)
    clearTimeout(this.slowTimer)
    this.publish({ saving: true, writeError: undefined })
    try {
      return await applyPreset(
        data,
        pick,
        () => current() && !this.streaming,
        async (selection) => {
          const saved = await bounded(this.transport.write(selection), 40_000)
          if (current()) this.publish({ data: saved })
          return saved
        },
      )
    } finally {
      if (current()) {
        this.publish({ saving: false })
        void this.refresh()
      }
    }
  }

  async select(
    selection: SessionConfigSelection,
    nextEffort?: SessionConfigSelection,
  ): Promise<void> {
    if (this.active && (this.streaming || this.snapshot.data?.status === 'busy')) {
      this.hold(selection, nextEffort)

      return
    }
    if (
      !this.active ||
      this.snapshot.saving ||
      (this.snapshot.data?.status !== 'ready' && this.snapshot.data?.status !== 'dormant')
    )
      return
    const version = ++this.version
    const confirmed = this.snapshot.data

    clearTimeout(this.poll)
    clearTimeout(this.slowTimer)
    this.pending = false
    let held = false

    // A fresh pick retires the last refusal's reason alongside the connection note.
    // An effort level shows while it is saved; a failed write puts back what was confirmed.
    this.publish({
      data: withEffortPicks(confirmed, { [selection.configId]: selection.value }),
      saving: true,
      slow: false,
      error: undefined,
      writeError: undefined,
    })
    try {
      const data = await bounded(this.transport.write(selection), 40_000)

      if (this.active && version === this.version) {
        // The refresh can still list the previous model's effort levels.
        const model = data.options.find(
          (item) => item.kind === 'model' && item.id === selection.configId,
        )
        const effort = data.options.find((item) => item.kind === 'effort')
        const offered = (pick: SessionConfigSelection) =>
          effort?.id === pick.configId && effort.options.some((row) => row.value === pick.value)
        const previousEffort = confirmed.options.find((item) => item.kind === 'effort')
        const changingModel = confirmed.options.some(
          (item) => item.kind === 'model' && item.id === selection.configId,
        )
        const queued = this.snapshot.queued?.filter(
          (pick) => pick.configId !== previousEffort?.id || offered(pick),
        )

        this.publish({
          data,
          loading: false,
          ...(changingModel && queued && { queued: queued.length ? queued : undefined }),
        })
        if (nextEffort && model?.currentValue === selection.value && offered(nextEffort)) {
          this.publish({ saving: false })
          await this.select(nextEffort)
        }
      }
    } catch (error) {
      if (this.active && version === this.version) {
        held = refusedByReply(error)
        if (held) {
          // A reply began before this Desktop heard of it, so the pick waits as it would have.
          this.publish({ data: { ...confirmed, status: 'busy' } })
          this.hold(selection, nextEffort)
        } else this.publish({ data: confirmed, queued: undefined, writeError: writeFailure(error) })
      }
    } finally {
      if (this.active && version === this.version) {
        this.publish({ saving: false })
        // A held pick goes out when the reply ends, or on the next poll if its end was missed.
        if (held) this.schedule()
        // Read back what the runtime holds, e.g. after a failed or lost acknowledgement.
        else void this.refresh()
      }
    }
  }
}

export type { ConfigSnapshot }
