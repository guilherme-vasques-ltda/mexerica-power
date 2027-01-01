// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A saved request and what main and the windows say about it. Both sides check every message.
import { oneOf, record, text } from '../json-shape.ts'

export const SAVED_IPC = 'skyberga:v2:saved'
export const SAVED_STATE_IPC = 'skyberga:v2:saved-state'

export type SavedStep =
  | { action: 'open_app'; app: string }
  | { action: 'open_url'; url: string }
  | { action: 'keys'; keys: string }
  | { action: 'menu'; menu: string }
  | { action: 'window_scroll'; direction: 'up' | 'down'; amount: number }
  | { action: 'scroll'; role: string; label: string; direction: 'up' | 'down'; amount: number }
  | { action: 'click' | 'double_click' | 'right_click'; role: string; label: string }
  | { action: 'type'; role: string; label?: string; text: string }
  | { action: 'volume'; change: 'up' | 'down' | 'mute' | 'unmute' }
export type SavedRequest = { id: string; name: string; steps: SavedStep[] }

/** Why something cannot be saved. `ends` = sends, pays or deletes. */
export type Unsavable = 'nothing' | 'ends' | 'secret' | 'other'
export type NameProblem = 'command' | 'taken' | 'secret' | 'invalid'
export type SavedCard =
  | { kind: 'saved'; request: SavedRequest }
  | { kind: 'taken'; existing: SavedRequest; steps: SavedStep[] }
  | {
      kind: 'name'
      problem: 'command' | 'secret' | 'invalid' | null
      said: string
      steps: SavedStep[]
    }
  | { kind: 'refused'; why: Unsavable }
  | { kind: 'unclear'; part: string; name: string }
  | { kind: 'removed'; request: SavedRequest }
  | { kind: 'missing'; name: string }
  | { kind: 'stopped'; request: SavedRequest; at: number; note: string }
export type SavedState = {
  on: boolean
  vault: 'ready' | 'none' | 'unreadable'
  list: SavedRequest[]
  /** What "this" would save now. */
  now: { steps: SavedStep[] } | { why: Unsavable } | null
  card: SavedCard | null
}
/** A step the person rewrote or dictated, with what stood there before. */
export type WrittenStep = { text: string; was?: SavedStep }
export type SavedCommand =
  | { type: 'state' }
  | { type: 'close' }
  | { type: 'saveThis'; name: string }
  | { type: 'askName' }
  | { type: 'replace' }
  | { type: 'save'; id?: string; name: string; steps: (SavedStep | WrittenStep)[] }
  | { type: 'remove'; id: string }
  | { type: 'restore'; id: string }
  | { type: 'run'; id: string; from?: number }
  | { type: 'startOver' }

const PROBLEMS = [
  'command',
  'taken',
  'secret',
  'invalid',
  'nothing',
  'ends',
  'other',
  'unclear',
  'full',
  'no_vault',
  'no_session',
  'busy',
  'not_act',
] as const

export type SavedProblem = (typeof PROBLEMS)[number]
export type SavedReply =
  | { ok: true; state: SavedState; id?: string }
  | { ok: false; problem: SavedProblem; at?: number; state: SavedState }

const UNSAVABLE = ['nothing', 'ends', 'secret', 'other'] as const
const ID = /^[a-f0-9-]{36}$/
const MAX_TEXT = 4096
const MAX_LIST = 100

/** Exactly these keys, the ones in `may` only when present. */
function shape(value: unknown, keys: readonly string[], may: readonly string[] = []) {
  const found = record(value)

  return found &&
    keys.every((key) => Object.hasOwn(found, key)) &&
    Object.keys(found).every((key) => keys.includes(key) || may.includes(key))
    ? found
    : null
}

const short = (value: unknown): value is string => text(value) && value.length <= MAX_TEXT
const word = (value: unknown) => short(value) && value.length > 0
const isId = (value: unknown) => text(value) && ID.test(value)
const amount = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 10
const upDown = (value: unknown) => oneOf(value, ['up', 'down'])
const index = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0
const many = (value: unknown, each: (item: unknown) => boolean, max = MAX_LIST) =>
  Array.isArray(value) && value.length <= max && value.every(each)

export function isSavedStep(value: unknown): value is SavedStep {
  const has = (keys: string[], may?: string[]) => shape(value, ['action', ...keys], may)

  switch (record(value)?.action) {
    case 'open_app':
      return word(has(['app'])?.app)
    case 'open_url':
      return word(has(['url'])?.url)
    case 'keys':
      return word(has(['keys'])?.keys)
    case 'menu':
      return word(has(['menu'])?.menu)
    case 'window_scroll': {
      const step = has(['direction', 'amount'])

      return step !== null && upDown(step.direction) && amount(step.amount)
    }
    case 'scroll': {
      const step = has(['role', 'label', 'direction', 'amount'])

      return (
        step !== null &&
        word(step.role) &&
        word(step.label) &&
        upDown(step.direction) &&
        amount(step.amount)
      )
    }
    case 'click':
    case 'double_click':
    case 'right_click': {
      const step = has(['role', 'label'])

      return step !== null && word(step.role) && word(step.label)
    }
    case 'type': {
      const step = has(['role', 'text'], ['label'])

      return (
        step !== null &&
        word(step.role) &&
        word(step.text) &&
        (!('label' in step) || word(step.label))
      )
    }
    case 'volume':
      return oneOf(has(['change'])?.change, ['up', 'down', 'mute', 'unmute'])
    default:
      return false
  }
}

const steps = (value: unknown) => many(value, isSavedStep, 20)

export function isSavedRequest(value: unknown): value is SavedRequest {
  const found = shape(value, ['id', 'name', 'steps'])

  return found !== null && isId(found.id) && word(found.name) && steps(found.steps)
}

const written = (value: unknown) => {
  const found = shape(value, ['text'], ['was'])

  return found !== null && short(found.text) && (!('was' in found) || isSavedStep(found.was))
}

export function isSavedCommand(value: unknown): value is SavedCommand {
  const has = (keys: string[], may?: string[]) => shape(value, ['type', ...keys], may)

  switch (record(value)?.type) {
    case 'state':
    case 'close':
    case 'askName':
    case 'replace':
    case 'startOver':
      return Boolean(has([]))
    case 'saveThis':
      return short(has(['name'])?.name)
    case 'save': {
      const found = has(['name', 'steps'], ['id'])

      return (
        found !== null &&
        short(found.name) &&
        (!('id' in found) || isId(found.id)) &&
        many(found.steps, (step) => isSavedStep(step) || written(step), 20)
      )
    }
    case 'remove':
    case 'restore':
      return isId(has(['id'])?.id)
    case 'run': {
      const found = has(['id'], ['from'])

      return found !== null && isId(found.id) && (!('from' in found) || index(found.from))
    }
    default:
      return false
  }
}

function isCard(value: unknown): boolean {
  const has = (keys: string[]) => shape(value, ['kind', ...keys])

  switch (record(value)?.kind) {
    case 'saved':
    case 'removed':
      return isSavedRequest(has(['request'])?.request)
    case 'taken': {
      const card = has(['existing', 'steps'])

      return card !== null && isSavedRequest(card.existing) && steps(card.steps)
    }
    case 'name': {
      const card = has(['problem', 'said', 'steps'])

      return (
        card !== null &&
        (card.problem === null || oneOf(card.problem, ['command', 'secret', 'invalid'])) &&
        short(card.said) &&
        steps(card.steps)
      )
    }
    case 'refused':
      return oneOf(has(['why'])?.why, UNSAVABLE)
    case 'unclear': {
      const card = has(['part', 'name'])

      return card !== null && short(card.part) && short(card.name)
    }
    case 'missing':
      return short(has(['name'])?.name)
    case 'stopped': {
      const card = has(['request', 'at', 'note'])

      return card !== null && isSavedRequest(card.request) && index(card.at) && short(card.note)
    }
    default:
      return false
  }
}

export function isSavedState(value: unknown): value is SavedState {
  const state = shape(value, ['on', 'vault', 'list', 'now', 'card'])
  const now = state?.now
  const would = shape(now, ['steps'])
  const why = shape(now, ['why'])

  return (
    state !== null &&
    typeof state.on === 'boolean' &&
    oneOf(state.vault, ['ready', 'none', 'unreadable']) &&
    many(state.list, isSavedRequest) &&
    (now === null ||
      (would !== null && steps(would.steps)) ||
      (why !== null && oneOf(why.why, UNSAVABLE))) &&
    (state.card === null || isCard(state.card))
  )
}

export function isSavedReply(value: unknown): value is SavedReply {
  const done = shape(value, ['ok', 'state'], ['id'])

  if (done?.ok === true) return isSavedState(done.state) && (!('id' in done) || isId(done.id))
  const failed = shape(value, ['ok', 'problem', 'state'], ['at'])

  return (
    failed?.ok === false &&
    oneOf(failed.problem, PROBLEMS) &&
    isSavedState(failed.state) &&
    (!('at' in failed) || index(failed.at))
  )
}
