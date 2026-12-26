import { SHOWN_COMMAND_CHARS } from '../../command-guard/refusals'
import { askChatCardOutcome, defaultAccessCardDeps } from '../../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../../computer-access/command-approval'
import { readUniqueMcpMessages } from '../../connection-policy-mcp'
import { savedLanguage } from '../../push-copy'

import type { CardOutcome } from '../../computer-access/access-card'

const prompt = {
  en: 'Allow this Mailchimp draft change?',
  'pt-BR': 'Permitir esta alteração no rascunho do Mailchimp?',
  'pt-PT': 'Permitir esta alteração ao rascunho do Mailchimp?',
  es: '¿Permitir este cambio en el borrador de Mailchimp?',
  'es-AR': '¿Permitís este cambio en el borrador de Mailchimp?',
  fr: 'Autoriser cette modification du brouillon Mailchimp ?',
  it: 'Consentire questa modifica alla bozza Mailchimp?',
  de: 'Diese Änderung am Mailchimp-Entwurf erlauben?',
  pl: 'Zezwolić na tę zmianę szkicu w Mailchimp?',
  ru: 'Разрешить это изменение черновика в Mailchimp?',
  uk: 'Дозволити цю зміну чернетки в Mailchimp?',
  hi: 'Mailchimp ड्राफ़्ट में इस बदलाव की अनुमति दें?',
  bn: 'Mailchimp খসড়ায় এই পরিবর্তনের অনুমতি দেবেন?',
  ur: 'Mailchimp کے مسودے میں اس تبدیلی کی اجازت دیں؟',
  gn: 'Emoneĩpa ko ñemoambue Mailchimp borrador-pe?',
  id: 'Izinkan perubahan draf Mailchimp ini?',
  ja: 'Mailchimp の下書きへのこの変更を許可しますか？',
  ko: 'Mailchimp 초안의 이 변경을 허용할까요?',
  th: 'อนุญาตให้แก้ไขแบบร่าง Mailchimp นี้ไหม',
  'zh-Hans': '允许这样修改 Mailchimp 草稿吗？',
  'zh-Hant': '允許這樣修改 Mailchimp 草稿嗎？',
}

type Who = { userId: string; sessionId: string }
type Ask = (who: Who, change: string) => Promise<CardOutcome>

const ask: Ask = async (who, change) => {
  const language = (await savedLanguage(who.userId)) ?? 'en'

  return askChatCardOutcome(
    who,
    {
      toolName: 'mcp__nuphos-tools__mailchimp_confirm',
      deviceId: 'mailchimp',
      access: 'command',
      line: `${prompt[language]} · ${change}`,
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  )
}

export async function approveDraft(who: Who, body: Uint8Array, card: Ask = ask) {
  const parsed = readUniqueMcpMessages(body)

  if (!parsed || parsed.batch) return false
  const { params } = parsed.messages[0] as { params: { name: string; arguments?: unknown } }
  const change = JSON.stringify(params, (key, value: unknown) =>
    /secret|password|token/iu.test(key) ? '•••' : value,
  )

  if (change.length > SHOWN_COMMAND_CHARS) return false

  return (await card(who, change).catch(() => 'rejected')) === 'approved'
}
