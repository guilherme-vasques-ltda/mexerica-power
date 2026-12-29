// Anything a reserved Bot would put outside its own boundary (a message to another Bot, a shared team
// memory) is asked of its owner on the approval card the chat already has, naming the destination and
// the exact text. No answer, a refusal, a card that cannot be shown, or a text too long to read in full
// all mean it does not run; the same turn never asks twice for the same thing it was refused.
import { savedLanguage } from '@/mexerica/push-copy'

import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'

import type { CardOutcome } from '../computer-access/access-card'
import type { SupportedLanguage } from '@/mexerica/error-copy'

export const SHARE_CARD_WAIT_MS = 45_000
/** The most characters one card shows, and so the most one approval can cover. */
export const SHARE_TEXT_MAX = 600

export type ShareKind = 'message' | 'memory'

export type ShareRequest = {
  kind: ShareKind
  /** The reserved Bot's name, as its owner knows it. */
  bot: string
  /** Who owns the reserved Bot at the root of the boundary: the only one whose approval counts. */
  owner: string
  /** Where it goes: the other Bot's name for a message; unused for a memory. */
  destination?: string
  /** Exactly what leaves. */
  text: string
}

export type ShareCardContext = {
  userId: string
  sessionId: string
  conversationOwnerUserId?: string
}

export type ShareDeps = {
  ask: (ctx: ShareCardContext, line: string) => Promise<CardOutcome>
  language: (userId: string) => Promise<SupportedLanguage | null>
}

export const defaultShareDeps: ShareDeps = {
  ask: (ctx, line) =>
    askChatCardOutcome(
      ctx,
      { toolName: 'reserved_share', line, deviceId: 'reserved', access: 'command' },
      { ...defaultAccessCardDeps, timeoutMs: SHARE_CARD_WAIT_MS },
    ),
  language: savedLanguage,
}

const MESSAGE: Record<SupportedLanguage, string> = {
  en: 'Send from the reserved Agent {bot} to the Agent {to}: "{text}"',
  'pt-BR': 'Enviar do Agente reservado {bot} para o Agente {to}: "{text}"',
  'pt-PT': 'Enviar do Agente reservado {bot} para o Agente {to}: "{text}"',
  es: 'Enviar desde el Agente reservado {bot} al Agente {to}: "{text}"',
  'es-AR': 'Enviar desde el Agente reservado {bot} al Agente {to}: "{text}"',
  fr: 'Envoyer depuis l’Agent réservé {bot} à l’Agent {to} : « {text} »',
  it: 'Inviare dall’Agente riservato {bot} all’Agente {to}: "{text}"',
  de: 'Vom reservierten Agenten {bot} an den Agenten {to} senden: "{text}"',
  pl: 'Wyślij z zastrzeżonego Agenta {bot} do Agenta {to}: "{text}"',
  ru: 'Отправить от закрытого Агента {bot} Агенту {to}: "{text}"',
  uk: 'Надіслати від закритого Агента {bot} Агенту {to}: "{text}"',
  hi: 'आरक्षित एजेंट {bot} से एजेंट {to} को भेजें: "{text}"',
  bn: 'সংরক্ষিত এজেন্ট {bot} থেকে এজেন্ট {to}-কে পাঠান: "{text}"',
  ur: 'محفوظ ایجنٹ {bot} سے ایجنٹ {to} کو بھیجیں: "{text}"',
  gn: 'Emondo Agente ñemoñeñandúva {bot} gui Agente {to} pe: "{text}"',
  id: 'Kirim dari Agen tertutup {bot} ke Agen {to}: "{text}"',
  ja: '非公開エージェント{bot} からエージェント{to} へ送信: 「{text}」',
  ko: '비공개 에이전트 {bot}에서 에이전트 {to}(으)로 보내기: "{text}"',
  th: 'ส่งจาก เอเจนต์ แบบสงวน {bot} ไปยัง เอเจนต์ {to}: "{text}"',
  'zh-Hans': '从保密智能体{bot} 发送给智能体{to}：“{text}”',
  'zh-Hant': '從保密智慧體{bot} 傳送給智慧體{to}：「{text}」',
}

const MEMORY: Record<SupportedLanguage, string> = {
  en: 'Save in the shared team memory, from the reserved Agent {bot}: "{text}"',
  'pt-BR':
    'Salvar na memória compartilhada da equipe, a partir do Agente reservado {bot}: "{text}"',
  'pt-PT': 'Guardar na memória partilhada da equipa, a partir do Agente reservado {bot}: "{text}"',
  es: 'Guardar en la memoria compartida del equipo, desde el Agente reservado {bot}: "{text}"',
  'es-AR': 'Guardar en la memoria compartida del equipo, desde el Agente reservado {bot}: "{text}"',
  fr: 'Enregistrer dans la mémoire partagée de l’équipe, depuis l’Agent réservé {bot} : « {text} »',
  it: 'Salvare nella memoria condivisa del team, dall’Agente riservato {bot}: "{text}"',
  de: 'Im gemeinsamen Team-Gedächtnis speichern, vom reservierten Agent {bot}: "{text}"',
  pl: 'Zapisz we wspólnej pamięci zespołu, z zastrzeżonego Agenta {bot}: "{text}"',
  ru: 'Сохранить в общей памяти команды от закрытого Агента {bot}: "{text}"',
  uk: 'Зберегти в спільній пам’яті команди від закритого Агента {bot}: "{text}"',
  hi: 'आरक्षित एजेंट {bot} की ओर से टीम की साझा मेमोरी में सहेजें: "{text}"',
  bn: 'সংরক্ষিত এজেন্ট {bot}-এর পক্ষ থেকে দলের শেয়ার করা মেমরিতে সংরক্ষণ করুন: "{text}"',
  ur: 'محفوظ ایجنٹ {bot} کی طرف سے ٹیم کی مشترکہ یادداشت میں محفوظ کریں: "{text}"',
  gn: 'Eñongatu mba’e ñemomba’e tenda ñemoñe’ẽ kuéra rehegua, Agente ñemoñeñandúva {bot} gui: "{text}"',
  id: 'Simpan di memori bersama tim, dari Agen tertutup {bot}: "{text}"',
  ja: '非公開エージェント{bot} からチーム共有メモリに保存: 「{text}」',
  ko: '비공개 에이전트 {bot}에서 팀 공유 메모리에 저장: "{text}"',
  th: 'บันทึกลงหน่วยความจำร่วมของทีม จาก เอเจนต์ แบบสงวน {bot}: "{text}"',
  'zh-Hans': '从保密智能体{bot} 保存到团队共享记忆：“{text}”',
  'zh-Hant': '從保密智慧體{bot} 儲存到團隊共用記憶：「{text}」',
}

export function shareLine(request: ShareRequest, language: SupportedLanguage = 'en'): string {
  const template = (request.kind === 'message' ? MESSAGE : MEMORY)[language]

  return template
    .replace('{bot}', () => request.bot)
    .replace('{to}', () => request.destination ?? '')
    .replace('{text}', () => request.text)
}

export const SHARE_TOO_LONG = `Not shared: the owner reads the whole text on the approval card, which fits ${String(SHARE_TEXT_MAX)} characters. Send a shorter text.`
export const SHARE_NOT_OWNER =
  'Not shared: only the owner of the reserved Bot approves what leaves it.'
export const SHARE_NOT_APPROVED = 'Not shared: the owner did not approve it.'
export const SHARE_NOT_ANSWERED = `Not shared: no approval arrived in time (${String(SHARE_CARD_WAIT_MS / 1000)} s). The card stays open for a late answer. Tell the owner, and do not ask again in this turn.`

/** Resolves null when the owner approved exactly this, else the reason it did not run. */
export async function askOwnerToShare(
  ctx: ShareCardContext,
  request: ShareRequest,
  deps: ShareDeps = defaultShareDeps,
): Promise<string | null> {
  if (request.text.length > SHARE_TEXT_MAX) return SHARE_TOO_LONG
  // The card is answered by the person whose turn it is: it speaks for the Bot only when that is its owner.
  if (
    ctx.userId !== request.owner ||
    (ctx.conversationOwnerUserId ?? request.owner) !== request.owner
  )
    return SHARE_NOT_OWNER
  const language = (await deps.language(ctx.userId).catch(() => null)) ?? 'en'
  const outcome = await deps.ask(ctx, shareLine(request, language)).catch(() => 'rejected' as const)

  if (outcome === 'approved') return null

  return outcome === 'unanswered' ? SHARE_NOT_ANSWERED : SHARE_NOT_APPROVED
}
