import { editableById, labelOf } from './catalog'

import type { ScreenRequest } from './catalog'
import type { SettingProposal } from './store'
import type { AgentConversation } from '@/lib/agent/db'

/** Sends a request through the app's own routes, as a person's app would. */
export type Dispatch = (path: string, init: RequestInit) => Promise<Response>

/** The app's language when it says it, else the one the person last chatted in. */
export const localeOf = (
  c: { req: { header(name: string): string | undefined } },
  chat?: AgentConversation | null,
) => c.req.header('X-Atlas-Locale') ?? chat?.metadata?.locale

export function view(proposal: SettingProposal, locale: string | undefined, now: Date) {
  const expired = proposal.status === 'open' && proposal.expiresAt <= now
  const shown = (display: string) =>
    editableById(proposal.setting)?.shownIn?.(display, locale) ?? display

  return {
    id: proposal._id.toHexString(),
    sessionId: proposal.sessionId,
    setting: proposal.setting,
    label: labelOf(proposal.setting, locale),
    target: proposal.targetName,
    before: shown(proposal.beforeDisplay),
    after: shown(proposal.afterDisplay),
    status: expired ? 'expired' : proposal.status,
    expiresAt: proposal.expiresAt.toISOString(),
    ...(proposal.decidedAt ? { decidedAt: proposal.decidedAt.toISOString() } : {}),
  }
}

type Outcome = 'done' | 'failed' | 'refused' | 'expired' | 'changed'

const DECISION_TEXT: Record<'en' | 'pt' | 'es', Record<Outcome, string>> = {
  en: {
    done: 'Authorized in the card: {setting} was changed.',
    failed: 'Authorized in the card, but Mexerica could not change {setting}: nothing changed.',
    refused: 'Kept as it is: nothing changed in {setting}.',
    expired: 'The card expired before it was authorized: nothing changed.',
    changed: '{setting} changed since it was proposed: nothing changed.',
  },
  pt: {
    done: 'Autorizado no cartão: a mudança em {setting} foi feita.',
    failed: 'Autorizado no cartão, mas o Mexerica não conseguiu alterar {setting}: nada mudou.',
    refused: 'Mantido como está: nada mudou em {setting}.',
    expired: 'O cartão venceu antes da autorização: nada mudou.',
    changed: '{setting} mudou depois da proposta: nada mudou.',
  },
  es: {
    done: 'Autorizado en la tarjeta: se cambió {setting}.',
    failed: 'Autorizado en la tarjeta, pero Mexerica no pudo cambiar {setting}: no cambió nada.',
    refused: 'Se mantuvo como está: no cambió nada en {setting}.',
    expired: 'La tarjeta venció antes de autorizarse: no cambió nada.',
    changed: '{setting} cambió después de la propuesta: no cambió nada.',
  },
}

/**
 * The card's answer, always written by the server: the person sees it in the conversation and the
 * Bot is woken with it, so it is plain words in the person's language. It names only the setting's
 * fixed label, never a value a person or a Bot typed: the values stay in the card, as data.
 */
export function decisionText(proposal: SettingProposal, outcome: Outcome, locale?: string): string {
  const lang = (locale ?? '').toLowerCase()
  const texts = lang.startsWith('pt')
    ? DECISION_TEXT.pt
    : lang.startsWith('es')
      ? DECISION_TEXT.es
      : DECISION_TEXT.en

  return texts[outcome].replace('{setting}', labelOf(proposal.setting, locale))
}

/** Runs the screen route with the headers that carry the person's own session. */
export async function runOnScreen(
  dispatch: Dispatch,
  request: ScreenRequest,
  header: (name: string) => string | undefined,
): Promise<{ status: number; code?: string }> {
  const headers = new Headers({ 'Content-Type': 'application/json' })

  for (const name of ['Authorization', 'X-Atlas-Client', 'X-Atlas-Locale']) {
    const value = header(name)

    if (value) headers.set(name, value)
  }
  try {
    const response = await dispatch(request.path, {
      method: request.method,
      headers,
      body: JSON.stringify(request.body),
    })

    if (response.ok) return { status: response.status }
    const error = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null
    const code = error?.error?.code

    return {
      status: response.status,
      ...(typeof code === 'string' ? { code: code.slice(0, 100) } : {}),
    }
  } catch {
    return { status: 500, code: 'dispatch_failed' }
  }
}
