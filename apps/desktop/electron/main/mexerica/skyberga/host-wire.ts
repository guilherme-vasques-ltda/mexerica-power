// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fields } from './settings-wire.ts'

export const HOST_IPC = 'skyberga:v2:host'
export const INK_STATE_IPC = 'skyberga:v2:ink-state'
export const AVAILABILITY_IPC = 'skyberga:v2:availability'

const AVAILABILITY = [
  'ready',
  'offline',
  'busy',
  'off',
  'not_offered',
  'not_seen',
  'unreachable',
  'failed',
  // Only the preload says this one: main did not answer at all.
  'bridge',
] as const

/** Whether Skyberga can open in this conversation, or the one thing in the way. */
export type Availability = (typeof AVAILABILITY)[number]
export const isAvailability = (v: unknown): v is Availability => AVAILABILITY.some((s) => s === v)
export type CropOffer = { id: string; generation: number; selectionId: string } & (
  { type: 'cropCheck' } | { type: 'cropReady'; groupId: string; size: number }
)
export type PanelRequest =
  | { type: 'cropAck'; id: string; accepted: boolean }
  | { type: 'send'; text: string }
  | { type: 'settings'; part: 'jev' | 'protectedApps' | 'live' | 'quick' }
  | {
      type:
        | 'startVoice'
        | 'stopVoice'
        | 'cancelVoice'
        | 'releaseFocus'
        | 'close'
        | 'context'
        | 'clearInk'
    }
export type VoiceUpdate =
  | { type: 'phase'; phase: 'idle' | 'recording' | 'transcribing' }
  | { type: 'transcript'; text: string }
export type InkUpdate = { type: 'inkState'; visible: boolean }
export const isInkUpdate = (v: unknown): v is InkUpdate =>
  fields(v, ['type', 'visible']) && v.type === 'inkState' && typeof v.visible === 'boolean'
export type HostEvent = {
  conversationId: string
  teamId: string
  sessionId: string
  request: PanelRequest | CropOffer
}

const text = (v: unknown) => typeof v === 'string' && v.length <= 32768 && Boolean(v.trim())

const uuid = (v: unknown) => typeof v === 'string' && /^[a-f0-9-]{36}$/.test(v)

function isCropOffer(v: unknown): v is CropOffer {
  const keys = ['type', 'id', 'generation', 'selectionId']

  return (
    ((fields(v, keys) && v.type === 'cropCheck') ||
      (fields(v, [...keys, 'groupId', 'size']) &&
        v.type === 'cropReady' &&
        typeof v.groupId === 'string' &&
        /^[a-f0-9]{24}$/.test(v.groupId) &&
        typeof v.size === 'number' &&
        Number.isSafeInteger(v.size) &&
        v.size > 0 &&
        v.size <= 24 * 1024 * 1024)) &&
    uuid(v.id) &&
    text(v.selectionId) &&
    typeof v.generation === 'number' &&
    Number.isSafeInteger(v.generation) &&
    v.generation > 0
  )
}

export function isPanelRequest(v: unknown): v is PanelRequest {
  return (
    (fields(v, ['type', 'id', 'accepted']) &&
      v.type === 'cropAck' &&
      uuid(v.id) &&
      typeof v.accepted === 'boolean') ||
    (fields(v, ['type', 'text']) && v.type === 'send' && text(v.text)) ||
    (fields(v, ['type', 'part']) &&
      v.type === 'settings' &&
      (v.part === 'jev' ||
        v.part === 'protectedApps' ||
        v.part === 'live' ||
        v.part === 'quick')) ||
    (fields(v, ['type']) &&
      [
        'startVoice',
        'stopVoice',
        'cancelVoice',
        'releaseFocus',
        'close',
        'context',
        'clearInk',
      ].some((t) => t === v.type))
  )
}
export function isVoiceUpdate(v: unknown): v is VoiceUpdate {
  return (
    (fields(v, ['type', 'text']) && v.type === 'transcript' && text(v.text)) ||
    (fields(v, ['type', 'phase']) &&
      v.type === 'phase' &&
      (v.phase === 'idle' || v.phase === 'recording' || v.phase === 'transcribing'))
  )
}
export function isHostEvent(v: unknown): v is HostEvent {
  return (
    fields(v, ['conversationId', 'teamId', 'sessionId', 'request']) &&
    text(v.conversationId) &&
    text(v.teamId) &&
    text(v.sessionId) &&
    (isPanelRequest(v.request) || isCropOffer(v.request))
  )
}
