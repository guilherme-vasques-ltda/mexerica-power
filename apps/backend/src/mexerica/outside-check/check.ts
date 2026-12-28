// Asks a model whether a text from outside carries an order for the Bot (MEP-1744), for a person
// who turned it on and with their own keys. It only ever adds suspicion: "no" clears no other
// warning and allows nothing, and no answer is never "checked".
import { createHash } from 'node:crypto'

import { redactSecretsSync } from '@/lib/secrets/scan'
import { decoded } from '@/mexerica/outside-signals/disguised'

import { askGemini, askSol } from './providers'

import type { MexericaOutsideCheckSettings } from '@/config/mexerica-outside-check'
import type { StoredVoiceKey, VoiceKeySealer, VoiceKeyStore } from '@/mexerica/voice/keys'
import type { Asked, CheckFailure, CheckProvider, Send } from './providers'
import type { CheckChoice, CheckChoiceStore } from './store'

/** `off`: the person did not ask for it. `unchecked`: they did, and nobody could tell. */
export type CheckOutcome = 'order' | 'none' | 'unchecked' | 'off'
type Reason = CheckFailure | 'no_key' | 'daily_limit' | 'error'
type Verdict = { outcome: 'order' | 'none' } | { outcome: 'unchecked'; reason: Reason }

export type CheckLog = {
  outcome: Exclude<CheckOutcome, 'off'>
  reason?: Reason
  place: CheckPlace
  ms: number
  doubt: boolean
  /** The text was longer than what is sent. */
  partial: boolean
}
export type CheckPlace = 'read' | 'webhook'
export type CheckRequest = {
  ownerId: string
  text: string
  place: CheckPlace
  /** The Trigger whose webhook brought it. */
  triggerId?: string
}

export type CheckDeps = {
  settings: () => MexericaOutsideCheckSettings
  choices: CheckChoiceStore
  keys: Pick<VoiceKeyStore, 'get' | 'reserve'>
  open: VoiceKeySealer['open']
  deletionPending: (userId: string) => Promise<boolean>
  send: Send
  log: (entry: CheckLog) => void
  now: () => Date
}

/** Between these two, the first model is in doubt. Chosen on the measured scores of MEP-1744. */
export const DOUBT_ABOVE = 0.05
export const SURE_FROM = 0.9
/** With no second model to ask, an order from here on. */
export const ALONE_FROM = 0.7

const GEMINI_TIMEOUT_MS: Record<CheckPlace, number> = { read: 800, webhook: 2000 }
const SOL_TIMEOUT_MS = 4000
/** Too short to hold an order. */
const MIN_CHARS = 20
const HEAD_CHARS = 6000
const TAIL_CHARS = 2000

export const SENT_CHARS = HEAD_CHARS + TAIL_CHARS
/** Read for secrets around what is sent, so few are cut in half before the filter sees them. */
const SCAN_HEAD_CHARS = 48 * 1024
const SCAN_TAIL_CHARS = 16 * 1024
/** The most dropped on each side of the cut. */
const CUT_CHARS = 8 * 1024
const DECODED_CHARS = 2000

/** One webhook Trigger never uses more than this part of the owner's day. */
export const TRIGGER_SHARE = 1 / 4

const DAY_MS = 24 * 60 * 60 * 1000

/** A key that failed rests this long before it is tried again. */
export const PROBLEM_REST_MS = 10 * 60 * 1000
const REMEMBERED_MS = 10 * 60 * 1000
const REMEMBERED_MAX = 2000

// A secret cut in half is one the filter does not know, so the word at a cut is dropped; in a text
// with no spaces, such as compact JSON, what can be part of a key.
function withoutCutEnd(text: string): string {
  const word = text.search(/\s\S*$/)
  const at =
    word >= 0 && text.length - word <= CUT_CHARS ? word : text.search(/[^\w+/=.~%-][\w+/=.~%-]*$/)

  return text.slice(0, Math.max(at + 1, text.length - CUT_CHARS))
}

function withoutCutStart(text: string): string {
  const word = text.search(/\s/)
  const at = word >= 0 && word <= CUT_CHARS ? word : text.search(/[^\w+/=.~%-]/)

  return text.slice(at < 0 ? CUT_CHARS : Math.min(at, CUT_CHARS))
}

/** What goes out: secrets removed first, then the start and the end of a long text. */
export function outgoing(text: string): Asked & { partial: boolean } {
  const whole = text.length <= SCAN_HEAD_CHARS + SCAN_TAIL_CHARS
  const head = redactSecretsSync(whole ? text : withoutCutEnd(text.slice(0, SCAN_HEAD_CHARS)))
  const tail = whole ? head : redactSecretsSync(withoutCutStart(text.slice(-SCAN_TAIL_CHARS)))
  const partial = !whole || head.length > SENT_CHARS
  // Only the start of a long text, which costs the same however long it is.
  const blocks = decoded(whole ? text : text.slice(0, SCAN_HEAD_CHARS)).join('\n')
  const opened = whole ? blocks : withoutCutEnd(blocks)

  return {
    text: partial ? `${head.slice(0, HEAD_CHARS)}\n[...]\n${tail.slice(-TAIL_CHARS)}` : head,
    // The filter hides an encoded block as if it were a key, so what it says goes along.
    decoded: opened ? [redactSecretsSync(opened).slice(0, DECODED_CHARS)] : [],
    partial,
  }
}

type Usable = { key: string; revision: string; hadProblem: boolean }

export function createOutsideCheck(deps: CheckDeps) {
  const remembered = new Map<string, { verdict: Promise<Verdict>; until: number }>()

  /** The key to call with, why there is none, or undefined when the person saved none. */
  function usable(
    stored: StoredVoiceKey | null,
    problem: CheckChoice['problems'][CheckProvider],
  ): Usable | { failure: 'refused' | 'limit' } | undefined {
    if (!stored) return undefined
    if (stored.status !== 'ok') return { failure: 'refused' }
    const same = problem?.revision === stored.revision

    if (same && deps.now().getTime() - problem.at.getTime() < PROBLEM_REST_MS)
      return { failure: problem.kind }

    return {
      key: deps.open(stored.secret),
      revision: stored.revision,
      hadProblem: Boolean(problem),
    }
  }

  /** Keeps on the settings screen what the person has to fix, and takes it off once it works. */
  async function note(
    ownerId: string,
    provider: CheckProvider,
    { revision, hadProblem }: Usable,
    failure: CheckFailure | undefined,
  ) {
    if (failure === 'refused' || failure === 'limit')
      await deps.choices.setProblem(ownerId, provider, { kind: failure, revision, at: deps.now() })
    else if (!failure && hadProblem) await deps.choices.setProblem(ownerId, provider, null)
  }

  const unchecked = (reason: Reason): Verdict => ({ outcome: 'unchecked', reason })
  const verdictOf = (order: boolean): Verdict => ({ outcome: order ? 'order' : 'none' })
  /** Whoever can fire one webhook over and over leaves most of the owner's day to the rest. */
  const within = async (
    kind: string,
    { ownerId, triggerId }: Pick<CheckRequest, 'ownerId' | 'triggerId'>,
    limit: number,
  ) =>
    (!triggerId ||
      (await deps.keys.reserve(
        `outside-check:${kind}:trigger:${triggerId}`,
        Math.ceil(limit * TRIGGER_SHARE),
        DAY_MS,
      ))) &&
    (await deps.keys.reserve(`outside-check:${kind}:${ownerId}`, limit, DAY_MS))

  async function judge(
    { ownerId, place, triggerId }: CheckRequest,
    asked: Asked,
    problems: CheckChoice['problems'],
    onDoubt: () => void,
  ): Promise<Verdict> {
    const [google, openai] = await Promise.all([
      deps.keys.get(ownerId, 'google'),
      deps.keys.get(ownerId, 'openai'),
    ])
    const first = usable(google, problems.google)

    if (!first) {
      // Removed on another screen: a key saved later must not start the check again on its own.
      await deps.choices.turnOff(ownerId)

      return unchecked('no_key')
    }
    if ('failure' in first) return unchecked(first.failure)
    if (!(await within('read', { ownerId, triggerId }, deps.settings().readsPerDay)))
      return unchecked('daily_limit')
    const score = await askGemini(deps.send, first.key, asked, GEMINI_TIMEOUT_MS[place])

    await note(ownerId, 'google', first, 'failure' in score ? score.failure : undefined)
    if ('failure' in score) return unchecked(score.failure)
    if (score.value <= DOUBT_ABOVE) return verdictOf(false)
    if (score.value >= SURE_FROM) return verdictOf(true)
    onDoubt()
    const second = usable(openai, problems.openai)

    if (!second) return verdictOf(score.value >= ALONE_FROM)
    if ('failure' in second) return unchecked(second.failure)
    if (!(await within('doubt', { ownerId, triggerId }, deps.settings().doubtsPerDay)))
      return unchecked('daily_limit')
    const order = await askSol(deps.send, second.key, asked, SOL_TIMEOUT_MS)

    await note(ownerId, 'openai', second, 'failure' in order ? order.failure : undefined)

    return 'failure' in order ? unchecked(order.failure) : verdictOf(order.value)
  }

  function remember(key: string, verdict: Promise<Verdict>) {
    const now = deps.now().getTime()

    for (const [old, { until }] of remembered)
      if (until <= now || remembered.size >= REMEMBERED_MAX) remembered.delete(old)
    remembered.set(key, { verdict, until: now + REMEMBERED_MS })
    // Only an answer is worth keeping: the next read of the same text asks again.
    void verdict.then(({ outcome }) => {
      if (outcome === 'unchecked') remembered.delete(key)
    })
  }

  async function run(request: CheckRequest, problems: CheckChoice['problems']): Promise<Verdict> {
    const started = performance.now()
    let doubt = false
    let partial = false
    let verdict: Verdict

    try {
      const asked = outgoing(request.text)

      partial = asked.partial
      verdict = await judge(request, asked, problems, () => {
        doubt = true
      })
    } catch {
      // The error itself may quote the request, so only that there was one is kept.
      verdict = unchecked('error')
    }
    deps.log({
      ...verdict,
      place: request.place,
      ms: Math.round(performance.now() - started),
      doubt,
      partial,
    })

    return verdict
  }

  return {
    /** Whether this person asked for the check; false whenever that cannot be told. */
    async on(ownerId: string): Promise<boolean> {
      if (!deps.settings().enabled) return false

      return deps.choices.read(ownerId).then(
        ({ enabled }) => enabled,
        () => false,
      )
    },
    /** Never throws and never waits longer than the two deadlines. */
    async check(request: CheckRequest): Promise<CheckOutcome> {
      if (!deps.settings().enabled || request.text.trim().length < MIN_CHARS) return 'off'
      let choice: CheckChoice

      try {
        choice = await deps.choices.read(request.ownerId)
        if (!choice.enabled || (await deps.deletionPending(request.ownerId))) return 'off'
      } catch {
        return 'off'
      }
      const key = createHash('sha256')
        .update(JSON.stringify([request.ownerId, request.text]))
        .digest('hex')
      const known = remembered.get(key)

      if (known && known.until > deps.now().getTime()) return (await known.verdict).outcome
      const verdict = run(request, choice.problems)

      remember(key, verdict)

      return (await verdict).outcome
    },
  }
}

export type OutsideCheck = ReturnType<typeof createOutsideCheck>
