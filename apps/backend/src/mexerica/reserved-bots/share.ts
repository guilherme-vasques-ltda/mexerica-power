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
  en: 'Send from the reserved Bot {bot} to the Bot {to}: "{text}"',
  'pt-BR': 'Enviar do Bot reservado {bot} para o Bot {to}: "{text}"',
  'pt-PT': 'Enviar do Bot reservado {bot} para o Bot {to}: "{text}"',
  es: 'Enviar desde el Bot reservado {bot} al Bot {to}: "{text}"',
  'es-AR': 'Enviar desde el Bot reservado {bot} al Bot {to}: "{text}"',
  fr: 'Envoyer depuis le Bot réservé {bot} au Bot {to} : « {text} »',
  it: 'Inviare dal Bot riservato {bot} al Bot {to}: "{text}"',
  de: 'Vom reservierten Bot {bot} an den Bot {to} senden: "{text}"',
  pl: 'Wyślij z zastrzeżonego Bota {bot} do Bota {to}: "{text}"',
  ru: 'Отправить от закрытого Бота {bot} Боту {to}: "{text}"',
  uk: 'Надіслати від закритого Бота {bot} Боту {to}: "{text}"',
  hi: 'आरक्षित Bot {bot} से Bot {to} को भेजें: "{text}"',
  bn: 'সংরক্ষিত Bot {bot} থেকে Bot {to}-কে পাঠান: "{text}"',
  ur: 'محفوظ Bot {bot} سے Bot {to} کو بھیجیں: "{text}"',
  gn: 'Emondo Bot ñemoñeñandúva {bot} gui Bot {to} pe: "{text}"',
  id: 'Kirim dari Bot tertutup {bot} ke Bot {to}: "{text}"',
  ja: '非公開Bot {bot} からBot {to} へ送信: 「{text}」',
  ko: '비공개 Bot {bot}에서 Bot {to}(으)로 보내기: "{text}"',
  th: 'ส่งจาก Bot แบบสงวน {bot} ไปยัง Bot {to}: "{text}"',
  'zh-Hans': '从保密 Bot {bot} 发送给 Bot {to}：“{text}”',
  'zh-Hant': '從保密 Bot {bot} 傳送給 Bot {to}：「{text}」',
}

const MEMORY: Record<SupportedLanguage, string> = {
  en: 'Save in the shared team memory, from the reserved Bot {bot}: "{text}"',
  'pt-BR': 'Salvar na memória compartilhada da equipe, a partir do Bot reservado {bot}: "{text}"',
  'pt-PT': 'Guardar na memória partilhada da equipa, a partir do Bot reservado {bot}: "{text}"',
  es: 'Guardar en la memoria compartida del equipo, desde el Bot reservado {bot}: "{text}"',
  'es-AR': 'Guardar en la memoria compartida del equipo, desde el Bot reservado {bot}: "{text}"',
  fr: 'Enregistrer dans la mémoire partagée de l’équipe, depuis le Bot réservé {bot} : « {text} »',
  it: 'Salvare nella memoria condivisa del team, dal Bot riservato {bot}: "{text}"',
  de: 'Im gemeinsamen Team-Gedächtnis speichern, vom reservierten Bot {bot}: "{text}"',
  pl: 'Zapisz we wspólnej pamięci zespołu, z zastrzeżonego Bota {bot}: "{text}"',
  ru: 'Сохранить в общей памяти команды от закрытого Бота {bot}: "{text}"',
  uk: 'Зберегти в спільній пам’яті команди від закритого Бота {bot}: "{text}"',
  hi: 'आरक्षित Bot {bot} की ओर से टीम की साझा मेमोरी में सहेजें: "{text}"',
  bn: 'সংরক্ষিত Bot {bot}-এর পক্ষ থেকে দলের শেয়ার করা মেমরিতে সংরক্ষণ করুন: "{text}"',
  ur: 'محفوظ Bot {bot} کی طرف سے ٹیم کی مشترکہ یادداشت میں محفوظ کریں: "{text}"',
  gn: 'Eñongatu mba’e ñemomba’e tenda ñemoñe’ẽ kuéra rehegua, Bot ñemoñeñandúva {bot} gui: "{text}"',
  id: 'Simpan di memori bersama tim, dari Bot tertutup {bot}: "{text}"',
  ja: '非公開Bot {bot} からチーム共有メモリに保存: 「{text}」',
  ko: '비공개 Bot {bot}에서 팀 공유 메모리에 저장: "{text}"',
  th: 'บันทึกลงหน่วยความจำร่วมของทีม จาก Bot แบบสงวน {bot}: "{text}"',
  'zh-Hans': '从保密 Bot {bot} 保存到团队共享记忆：“{text}”',
  'zh-Hant': '從保密 Bot {bot} 儲存到團隊共用記憶：「{text}」',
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
