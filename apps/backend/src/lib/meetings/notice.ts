// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Localized join notices sent in meeting chat (pinned) across every language Mexerica ships.
// Zero config/DB imports so tests can load this pure module directly.

export const MEETING_LOCALES = [
  'en',
  'zh-TW',
  'zh-CN',
  'ja',
  'ko',
  'th',
  'id',
  'es',
  'pt-BR',
  'fr',
] as const

export type MeetingLocale = (typeof MEETING_LOCALES)[number]

/** Maps a BCP 47 tag (e.g. `pt-BR`, `en-US`, `zh-Hant`) to a Mexerica locale. */
export function matchMeetingLocale(tag?: string): MeetingLocale {
  if (!tag) return 'en'
  const lower = tag.trim().toLowerCase()

  if (!lower) return 'en'
  if (lower.startsWith('zh')) {
    return /-(tw|hk|mo|hant)\b/.test(lower) ? 'zh-TW' : 'zh-CN'
  }
  if (lower.startsWith('pt')) return 'pt-BR'

  const base = lower.split('-')[0]
  const found = MEETING_LOCALES.find((locale) => locale === base)

  return found ?? 'en'
}

const JOIN_NOTICES: Record<MeetingLocale, (botName: string) => string> = {
  en: (botName) =>
    `Hi, I'm ${botName}, an AI assistant on Mexerica. I transcribe this call live and save the transcript to the inviter's Drive (/transcriptions); no audio or video is recorded. Ask me to leave at any time.`,
  'pt-BR': (botName) =>
    `Olá! Sou ${botName}, assistente de IA no Mexerica. Faço a transcrição ao vivo desta reunião e salvo no Drive de quem me convidou (/transcriptions); áudio e vídeo não são gravados. Pode pedir para eu sair a qualquer momento.`,
  es: (botName) =>
    `Hola, soy ${botName}, asistente de IA en Mexerica. Transcribo esta reunión en vivo y guardo la transcripción en el Drive de quien me invitó (/transcriptions); no se graba audio ni video. Puedes pedirme que salga en cualquier momento.`,
  fr: (botName) =>
    `Bonjour, je suis ${botName}, assistant IA sur Mexerica. Je transcris cette réunion en direct et j'enregistre la transcription dans le Drive de la personne qui m'a invité (/transcriptions) ; aucun audio ni vidéo n'est enregistré. Demandez-moi de quitter à tout moment.`,
  'zh-TW': (botName) =>
    `你好，我是 Mexerica 的 AI 助理 ${botName}。我會即時轉錄這場會議，並將逐字稿儲存在邀請者的 Drive（/transcriptions）；不會錄製音訊或視訊。隨時可以請我離開。`,
  'zh-CN': (botName) =>
    `你好，我是 Mexerica 的 AI 助手 ${botName}。我会实时转录这场会议，并将文字记录保存在邀请者的 Drive（/transcriptions）；不会录制音频或视频。随时可以请我离开。`,
  ja: (botName) =>
    `こんにちは、MexericaのAIアシスタント「${botName}」です。この会議をリアルタイムで文字起こしし、招待者のDrive（/transcriptions）に保存します。音声や映像は録画・録音されません。いつでも退出を指示できます。`,
  ko: (botName) =>
    `안녕하세요, Mexerica의 AI 어시스턴트 ${botName}입니다. 이 회의를 실시간으로 받아쓰기해 초대한 사람의 Drive(/transcriptions)에 저장합니다. 오디오나 비디오는 녹음·녹화되지 않습니다. 언제든 나가 달라고 요청하실 수 있습니다.`,
  th: (botName) =>
    `สวัสดี ฉันคือ ${botName} ผู้ช่วย AI บน Mexerica ฉันถอดเสียงการประชุมนี้แบบสดและบันทึกไว้ใน Drive ของผู้ที่เชิญฉัน (/transcriptions) โดยไม่มีการบันทึกเสียงหรือวิดีโอ สามารถขอให้ฉันออกได้ทุกเมื่อ`,
  id: (botName) =>
    `Halo, saya ${botName}, asisten AI di Mexerica. Saya mentranskripsi rapat ini secara langsung dan menyimpannya ke Drive pengundang (/transcriptions); audio dan video tidak direkam. Minta saya keluar kapan saja.`,
}

/** Pinned chat message sent when the bot joins a call, localized to the caller's Mexerica locale. */
export function meetingJoinNotice(botName: string, locale?: string): string {
  return JOIN_NOTICES[matchMeetingLocale(locale)](botName)
}
