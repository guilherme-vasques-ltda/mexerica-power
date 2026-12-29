// A small, explainable topic match. An unknown topic, an ambiguous match or an
// account-dependent request stays with the current Agent.
import { redactSecrets } from '@/lib/secrets/scan'

import type { BergaBot } from '../routing-catalog'

export const MAX_EXCERPT = 1200

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

const ACCOUNT_OR_SECRET =
  /(?:https?:|file:|attachment:|data:|sandbox:|assets\/|\battachment\b|\banexo\b|@[\p{L}\d]|\b(?:password|senha|contrasena|passcode|credentials?|credenciais?|token|api key|chave de api|secret|segredo|secreto|accounts?|contas?|cuentas?|gmail|outlook|salesforce|hubspot|github|slack|crm|vault)\b)/iu

export async function safeExcerpt(text: string) {
  if (
    !text.trim() ||
    text.length > MAX_EXCERPT ||
    ACCOUNT_OR_SECRET.test(normalize(text)) ||
    /[\p{Cf}\u0000-\u0008\u000b-\u001f\u007f]/u.test(text)
  )
    return false

  return (await redactSecrets(text)).matches.length === 0
}

const topics = {
  sales: {
    ask: /\b(?:negoci\p{L}*|negotiat\p{L}*|sales (?:pitch|strategy|proposal)|proposta comercial|propuesta comercial|objection handling)\b/u,
    role: /\b(?:sales|vendas|ventas|vendoca|commercial|comercial)\b/u,
  },
  scheduling: {
    ask: /\b(?:reschedul\p{L}*|reagend\p{L}*|availability for a meeting|horarios? para (?:uma |una )?reuni[aor]+|calendar planning|coordinar horarios)\b/u,
    role: /\b(?:calendar|scheduling|agenda|agendrica|calendario)\b/u,
  },
  billing: {
    ask: /\b(?:billing|invoic\p{L}*|fatur\p{L}*|factur\p{L}*)\b/u,
    role: /\b(?:billing|finance|financeiro|financas|finanzas|faturamento|facturacion|pixtache)\b/u,
  },
} as const

export type MatchReason = keyof typeof topics
export type Candidate = Pick<BergaBot, 'botId' | 'name' | 'summary' | 'capabilities'>

export function matchSpecialist(text: string, bots: readonly Candidate[]) {
  const subject = normalize(text)
  const reasons = (Object.keys(topics) as MatchReason[]).filter((key) =>
    topics[key].ask.test(subject),
  )

  if (reasons.length !== 1) return
  const [reason] = reasons

  if (!reason) return
  const matches = bots.filter(({ name, summary, capabilities }) =>
    topics[reason].role.test(normalize([name, summary, ...capabilities].join(' '))),
  )

  return matches.length === 1 && matches[0] ? { bot: matches[0], reason } : undefined
}
