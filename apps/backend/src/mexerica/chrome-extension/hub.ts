// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import type {
  ExtensionBackgroundMode,
  ExtensionCallResult,
  ExtensionDriverMode,
  ExtensionOp,
  ExtensionServerEvent,
  RegisterLinkInput,
} from './protocol'

export type ExtensionLinkRecord = {
  linkId: string
  userId: string
  teamId: string
  sessionId?: string
  tabId?: number
  driverMode: ExtensionDriverMode
  backgroundMode: ExtensionBackgroundMode
  pageUrl?: string
  pageTitle?: string
  extensionVersion?: string
  connectedAt: number
  lastSeenAt: number
}

type StreamHandle = {
  send: (event: ExtensionServerEvent) => void
  close: () => void
}

type StreamEntry = {
  generation: number
  handle: StreamHandle
}

type PendingCall = {
  callId: string
  /** Whose work it is: one person's, in one conversation. */
  work: string
  linkId: string
  userId: string
  streamGeneration: number
  resolve: (result: ExtensionCallResult) => void
  ended: Promise<unknown>
  timer: ReturnType<typeof setTimeout>
}

const LINK_TTL_MS = 5 * 60_000
const DEFAULT_CALL_TIMEOUT_MS = 60_000
const INTERACTIVE_CALL_TIMEOUT_MS = 180_000

const links = new Map<string, ExtensionLinkRecord>()
const streams = new Map<string, StreamEntry>()
const pendingCalls = new Map<string, PendingCall>()
/** The Desktop renews a hold while Skyberga is paused, so one left by an app that quit ends alone. */
const HOLD_LEASE_MS = 60_000
const HALT_WAIT_MS = 3000
/** Work held by a pause, by `workKey`. */
const holds = new Map<string, ReturnType<typeof setTimeout>>()
/** Work whose panel dropped with a call going on: until then Chrome may still be at it. */
const unheard = new Map<string, number>()
let streamGenerationSeq = 0

function isLive(link: ExtensionLinkRecord, now = Date.now()): boolean {
  return streams.has(link.linkId) && now - link.lastSeenAt <= LINK_TTL_MS
}

const workKey = (userId: string, teamId: string, sessionId: string) =>
  [userId, teamId, sessionId].join(':')

function cancelCallsForLink(linkId: string, reason: string, onlyGeneration?: number): void {
  for (const [callId, pending] of pendingCalls.entries()) {
    if (pending.linkId !== linkId) continue
    if (onlyGeneration !== undefined && pending.streamGeneration !== onlyGeneration) continue
    clearTimeout(pending.timer)
    pendingCalls.delete(callId)
    unheard.set(pending.work, Date.now() + INTERACTIVE_CALL_TIMEOUT_MS)
    pending.resolve({ ok: false, code: 'stopped', error: reason })
  }
}

export function registerExtensionLink(
  userId: string,
  input: RegisterLinkInput,
): ExtensionLinkRecord {
  const existing = links.get(input.linkId)

  if (existing && existing.userId !== userId) {
    throw new Error('Link belongs to another user')
  }
  const now = Date.now()
  const record: ExtensionLinkRecord = {
    linkId: input.linkId,
    userId,
    teamId: input.teamId,
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.tabId !== undefined ? { tabId: input.tabId } : {}),
    driverMode: input.driverMode,
    backgroundMode: input.backgroundMode,
    ...(input.pageUrl ? { pageUrl: input.pageUrl } : {}),
    ...(input.pageTitle ? { pageTitle: input.pageTitle } : {}),
    ...(input.extensionVersion ? { extensionVersion: input.extensionVersion } : {}),
    connectedAt: existing?.connectedAt ?? now,
    lastSeenAt: now,
  }

  links.set(input.linkId, record)

  return record
}

export function touchExtensionLink(userId: string, linkId: string): boolean {
  const existing = links.get(linkId)

  if (!existing || existing.userId !== userId) return false
  existing.lastSeenAt = Date.now()

  return true
}

export function unregisterExtensionLink(userId: string, linkId: string): boolean {
  const existing = links.get(linkId)

  if (!existing || existing.userId !== userId) return false
  links.delete(linkId)
  const stream = streams.get(linkId)

  streams.delete(linkId)
  stream?.handle.close()
  cancelCallsForLink(linkId, 'The Chrome side panel disconnected.')

  return true
}

export function attachExtensionStream(
  userId: string,
  linkId: string,
  handle: StreamHandle,
): (() => void) | null {
  const existing = links.get(linkId)

  if (!existing || existing.userId !== userId) return null
  const previous = streams.get(linkId)

  if (previous) {
    streams.delete(linkId)
    cancelCallsForLink(
      linkId,
      'The Chrome extension stream was replaced by a newer connection.',
      previous.generation,
    )
    previous.handle.close()
  }
  const generation = ++streamGenerationSeq

  existing.lastSeenAt = Date.now()
  streams.set(linkId, { generation, handle })
  handle.send({ type: 'connected', linkId, serverTime: Date.now() })

  return () => {
    if (streams.get(linkId)?.generation !== generation) return
    streams.delete(linkId)
    cancelCallsForLink(linkId, 'The Chrome extension stream closed.', generation)
  }
}

export function listExtensionLinks(userId: string, teamId?: string): ExtensionLinkRecord[] {
  const now = Date.now()
  const result: ExtensionLinkRecord[] = []

  for (const link of links.values()) {
    if (link.userId !== userId) continue
    if (teamId && link.teamId !== teamId) continue
    if (!isLive(link, now)) continue
    result.push({ ...link })
  }

  return result.sort((a, b) => b.lastSeenAt - a.lastSeenAt)
}

export function hasActiveExtensionLink(userId: string, teamId: string): boolean {
  return listExtensionLinks(userId, teamId).length > 0
}

export function findActiveExtensionLink(
  userId: string,
  teamId: string,
  sessionId?: string,
  linkId?: string,
): ExtensionLinkRecord | null {
  const active = listExtensionLinks(userId, teamId)

  if (active.length === 0) return null
  if (linkId) return active.find((link) => link.linkId === linkId) ?? null
  if (sessionId) {
    const exact = active.find((link) => link.sessionId === sessionId)

    if (exact) return exact
  }

  return active[0] ?? null
}

/**
 * Pauses the work of one conversation in Chrome: cuts the calls going on and refuses new ones until
 * it is released. True once every call has ended, so no other step goes out; false when that could
 * not be told in time.
 */
export async function holdExtensionWork(
  userId: string,
  teamId: string,
  sessionId: string,
  waitMs = HALT_WAIT_MS,
): Promise<boolean> {
  const work = workKey(userId, teamId, sessionId)
  const lease = setTimeout(() => holds.delete(work), HOLD_LEASE_MS)

  lease.unref()
  clearTimeout(holds.get(work))
  holds.set(work, lease)
  const running = [...pendingCalls.values()].filter((pending) => pending.work === work)

  for (const { callId, linkId } of running) {
    try {
      streams.get(linkId)?.handle.send({ type: 'cancel', callId })
    } catch {
      // The panel is going away; the wait below tells.
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), waitMs)
  })
  const ended = await Promise.race([
    Promise.all(running.map((pending) => pending.ended)).then(() => true),
    late,
  ])

  clearTimeout(timer)
  if ((unheard.get(work) ?? 0) > Date.now()) return false
  unheard.delete(work)

  return ended
}

export function releaseExtensionWork(userId: string, teamId: string, sessionId: string): void {
  const work = workKey(userId, teamId, sessionId)

  clearTimeout(holds.get(work))
  holds.delete(work)
}

export async function dispatchExtensionCall(args: {
  userId: string
  teamId: string
  sessionId: string
  agentName: string
  op: ExtensionOp
  params: Record<string, unknown>
  linkId?: string
  timeoutMs?: number
}): Promise<ExtensionCallResult> {
  const work = workKey(args.userId, args.teamId, args.sessionId)

  if (holds.has(work)) {
    return {
      ok: false,
      code: 'stopped',
      error:
        'The person paused Skyberga. Nothing was sent to Chrome. Do not try again until they continue; then look at the page before going on.',
    }
  }
  const link = findActiveExtensionLink(args.userId, args.teamId, args.sessionId, args.linkId)

  if (!link) {
    return {
      ok: false,
      code: 'no_tab',
      error: args.linkId
        ? `Chrome extension panel ${args.linkId} is not connected. Call chrome_extension with op: "status" to see active panels.`
        : 'No active Mexerica Chrome extension side panel is connected for this workspace. Ask the user to open the Mexerica side panel in Chrome.',
    }
  }
  const streamEntry = streams.get(link.linkId)

  if (!streamEntry) {
    return { ok: false, code: 'stopped', error: 'The Chrome extension stream is offline.' }
  }
  const callId = randomUUID()
  const timeoutMs =
    args.timeoutMs ??
    (args.op === 'handoff' || link.driverMode === 'ask'
      ? INTERACTIVE_CALL_TIMEOUT_MS
      : DEFAULT_CALL_TIMEOUT_MS)

  let end!: () => void
  const ended = new Promise<void>((resolve) => {
    end = resolve
  })

  return new Promise<ExtensionCallResult>((settle) => {
    const resolve = (result: ExtensionCallResult) => {
      end()
      settle(result)
    }
    const timer = setTimeout(() => {
      pendingCalls.delete(callId)
      streamEntry.handle.send({ type: 'cancel', callId })
      unheard.set(work, Date.now() + INTERACTIVE_CALL_TIMEOUT_MS)
      resolve({
        ok: false,
        code: 'timeout',
        error: 'The Chrome extension did not respond in time.',
      })
    }, timeoutMs)

    pendingCalls.set(callId, {
      callId,
      work,
      ended,
      linkId: link.linkId,
      userId: args.userId,
      streamGeneration: streamEntry.generation,
      resolve,
      timer,
    })

    try {
      streamEntry.handle.send({
        type: 'call',
        callId,
        sessionId: args.sessionId,
        agentName: args.agentName,
        op: args.op,
        params: args.params,
      })
    } catch {
      clearTimeout(timer)
      pendingCalls.delete(callId)
      resolve({ ok: false, code: 'stopped', error: 'Failed to deliver command to Chrome.' })
    }
  })
}

export function resolveExtensionCallResult(
  userId: string,
  linkId: string,
  callId: string,
  result: ExtensionCallResult,
): boolean {
  const pending = pendingCalls.get(callId)

  if (!pending || pending.userId !== userId || pending.linkId !== linkId) return false
  clearTimeout(pending.timer)
  pendingCalls.delete(callId)
  touchExtensionLink(userId, linkId)
  pending.resolve(result)

  return true
}

export function clearExtensionHubForTests(): void {
  for (const pending of pendingCalls.values()) clearTimeout(pending.timer)
  pendingCalls.clear()
  for (const lease of holds.values()) clearTimeout(lease)
  holds.clear()
  unheard.clear()
  for (const stream of streams.values()) stream.handle.close()
  streams.clear()
  links.clear()
}
