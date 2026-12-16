// The chip that says where quick decisions come from, and the line in Settings that says what
// is in use now. Both always name the source the person chose, even while it is failing:
// Skyberga never switches sources on its own, and with five of them that is said plainly.
import {
  isErrorForSource,
  isJevKeySource,
  JEV_SOURCES,
  jevKeyOrigin,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { optionalKeyFields, reuseField as reuseBySource } from './settings-shape.ts'

import type { JevKeyStatus } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { JevSource, SessionSnapshot, SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { Say } from './describe.ts'

export type JevIcon = 'cloud' | 'key' | 'route' | 'spark' | 'orbit' | 'shield'

type SourceCopy = {
  /** The name in Settings. */
  name: SkyKey
  /** The name on the panel, where there is little room. */
  short: SkyKey
  /** Who receives what is sent, as the end of "the labels go to …". */
  receiver: SkyKey
  icon: Exclude<JevIcon, 'shield'>
}

export const SOURCE_COPY: Record<JevSource, SourceCopy> = {
  cloud: {
    name: 'Mexerica Cloud',
    short: 'Mexerica Cloud',
    receiver: 'Mexerica Cloud|to',
    icon: 'cloud',
  },
  byok: { name: 'TypeSafe key', short: 'TypeSafe', receiver: 'TypeSafe|to', icon: 'key' },
  openrouter: {
    name: 'OpenRouter',
    short: 'OpenRouter',
    receiver: 'OpenRouter|to',
    icon: 'route',
  },
  gemini: { name: 'Gemini Decisions', short: 'Gemini', receiver: 'Google|to', icon: 'spark' },
  openai: { name: 'OpenAI Decisions', short: 'OpenAI', receiver: 'OpenAI|to', icon: 'orbit' },
}

export type HudJev = {
  icon: JevIcon
  label: string
  /** The accessible name: always says the source the person chose. */
  name: string
  failing: boolean
}

/**
 * Whether the session's error is the chosen source's own: one of the codes the contract ties
 * to a source (`gemini_*`, `openai_*`, `byok_unavailable`, `cloud_unavailable`,
 * `budget_exhausted`), on the source it belongs to. An error any source could carry, like a
 * lost connection to the Mac, says nothing about the source.
 */
export function sourceFailed(snapshot: SessionSnapshot): boolean {
  const { error } = snapshot

  if (error === null) return false
  const tied = JEV_SOURCES.some((source) => !isErrorForSource(source, error))

  return tied && isErrorForSource(snapshot.decision.source, error)
}

export function jevOf(snapshot: SessionSnapshot, say: Say): HudJev {
  const { decision } = snapshot
  const copy = SOURCE_COPY[decision.source]
  const source = say(copy.name)

  if (!decision.consent)
    return {
      icon: 'shield',
      label: say('Only on this Mac'),
      name: say('Jev source: {source}, off. Only on this Mac.', { source }),
      failing: false,
    }
  // Failing by what main says of the source, or by the source's own error on the session: the
  // two can arrive apart, and either one is enough.
  const failing = decision.availability !== 'available' || sourceFailed(snapshot)

  return {
    icon: copy.icon,
    label: say(copy.short),
    name: say(failing ? 'Jev source: {source}, not responding' : 'Jev source: {source}', {
      source,
    }),
    failing,
  }
}

/** The two sources called with the provider's own API, whose key Mexerica may already hold. */
export type DirectSource = 'gemini' | 'openai'

export const isDirectSource = (source: unknown): source is DirectSource =>
  source === 'gemini' || source === 'openai'

const DIRECT = {
  gemini: {
    saved: 'geminiKeySaved',
    inMexerica: 'geminiMexericaKeyAvailable',
    oauthOnly: 'geminiOAuthOnly',
    reuse: reuseBySource.gemini,
  },
  openai: {
    saved: 'openaiKeySaved',
    inMexerica: 'openaiMexericaKeyAvailable',
    oauthOnly: 'openaiOAuthOnly',
    reuse: reuseBySource.openai,
  },
} as const

/** The settings field that holds the person's request to use Mexerica's key for a source. */
export const reuseField = (source: DirectSource) => DIRECT[source].reuse

/** What main found about a provider Mexerica already knows, in one line each. */
export const FOUND_COPY: Record<DirectSource, { reuse: SkyKey; oauthOnly: SkyKey }> = {
  gemini: {
    reuse: 'Mexerica already has a Gemini key saved.',
    oauthOnly: 'The Antigravity subscription sign-in does not include the Decisions API.',
  },
  openai: {
    reuse: 'Mexerica already has an OpenAI key saved.',
    oauthOnly: 'The Codex subscription sign-in does not include the Decisions API.',
  },
}

export type Keys = Pick<
  SkybergaSettingsState,
  | 'decision'
  | 'keySaved'
  | (typeof optionalKeyFields)[number]
  | 'geminiReuseMexericaKey'
  | 'openaiReuseMexericaKey'
>

/** What main said about the keys, in the contract's shape. What it did not say stays unsaid. */
export function keyStatusOf(settings: Keys): JevKeyStatus {
  const status: Record<string, boolean> = { keySaved: settings.keySaved }

  for (const field of optionalKeyFields) {
    const value = settings[field]

    if (value !== undefined) status[field] = value
  }

  return status as JevKeyStatus
}

/**
 * Where the key of a source stands, for the box that shows it:
 * - `own`: Skyberga's own key for that source is in the Keychain.
 * - `reusing`: the person asked to use the key Mexerica already holds, and it is there.
 *   `ready` is false while consent is missing: the request stands, the key is not used.
 * - `reuse_gone`: they asked, and that key is no longer there. No other key is tried.
 * - `none`: no key. `offer` says what main found: a key in Mexerica that can be asked for, or
 *   a subscription sign-in that has no API.
 */
export type KeyView =
  | { kind: 'own' }
  | { kind: 'reusing'; ready: boolean }
  | { kind: 'reuse_gone' }
  | { kind: 'none'; offer: 'reuse' | 'oauth_only' | null }

export function keyView(settings: Keys, source: JevSource = settings.decision.source): KeyView {
  const status = keyStatusOf(settings)

  if (isDirectSource(source)) {
    const fields = DIRECT[source]

    if (settings[fields.reuse] === true) {
      // Asked for: Mexerica's key or none. A key of Skyberga's own is not tried in its place.
      const permit = { source, consent: true, reuseMexericaKey: true } as const

      return jevKeyOrigin(status, source, permit) === 'mexerica'
        ? { kind: 'reusing', ready: settings.decision.consent }
        : { kind: 'reuse_gone' }
    }
    if (jevKeyOrigin(status, source) === 'keychain') return { kind: 'own' }
    if (settings[fields.inMexerica] === true) return { kind: 'none', offer: 'reuse' }

    return { kind: 'none', offer: settings[fields.oauthOnly] === true ? 'oauth_only' : null }
  }

  return jevKeyOrigin(status, source) === 'keychain'
    ? { kind: 'own' }
    : { kind: 'none', offer: null }
}

/**
 * Whether the chosen source lacks what it needs to be asked: Mexerica Cloud needs no key, and
 * each of the others needs its own. A key main did not say is saved counts as not saved, the
 * key of one source never stands in for another, and a key in Mexerica counts only after the
 * person asked for it.
 */
export function sourceKeyMissing(settings: Keys, source: JevSource = settings.decision.source) {
  if (!isJevKeySource(source)) return false
  const view = keyView(settings, source)

  return view.kind === 'none' || view.kind === 'reuse_gone'
}

const UNAVAILABLE = {
  missing_key: 'no key is saved',
  reuse_gone: 'the key saved in Mexerica is no longer there',
  invalid_key: 'the key was refused',
  budget_exhausted: 'the monthly limit was reached',
  offline: 'there was no answer',
} as const

/** What decides right now, said in Settings: the chosen source, or only this Mac and why. */
export type JevStatus = {
  tone: 'success' | 'neutral' | 'warning' | 'danger'
  icon: JevIcon
  title: string
  /** Why the chosen source is not the one in use. Null when it is. */
  line: string | null
  /** The source deciding right now. Null when none is: only this Mac decides. */
  inUse: JevSource | null
}

function whyOut(settings: Keys): keyof typeof UNAVAILABLE | null {
  if (keyView(settings).kind === 'reuse_gone') return 'reuse_gone'
  if (sourceKeyMissing(settings)) return 'missing_key'
  const { availability } = settings.decision

  return availability === 'available' ? null : availability
}

/**
 * The source in use now. It is the one the person chose, or none: when the chosen source
 * cannot be used, Skyberga decides only with what this Mac resolves, and it is said that no
 * other source stepped in.
 */
export function sourceStatus(settings: Keys, say: Say): JevStatus {
  const { decision } = settings
  const { source } = decision
  const names = { source: say(SOURCE_COPY[source].name) }
  const local = { icon: 'shield', title: say('In use now: only this Mac'), inUse: null } as const

  if (!decision.consent)
    return {
      ...local,
      tone: 'neutral',
      line: say(
        'Jev is off until you allow sending screen labels. You chose {source} for when you do.',
        names,
      ),
    }
  const out = whyOut(settings)

  if (out !== null)
    return {
      ...local,
      tone: out === 'missing_key' || out === 'reuse_gone' ? 'warning' : 'danger',
      line: say('You chose {source}, but {reason}. No other source steps in.', {
        ...names,
        reason: say(UNAVAILABLE[out]),
      }),
    }

  return {
    tone: 'success',
    icon: SOURCE_COPY[source].icon,
    title: say('In use now: {source}', names),
    line: null,
    inUse: source,
  }
}
