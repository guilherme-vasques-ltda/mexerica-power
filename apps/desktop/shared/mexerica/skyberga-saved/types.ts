// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A saved request and what main and the windows say about it. Both sides check every message.
import { WORK_KINDS, isBarDestination } from '../../../../../packages/skyberga/src/bar.ts'
import { oneOf, record } from '../json-shape.ts'

export const SAVED_IPC = 'skyberga:v2:saved'
export const SAVED_STATE_IPC = 'skyberga:v2:saved-state'

export const MAX_SAVED = 100
/** As many as the step engine takes in one go. */
export const MAX_SAVED_STEPS = 20
export const NAME_MAX = 60

const WAYS = ['up', 'down'] as const
const CLICKS = ['click', 'double_click', 'right_click'] as const
const VOLUMES = ['up', 'down', 'mute', 'unmute'] as const

type Way = (typeof WAYS)[number]
/** A send, which always asks the person first. `to` is missing only in a form. */
type Send = { action: 'send'; what: (typeof WORK_KINDS)[number]; to?: string }
export type SavedStep =
  | { action: 'open_app'; app: string }
  | { action: 'open_url'; url: string }
  | { action: 'keys'; keys: string }
  | { action: 'menu'; menu: string }
  | { action: 'window_scroll'; direction: Way; amount: number }
  | { action: 'scroll'; role: string; label: string; direction: Way; amount: number }
  | { action: (typeof CLICKS)[number]; role: string; label: string }
  | { action: 'type'; role: string; label?: string; text: string }
  | { action: 'volume'; change: (typeof VOLUMES)[number] }
  /** A password or a code: the person types it, and nothing about it is kept. */
  | { action: 'yours' }
  | (Send & { role: string; label: string })
  | (Send & { keys: string })
export type SavedRequest = { id: string; name: string; steps: SavedStep[] }

/** Why something cannot be saved. `ends`: it pays, deletes or sends without saying to whom. `busy`: it is not over. */
const UNSAVABLE = ['nothing', 'ends', 'secret', 'other', 'busy', 'long'] as const

export type Unsavable = (typeof UNSAVABLE)[number]
const NAME_PROBLEMS = ['command', 'secret', 'invalid'] as const

export type NameProblem = (typeof NAME_PROBLEMS)[number]
/** Why a saved request stopped. `refused`: the person said no to sending. */
export const STOP_REASONS = [
  'missing',
  'yours',
  'mode',
  'person',
  'unsure',
  'refused',
  'failed',
] as const
export type StopReason = (typeof STOP_REASONS)[number]

/** What the last sentence or button about saved requests came to. */
export type SavedCard =
  | { kind: 'saved'; request: SavedRequest }
  | { kind: 'taken'; existing: SavedRequest; steps: SavedStep[] }
  /** Asks for a name, and says what was wrong with the one given. */
  | { kind: 'name'; problem: NameProblem | null; said: string; steps: SavedStep[] }
  | { kind: 'refused'; why: Unsavable }
  /** A part of "when I say" that is no simple step. */
  | { kind: 'unclear'; part: string }
  | { kind: 'removed'; request: SavedRequest }
  | { kind: 'missing'; name: string }
  | { kind: 'stopped'; request: SavedRequest; at: number; reason: StopReason }
  /** The AI found a step under another name. */
  | { kind: 'renamed'; request: SavedRequest; at: number; step: SavedStep }
  /** It was asked for while something else was still being done. */
  | { kind: 'busy' }
  | { kind: 'full' }
  /** The file could not be opened, or this computer has nowhere to lock it. */
  | { kind: 'vault' }

export type SavedState = {
  /** The switch, on a computer that has saved requests. */
  on: boolean
  /** `unreadable`: the file is not as this app left it, and nothing in it runs. */
  vault: 'ready' | 'none' | 'unreadable'
  list: SavedRequest[]
  /** What "this" would save now. */
  now: SavedStep[] | null
  card: SavedCard | null
  /** Just erased, for Undo. */
  removed: SavedRequest | null
}

/** A step as it is, or the words the person wrote in the place of one. */
export type EditedStep = { step: SavedStep } | { text: string; was?: SavedStep }
export type SavedCommand =
  | { type: 'state' | 'close' | 'replace' | 'update' | 'askName' | 'startOver' }
  | { type: 'name'; name: string }
  | { type: 'save'; id?: string; name: string; steps: EditedStep[] }
  | { type: 'remove' | 'restore'; id: string }
  | { type: 'run'; id: string; from?: number }

export const SAVED_PROBLEMS = [
  ...NAME_PROBLEMS,
  ...UNSAVABLE,
  'taken',
  'unclear',
  'closed',
  'vault',
  'full',
  'off',
] as const

export type SavedProblem = (typeof SAVED_PROBLEMS)[number]
/** `at`: the step it is about. */
export type SavedReply =
  { ok: true; state: SavedState } | { ok: false; problem: SavedProblem; at?: number }

type Fields = Record<string, unknown>
export const only = (
  value: unknown,
  keys: readonly string[],
  optional: readonly string[] = [],
): Fields | null => {
  const found = record(value)

  return found &&
    keys.every((key) => Object.hasOwn(found, key)) &&
    Object.keys(found).every((key) => keys.includes(key) || optional.includes(key))
    ? found
    : null
}
export const words = (value: unknown, max: number, lines = false): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= max &&
  !/\p{Cc}/u.test(lines ? value.replaceAll('\n', '') : value)
const role = (value: unknown) => typeof value === 'string' && /^AX[A-Za-z]{1,60}$/.test(value)
const amount = (value: unknown) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 10

export const index = (value: unknown) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) < MAX_SAVED_STEPS
export const savedId = (value: unknown) =>
  typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value)
export const list = <T>(
  value: unknown,
  max: number,
  check: (item: unknown) => item is T,
): value is T[] => Array.isArray(value) && value.length <= max && Array.from(value).every(check)

const STEPS: Record<SavedStep['action'], (value: unknown) => boolean> = {
  open_app: (value) => words(only(value, ['action', 'app'])?.app, 120),
  open_url: (value) => {
    const url = only(value, ['action', 'url'])?.url

    return words(url, 2048) && /^https?:\/\//.test(url)
  },
  keys: (value) => words(only(value, ['action', 'keys'])?.keys, 60),
  menu: (value) => words(only(value, ['action', 'menu'])?.menu, 200),
  window_scroll: (value) => {
    const step = only(value, ['action', 'direction', 'amount'])

    return !!step && oneOf(step.direction, WAYS) && amount(step.amount)
  },
  scroll: (value) => {
    const step = only(value, ['action', 'role', 'label', 'direction', 'amount'])

    return (
      !!step &&
      role(step.role) &&
      words(step.label, 120) &&
      oneOf(step.direction, WAYS) &&
      amount(step.amount)
    )
  },
  click: isClick,
  double_click: isClick,
  right_click: isClick,
  type: (value) => {
    const step = only(value, ['action', 'role', 'text'], ['label'])

    return (
      !!step &&
      role(step.role) &&
      (step.label === undefined || words(step.label, 120)) &&
      words(step.text, 2000, step.role === 'AXTextArea')
    )
  },
  yours: (value) => !!only(value, ['action']),
  volume: (value) => oneOf(only(value, ['action', 'change'])?.change, VOLUMES),
  send: (value) => {
    const click = only(value, ['action', 'what', 'role', 'label'], ['to'])
    const step = click ?? only(value, ['action', 'what', 'keys'], ['to'])

    return (
      !!step &&
      oneOf(step.what, WORK_KINDS) &&
      (step.to === undefined ? step.what === 'form' : isBarDestination(step.to)) &&
      (click ? role(click.role) && words(click.label, 120) : words(step.keys, 60))
    )
  },
}

function isClick(value: unknown) {
  const step = only(value, ['action', 'role', 'label'])

  return !!step && role(step.role) && words(step.label, 120)
}

export function isSavedStep(value: unknown): value is SavedStep {
  const action = record(value)?.action

  return (
    typeof action === 'string' &&
    Object.hasOwn(STEPS, action) &&
    STEPS[action as SavedStep['action']](value)
  )
}

const isSteps = (value: unknown): value is SavedStep[] => list(value, MAX_SAVED_STEPS, isSavedStep)

export function isSavedRequest(value: unknown): value is SavedRequest {
  const saved = only(value, ['id', 'name', 'steps'])

  return (
    !!saved &&
    savedId(saved.id) &&
    words(saved.name, NAME_MAX) &&
    isSteps(saved.steps) &&
    saved.steps.length > 0
  )
}

export const isSavedList = (value: unknown): value is SavedRequest[] =>
  list(value, MAX_SAVED, isSavedRequest)

const CARDS: Record<SavedCard['kind'], (card: Fields) => boolean> = {
  saved: (card) => isSavedRequest(only(card, ['kind', 'request'])?.request),
  removed: (card) => isSavedRequest(only(card, ['kind', 'request'])?.request),
  taken: (card) =>
    !!only(card, ['kind', 'existing', 'steps']) &&
    isSavedRequest(card.existing) &&
    isSteps(card.steps),
  name: (card) =>
    !!only(card, ['kind', 'problem', 'said', 'steps']) &&
    (card.problem === null || oneOf(card.problem, NAME_PROBLEMS)) &&
    typeof card.said === 'string' &&
    isSteps(card.steps),
  refused: (card) => oneOf(only(card, ['kind', 'why'])?.why, UNSAVABLE),
  unclear: (card) => typeof only(card, ['kind', 'part'])?.part === 'string',
  missing: (card) => typeof only(card, ['kind', 'name'])?.name === 'string',
  stopped: (card) =>
    !!only(card, ['kind', 'request', 'at', 'reason']) &&
    isSavedRequest(card.request) &&
    index(card.at) &&
    oneOf(card.reason, STOP_REASONS),
  renamed: (card) =>
    !!only(card, ['kind', 'request', 'at', 'step']) &&
    isSavedRequest(card.request) &&
    index(card.at) &&
    isSavedStep(card.step),
  busy: (card) => !!only(card, ['kind']),
  full: (card) => !!only(card, ['kind']),
  vault: (card) => !!only(card, ['kind']),
}

function isCard(value: unknown): value is SavedCard {
  const card = record(value)
  const kind = card?.kind

  return (
    !!card &&
    typeof kind === 'string' &&
    Object.hasOwn(CARDS, kind) &&
    CARDS[kind as SavedCard['kind']](card)
  )
}

export function isSavedState(value: unknown): value is SavedState {
  const state = only(value, ['on', 'vault', 'list', 'now', 'card', 'removed'])

  return (
    !!state &&
    typeof state.on === 'boolean' &&
    oneOf(state.vault, ['ready', 'none', 'unreadable']) &&
    isSavedList(state.list) &&
    (state.now === null || isSteps(state.now)) &&
    (state.card === null || isCard(state.card)) &&
    (state.removed === null || isSavedRequest(state.removed))
  )
}
