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

/** What the Bot does instead. Only the person can open the panel: Chrome asks for their click. */
export const NO_PANEL =
  'If you have `skyberga_steps` and a Skyberga session is open, do not stop to ask: do it there, with `open_url` and the controls of the page in front, signed in as the person already is. It works on the tab they see, so say so in your answer. ' +
  'Otherwise, or when it needs a tab behind, ask the person to open the Mexerica side panel in Chrome, then check `op: "status"`.'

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
  linkId: string
  userId: string
  teamId: string
  sessionId: string
  streamGeneration: number
  resolve: (result: ExtensionCallResult) => void
  timer: ReturnType<typeof setTimeout>
}

const LINK_TTL_MS = 5 * 60_000
const DEFAULT_CALL_TIMEOUT_MS = 60_000
const INTERACTIVE_CALL_TIMEOUT_MS = 180_000

const links = new Map<string, ExtensionLinkRecord>()
const streams = new Map<string, StreamEntry>()
const pendingCalls = new Map<string, PendingCall>()
let streamGenerationSeq = 0

function isLive(link: ExtensionLinkRecord, now = Date.now()): boolean {
  return streams.has(link.linkId) && now - link.lastSeenAt <= LINK_TTL_MS
}

function cancelCallsForLink(linkId: string, reason: string, onlyGeneration?: number): void {
  for (const [callId, pending] of pendingCalls.entries()) {
    if (pending.linkId !== linkId) continue
    if (onlyGeneration !== undefined && pending.streamGeneration !== onlyGeneration) continue
    clearTimeout(pending.timer)
    pendingCalls.delete(callId)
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

export async function dispatchExtensionCall(args: {
  userId: string
  teamId: string
  sessionId: string
  agentName: string
  op: ExtensionOp
  params: Record<string, unknown>
  linkId?: string
  timeoutMs?: number
  /** Called once it went out, with how to cut it. */
  onSent?: (cancel: () => void) => void
}): Promise<ExtensionCallResult> {
  const link = findActiveExtensionLink(args.userId, args.teamId, args.sessionId, args.linkId)

  if (!link) {
    return {
      ok: false,
      code: 'no_tab',
      error: args.linkId
        ? `Chrome extension panel ${args.linkId} is not connected. Call chrome_extension with op: "status" to see active panels.`
        : `No Mexerica side panel is open in the person's Chrome, or they do not have the extension. ${NO_PANEL}`,
    }
  }
  const streamEntry = streams.get(link.linkId)

  if (!streamEntry) {
    return { ok: false, code: 'stopped', error: 'The Chrome extension stream is offline.' }
  }
  const callId = randomUUID()
  const timeoutMs =
    args.timeoutMs ??
    (args.op === 'handoff' || args.op === 'act_batch' || link.driverMode === 'ask'
      ? INTERACTIVE_CALL_TIMEOUT_MS
      : DEFAULT_CALL_TIMEOUT_MS)

  return new Promise<ExtensionCallResult>((resolve) => {
    const timer = setTimeout(() => {
      pendingCalls.delete(callId)
      streamEntry.handle.send({ type: 'cancel', callId })
      resolve({
        ok: false,
        code: 'timeout',
        error: 'The Chrome extension did not respond in time.',
      })
    }, timeoutMs)

    pendingCalls.set(callId, {
      callId,
      linkId: link.linkId,
      userId: args.userId,
      teamId: args.teamId,
      sessionId: args.sessionId,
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
      args.onSent?.(() => streams.get(link.linkId)?.handle.send({ type: 'cancel', callId }))
    } catch {
      clearTimeout(timer)
      pendingCalls.delete(callId)
      resolve({ ok: false, code: 'stopped', error: 'Failed to deliver command to Chrome.' })
    }
  })
}

/** Whose work a call still going on is, or null. */
export function pendingCallOf(userId: string, linkId: string, callId: string) {
  const call = pendingCalls.get(callId)

  return call?.userId === userId && call.linkId === linkId ? call : null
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
  for (const stream of streams.values()) stream.handle.close()
  streams.clear()
  links.clear()
}
