// A small, explainable topic match. An unknown topic, an ambiguous match or an
// account-dependent request stays with the current Agent.
import { redactSecrets } from '@/lib/secrets/scan'

import type { BergaBot } from '../routing-catalog'

export const MAX_EXCERPT = 1200

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

const LINK_MARKERS = ['http:', 'https:', 'file:', 'attachment:', 'data:', 'sandbox:', 'assets/']
const PRIVATE_TERMS = new Set(
  (
    'attachment anexo password senha contrasena passcode credential credentials credencial credenciais ' +
    'token secret segredo secreto account accounts conta contas cuenta cuentas ' +
    'gmail outlook salesforce hubspot github slack crm vault'
  ).split(' '),
)

function hasPrivateReference(text: string) {
  const subject = normalize(text)

  return (
    LINK_MARKERS.some((marker) => subject.includes(marker)) ||
    /@[\p{L}\d]|\b(?:api key|chave de api)\b/u.test(subject) ||
    (subject.match(/\b\w+\b/gu) ?? []).some((term) => PRIVATE_TERMS.has(term))
  )
}

export async function safeExcerpt(text: string) {
  if (
    !text.trim() ||
    text.length > MAX_EXCERPT ||
    hasPrivateReference(text) ||
    /[\p{Cf}\p{Cc}]/u.test(text.replace(/[\t\n]/gu, ''))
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
