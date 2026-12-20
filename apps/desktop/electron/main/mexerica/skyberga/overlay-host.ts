// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 500] -- Keep visual epochs, acknowledgements, ink acks, and helper lifetime in one owner. */
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'
import { isDeepStrictEqual } from 'node:util'
import {
  isActionIntent,
  isOverlayTarget,
  isSessionSnapshot,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  ActionIntent,
  OverlayTarget,
  SessionSnapshot,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import { redactAxLabel } from './decision-client.ts'
import { isFreshGeometry } from './geometry.ts'
import type { PointOverlayGeometry } from './point-capture.ts'
import type { InkOverlayOp } from './ink-controller.ts'
import type { InkWindow } from './bot-ink.ts'
import { readInkAck } from './bot-ink.ts'

type Bounds = OverlayTarget['bounds']
type Options = {
  executable: string
  deferLaunch?: boolean
  exclusions: (windowIds: readonly number[]) => void
  launch?: (absolutePath: string) => ChildProcessWithoutNullStreams
  monotonicNow?: () => number
}
type VisualRequest = {
  id: number
  op: 'show' | 'preclick'
  sessionId: string
  generation: number
  requestId: string
  action: ActionIntent['action']
}
export type VisualConfirmation = () => boolean
type Pending = {
  command: VisualRequest
  target: OverlayTarget
  signal: AbortSignal
  expiresAt: number
  sent: boolean
  finish: (confirmation: VisualConfirmation | null) => void
}
const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000

export function createOverlayHost(options: Options) {
  if (!isAbsolute(options.executable)) throw new TypeError('Expected absolute overlay helper path')
  const now = options.monotonicNow ?? (() => performance.now())
  const launch = options.launch ?? ((path) => spawn(path, [], { stdio: 'pipe' }))
  let child: ChildProcessWithoutNullStreams | null = null
  let ready = false
  // Sampling at receipt gives a conservative mapping to the helper's uptime.
  let uptimeOffsetMs: number | undefined
  let serial = 0
  let epoch = 0
  let latest: SessionSnapshot | null = null
  let latestExpiresAt: number | undefined
  let latestPoints: PointOverlayGeometry | undefined
  let pending: Pending | undefined
  let pendingInk:
    | {
        id: number
        finish: (res: { ok: boolean; drawnIds: string[]; erased: number; cleared: number }) => void
      }
    | undefined
  let pendingClearInk: ((res: { cleared: number }) => void) | undefined
  const inkLoss = new Set<(id?: string) => void>()
  let protectedBounds: Bounds | undefined
  let doneUntil = 0

  function invalidate() {
    epoch++
    pending?.finish(null)
    pendingInk?.finish({ ok: false, drawnIds: [], erased: 0, cleared: 0 })
    pendingClearInk?.({ cleared: 0 })
    for (const listener of inkLoss) listener()
  }
  function fail(current: ChildProcessWithoutNullStreams) {
    if (child !== current) return
    child = null
    ready = false
    uptimeOffsetMs = undefined
    invalidate()
    options.exclusions([])
    if (current.exitCode === null && current.signalCode === null) current.kill('SIGKILL')
  }
  function available(current = child): boolean {
    return (
      !!current &&
      current === child &&
      ready &&
      current.exitCode === null &&
      current.signalCode === null &&
      current.stdin.writable
    )
  }
  function send(payload: object) {
    const current = child

    if (!current || !available(current)) return false
    try {
      current.stdin.write(JSON.stringify(payload) + '\n')

      return true
    } catch {
      fail(current)

      return false
    }
  }
  const draw = (target: OverlayTarget, activity: string, expiresAt: number, extras = {}) => {
    const time = now()

    return (
      uptimeOffsetMs !== undefined &&
      isFreshGeometry(expiresAt, time) &&
      send({
        ...extras,
        op: activity,
        displayId: target.displayId,
        rect: target.bounds,
        label: redactAxLabel(target.semantic.redactedLabel),
        deadlineMs: expiresAt + uptimeOffsetMs,
      })
    )
  }

  function flush() {
    const item = pending

    if (!item || item.sent || !available()) return
    item.sent = true
    if (!draw(item.target, item.command.op, item.expiresAt, item.command)) item.finish(null)
  }
  function drawPoints() {
    const offset = uptimeOffsetMs

    if (offset === undefined) return
    const time = now()
    const points = latestPoints
    const pins = latest?.pins ?? []
    const annotations =
      points?.pins.flatMap(({ pinId, expiresAt }) => {
        const pin = pins.find((candidate) => candidate.pinId === pinId)

        return pin && isFreshGeometry(expiresAt, time)
          ? [
              {
                index: pin.index as number | undefined,
                rect: pin.bounds,
                deadlineMs: expiresAt + offset,
              },
            ]
          : []
      }) ?? []

    if (
      latest?.state === 'pointing' &&
      latest.dragRegion &&
      points?.dragExpiresAt !== undefined &&
      isFreshGeometry(points.dragExpiresAt, time)
    ) {
      annotations.push({
        index: undefined,
        rect: latest.dragRegion,
        deadlineMs: points.dragExpiresAt + offset,
      })
    }
    send({ op: 'annotations', annotations })
  }
  function start() {
    if (child) return
    const process = launch(options.executable)

    child = process
    process.stderr.resume()
    process.once('error', () => fail(process))
    process.once('exit', () => fail(process))
    process.stdin.once('error', () => fail(process))
    const lines = createInterface({ input: process.stdout })

    lines.once('close', () => fail(process))
    lines.on('line', (line) => {
      if (process !== child || line.length > 4096) return
      try {
        const reply = JSON.parse(line)

        if (
          typeof reply.uptimeMs === 'number' &&
          Number.isFinite(reply.uptimeMs) &&
          reply.uptimeMs >= 0 &&
          Array.isArray(reply.windows) &&
          reply.windows.length <= 32 &&
          reply.windows.every((id: unknown) => Number.isSafeInteger(id) && Number(id) > 0) &&
          new Set(reply.windows).size === reply.windows.length
        ) {
          const offset = reply.uptimeMs - now()

          uptimeOffsetMs = Math.min(uptimeOffsetMs ?? offset, offset)
          if (ready) invalidate()
          options.exclusions(reply.windows)
          ready = reply.windows.length > 0
          if (latestPoints) drawPoints()
          flush()

          return
        }
        if (typeof reply.inkRevoked === 'string') {
          for (const listener of inkLoss) listener(reply.inkRevoked)

          return
        }
        if (pendingInk && reply.inkAck === pendingInk.id && typeof reply.ok === 'boolean') {
          const done = pendingInk.finish

          pendingInk = undefined
          done(readInkAck(reply))

          return
        }
        if (pendingClearInk && typeof reply.inkCleared === 'number') {
          const done = pendingClearInk

          pendingClearInk = undefined
          done({ cleared: Math.max(0, reply.inkCleared) })

          return
        }
        const item = pending

        if (!item?.sent) return
        const { id, sessionId, generation, requestId, action } = item.command

        if (
          reply.ack !== id ||
          reply.sessionId !== sessionId ||
          reply.generation !== generation ||
          reply.requestId !== requestId ||
          reply.action !== action ||
          typeof reply.completed !== 'boolean'
        )
          return
        const confirmedEpoch = epoch
        const current = () =>
          !item.signal.aborted &&
          available(process) &&
          epoch === confirmedEpoch &&
          isFreshGeometry(item.expiresAt, now())

        item.finish(reply.completed && current() ? current : null)
      } catch {
        fail(process)
      }
    })
  }
  function confirm(
    intent: ActionIntent,
    signal: AbortSignal,
    op: VisualRequest['op'],
    expiresAt: number,
  ): Promise<VisualConfirmation | null> {
    if (
      !child ||
      !isActionIntent(intent) ||
      signal.aborted ||
      latest?.sessionId !== intent.grant.sessionId ||
      latest.generation !== intent.grant.generation ||
      !isDeepStrictEqual(latest.overlay, intent.target) ||
      latestExpiresAt !== expiresAt ||
      !isFreshGeometry(expiresAt, now())
    )
      return Promise.resolve(null)
    if (
      op === 'show'
        ? intent.action !== 'show' || latest.activity !== 'highlighting'
        : latest.state !== 'acting' ||
          latest.activity !== 'preparing' ||
          latest.action !== intent.action
    )
      return Promise.resolve(null)
    invalidate()

    return new Promise((resolve) => {
      const command = {
        op,
        id: ++serial,
        sessionId: intent.grant.sessionId,
        generation: intent.grant.generation,
        requestId: intent.requestId,
        action: intent.action,
      }
      const cancel = () => {
        invalidate()
        send({ op: 'hide' })
      }
      const timer = setTimeout(cancel, Math.max(0, Math.ceil(expiresAt - now())))

      pending = {
        command,
        target: intent.target,
        signal,
        expiresAt,
        sent: false,
        finish: (receipt) => {
          clearTimeout(timer)
          signal.removeEventListener('abort', cancel)
          pending = undefined
          resolve(receipt)
        },
      }
      signal.addEventListener('abort', cancel, { once: true })
      flush()
    })
  }
  if (!options.deferLaunch) start()

  function inkExchange(payload: object) {
    const empty = { ok: false, drawnIds: [] as string[], erased: 0, cleared: 0 }

    if (!available()) return Promise.resolve(empty)
    pendingInk?.finish(empty)
    const inkId = ++serial

    return new Promise<typeof empty>((resolve) => {
      const finish = (res: typeof empty) => {
        clearTimeout(timer)
        if (pendingInk?.id === inkId) pendingInk = undefined
        resolve(res)
      }
      const timer = setTimeout(() => finish(empty), 1500)

      pendingInk = { id: inkId, finish }
      if (!send({ ...payload, inkId })) finish(empty)
    })
  }

  return {
    render(snapshot: unknown, expiresAt?: number, pointGeometry?: PointOverlayGeometry) {
      if (!isSessionSnapshot(snapshot)) return
      const sameGeneration =
        latest?.sessionId === snapshot.sessionId && latest.generation === snapshot.generation

      if (
        latest?.sessionId === snapshot.sessionId &&
        (snapshot.generation < latest.generation ||
          (sameGeneration && snapshot.revision <= latest.revision))
      )
        return
      const geometryFresh = expiresAt !== undefined && isFreshGeometry(expiresAt, now())
      const sameTarget =
        sameGeneration &&
        expiresAt === latestExpiresAt && // A new IPC revision is not an AX sample.
        !!snapshot.overlay &&
        isDeepStrictEqual(latest?.overlay, snapshot.overlay)
      const sameVisual =
        geometryFresh &&
        sameTarget &&
        latest?.state === snapshot.state &&
        latest.activity === snapshot.activity
      const dispatching =
        geometryFresh &&
        sameTarget &&
        latest?.state === 'acting' &&
        latest.activity === 'preparing' &&
        snapshot.state === 'acting' &&
        snapshot.activity === 'dispatching' &&
        latest.action === snapshot.action

      if (!sameVisual && !dispatching) invalidate()
      if (!sameGeneration) doneUntil = 0
      const pointsChanged =
        !isDeepStrictEqual(latestPoints, pointGeometry) ||
        !isDeepStrictEqual(latest?.pins, snapshot.pins) ||
        !isDeepStrictEqual(latest?.dragRegion, snapshot.dragRegion)

      latestPoints = pointGeometry
      latest = snapshot
      latestExpiresAt = expiresAt
      if (pointsChanged) drawPoints()
      if (snapshot.state !== 'pointing') protectedBounds = undefined
      if (sameVisual || dispatching) return
      if (snapshot.state === 'awaiting_approval' && geometryFresh)
        draw(snapshot.overlay, 'approval', expiresAt, { action: snapshot.approval.action })
      else if (snapshot.state === 'acting' && snapshot.activity === 'verifying' && geometryFresh) {
        doneUntil = now() + 300
        draw(snapshot.overlay, 'done', expiresAt)
      } else if (snapshot.state === 'idle' && now() < doneUntil) return
      else {
        send({ op: 'hide' })
        // A browser read can highlight without making the visual result part of its RPC.
        const target = snapshot.overlay

        if (snapshot.activity === 'highlighting' && target && geometryFresh) {
          queueMicrotask(() => {
            if (latest === snapshot && !pending) draw(target, 'show', expiresAt)
          })
        }
      }
    },
    show: (intent: ActionIntent, signal: AbortSignal, expiresAt: number) =>
      confirm(intent, signal, 'show', expiresAt),
    preclick: (intent: ActionIntent, signal: AbortSignal, expiresAt: number) =>
      confirm(intent, signal, 'preclick', expiresAt),
    pointer(point: { x: number; y: number }, captureAllowed: boolean) {
      if (latest?.state !== 'pointing' || !captureAllowed || !finite(point.x) || !finite(point.y))
        return false
      const shield = protectedBounds

      if (
        shield &&
        point.x >= shield.x &&
        point.x < shield.x + shield.width &&
        point.y >= shield.y &&
        point.y < shield.y + shield.height
      )
        return false
      protectedBounds = undefined

      return send({ op: 'pointer', x: point.x, y: point.y })
    },
    pointed(target: unknown, expiresAt: number) {
      return (
        latest?.state === 'pointing' &&
        !protectedBounds &&
        isOverlayTarget(target) &&
        draw(target, 'pointed', expiresAt)
      )
    },
    shield(displayId: string, rect: Bounds) {
      if (
        latest?.state !== 'pointing' ||
        !/^[a-zA-Z0-9._:-]{1,128}$/.test(displayId) ||
        ![rect.x, rect.y, rect.width, rect.height].every(finite) ||
        rect.width <= 0 ||
        rect.height <= 0
      )
        return false
      protectedBounds = { ...rect }

      return send({ op: 'shield', displayId, rect })
    },
    watchInk(frameId: string, window: InkWindow) {
      return inkExchange({ op: 'watchInk', inkFrameId: frameId, inkWindow: window }).then(
        ({ ok }) => ok,
      )
    },
    onInkLoss(listener: (id?: string) => void) {
      inkLoss.add(listener)

      return () => inkLoss.delete(listener)
    },
    ink(ops: readonly InkOverlayOp[], displayId?: string, window?: InkWindow, frameId?: string) {
      return inkExchange({
        op: 'ink',
        displayId,
        inkWindow: window,
        inkFrameId: frameId,
        inkOps: ops,
      })
    },
    clearInk(reason: 'user' | 'stop' | 'session' = 'user') {
      if (!available()) return Promise.resolve({ cleared: 0 })
      pendingClearInk?.({ cleared: 0 })

      return new Promise<{ cleared: number }>((resolve) => {
        const timer = setTimeout(() => {
          pendingClearInk = undefined
          resolve({ cleared: 0 })
        }, 500)

        pendingClearInk = (res) => {
          clearTimeout(timer)
          pendingClearInk = undefined
          resolve(res)
        }
        if (!send({ op: 'clearInk', reason })) pendingClearInk?.({ cleared: 0 })
      })
    },
    hide() {
      invalidate()
      latestPoints = undefined
      send({ op: 'clearInk', reason: 'stop' })
      send({ op: 'annotations', annotations: [] })
      send({ op: 'hide' })
    },
    restart: start,
    dispose() {
      if (child) fail(child)
      latest = null
      latestExpiresAt = undefined
      latestPoints = undefined
    },
  }
}
