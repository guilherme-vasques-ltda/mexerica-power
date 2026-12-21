import { t } from '../../i18n/index.ts'
import { agentProvider } from '../../types/runtime.ts'

import type { AgentProvider, RuntimeLoginStatus, RuntimeLoginStep } from '../../types/runtime.ts'

/** The pages each agent's sign-in may send the user to, and nothing a runtime could substitute. */
const AUTHORIZE_PAGES: Partial<Record<AgentProvider, (url: URL) => boolean>> = {
  'claude-code': (url) => ['claude.com', 'claude.ai'].includes(url.hostname),
  antigravity: (url) =>
    url.hostname === 'accounts.google.com' &&
    ['/o/oauth2/auth', '/o/oauth2/v2/auth'].includes(url.pathname),
}

const DEVICE_PAGES: Partial<Record<AgentProvider, string>> = {
  codex: 'https://auth.openai.com/codex/device',
  grok: 'https://accounts.x.ai/oauth2/device',
}

/** The browser page to open and paste back from, when this agent signs in that way. */
export function authorizeUrl(
  provider: AgentProvider,
  value: string | undefined,
): string | undefined {
  try {
    const url = new URL(value ?? '')

    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      AUTHORIZE_PAGES[provider]?.(url)
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}

/** The page to enter a one-time code on, when it is the one this agent uses. */
export function devicePage(provider: AgentProvider, uri: string | undefined): string | undefined {
  return uri && DEVICE_PAGES[provider] === uri ? uri : undefined
}

/**
 * Whether the pasted text can finish sign-in: a CLI code or callback URL.
 * Older Antigravity images still require the loopback address.
 */
export function pastedSignInReady(provider: AgentProvider, text: string): boolean {
  const value = text.trim()

  if (provider !== 'antigravity') return value.length > 0
  // Current CLI accepts a code; older runtime images still accept a loopback URL.
  if (/^[A-Za-z0-9._~/-]{1,4096}$/u.test(value)) return true
  try {
    const url = new URL(value)

    return (
      ((url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)) ||
        (url.protocol === 'https:' &&
          url.hostname === 'antigravity.google' &&
          url.pathname === '/oauth-callback')) &&
      !url.username &&
      !url.password &&
      (url.searchParams.has('code') || url.searchParams.has('error'))
    )
  } catch {
    return false
  }
}

/** What is left of a sign-in that ends at `expiresAt`, as "m:ss"; null once it has ended. */
export function timeLeft(expiresAt: string, now: number): string | null {
  const seconds = Math.ceil((Date.parse(expiresAt) - now) / 1000)

  if (Number.isNaN(seconds) || seconds <= 0) return null

  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`
}

/** A question the sign-in already asked, and how it was answered. */
export type Answered = { question: string; answer: string }

/** The questions a runtime asks in fixed English words that the app words in the person's language. */
const STEP_TITLES = new Map([
  ['Choose a model', () => t('Select model')],
  ['Choose a model provider', () => t('Select model provider')],
])
/** The secret a runtime asks for as `<provider> API key`, keeping the provider's name; a sentence is not a name. */
const API_KEY_QUESTION = /^(?![^\n]*[.:?!]\s)(\S[^\n]{0,59}) API key$/u

/** A step's question as the person reads it. */
export function stepTitle(step: Exclude<RuntimeLoginStep, { kind: 'browser' }>): string {
  const fixed = STEP_TITLES.get(step.message)

  if (fixed) return fixed()
  const vendor =
    step.kind === 'input' && step.secret ? API_KEY_QUESTION.exec(step.message)?.[1] : undefined

  return vendor ? t('{vendor} API key', { vendor }) : step.message
}

/** The fixed English notes a runtime puts beside its options, in the person's language. */
const OPTION_HINTS = new Map([
  ['API key', () => t('API key')],
  ['Account', () => t('Account')],
])

/** An option's note as the person reads it; any other note stays as the runtime words it. */
export function hintOf({ hint }: { hint?: string }): string | undefined {
  return hint && (OPTION_HINTS.get(hint)?.() ?? hint)
}

/** Whose account an agent signs in with, as the person reads it. */
export function signInAccount(provider: string): string {
  const { account } = agentProvider(provider)

  return account === 'a model provider' ? t('a model provider') : account
}

/**
 * The model a Pi sign-in kept but the runtime no longer offers. Only a list that came back
 * without it proves that; an unknown answer says nothing, and the choice is never replaced.
 */
export function unavailableSavedModel(
  provider: string,
  status: Pick<RuntimeLoginStatus, 'state' | 'modelState'>,
): string | undefined {
  const saved = status.modelState?.savedModel.trim()

  return provider === 'pi' &&
    status.state === 'connected' &&
    status.modelState?.availability === 'unavailable' &&
    saved
    ? saved
    : undefined
}

/** How an answer reads back: a picked option's name, and never a secret. */
export function answered(step: RuntimeLoginStep, answer: string): Answered | null {
  if (step.kind === 'browser') return null
  if (step.kind === 'input')
    return { question: stepTitle(step), answer: step.secret ? '••••' : answer }
  const option = step.options.find((candidate) => candidate.value === answer)

  return { question: stepTitle(step), answer: option?.label ?? answer }
}
