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
  'es-AR',
  'pt-BR',
  'pt-PT',
  'fr',
  'hi',
  'it',
  'bn',
  'ru',
  'ur',
  'gn',
  'de',
  'pl',
  'uk',
] as const

export type MeetingLocale = (typeof MEETING_LOCALES)[number]

/** Maps a BCP 47 tag (e.g. `pt-BR`, `pt-PT`, `es-AR`, `en-US`, `zh-Hant`) to a Mexerica locale. */
export function matchMeetingLocale(tag?: string): MeetingLocale {
  if (!tag) return 'en'
  const lower = tag
    .trim()
    .toLowerCase()
    .replace(/[.@].*$/, '')
    .replaceAll('_', '-')

  if (!lower) return 'en'
  const parts = lower.split('-')
  const base = parts[0]

  if (base === 'zh') {
    return /-(tw|hk|mo|hant)\b/.test(lower) ? 'zh-TW' : 'zh-CN'
  }
  if (base === 'pt') return parts.slice(1).includes('pt') ? 'pt-PT' : 'pt-BR'
  if (base === 'es') return parts.slice(1).includes('ar') ? 'es-AR' : 'es'
  if (base === 'in') return 'id'

  const found = MEETING_LOCALES.find((locale) => locale === base)

  return found ?? 'en'
}

const JOIN_NOTICES: Record<MeetingLocale, (botName: string) => string> = {
  en: (botName) =>
    `Hi, I'm ${botName}, an AI assistant on Mexerica. I transcribe this call live and save the transcript to the inviter's Drive (/transcriptions); no audio or video is recorded. Ask me to leave at any time.`,
  'pt-BR': (botName) =>
    `Olá! Sou ${botName}, assistente de IA no Mexerica. Faço a transcrição ao vivo desta reunião e salvo no Drive de quem me convidou (/transcriptions); áudio e vídeo não são gravados. Pode pedir para eu sair a qualquer momento.`,
  'pt-PT': (botName) =>
    `Olá! Sou ${botName}, assistente de IA no Mexerica. Faço a transcrição em direto desta reunião e guardo-a no Drive de quem me convidou (/transcriptions); não é gravado áudio nem vídeo. Podes pedir-me para sair a qualquer momento.`,
  es: (botName) =>
    `Hola, soy ${botName}, asistente de IA en Mexerica. Transcribo esta reunión en vivo y guardo la transcripción en el Drive de quien me invitó (/transcriptions); no se graba audio ni video. Puedes pedirme que salga en cualquier momento.`,
  'es-AR': (botName) =>
    `Hola, soy ${botName}, asistente de IA en Mexerica. Transcribo esta reunión en vivo y guardo la transcripción en el Drive de quien me invitó (/transcriptions); no se graba audio ni video. Podés pedirme que salga en cualquier momento.`,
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
  hi: (botName) =>
    `नमस्ते, मैं ${botName} हूँ, Mexerica पर एक AI सहायक। मैं इस कॉल का लाइव ट्रांसक्रिप्ट बनाता हूँ और उसे मुझे बुलाने वाले व्यक्ति के Drive (/transcriptions) में सहेजता हूँ; कोई ऑडियो या वीडियो रिकॉर्ड नहीं किया जाता। आप कभी भी मुझे बाहर जाने के लिए कह सकते हैं।`,
  it: (botName) =>
    `Ciao, sono ${botName}, assistente IA su Mexerica. Trascrivo questa riunione in tempo reale e salvo la trascrizione nel Drive di chi mi ha invitato (/transcriptions); non viene registrato né audio né video. Puoi chiedermi di uscire in qualsiasi momento.`,
  bn: (botName) =>
    `হ্যালো, আমি ${botName}, Mexerica-এর একজন AI সহকারী। আমি এই কলটি সরাসরি ট্রান্সক্রাইব করি এবং আমাকে আমন্ত্রণ জানানো ব্যক্তির Drive-এ (/transcriptions) সংরক্ষণ করি; কোনো অডিও বা ভিডিও রেকর্ড করা হয় না। আপনি যেকোনো সময় আমাকে বেরিয়ে যেতে বলতে পারেন।`,
  ru: (botName) =>
    `Привет, я ${botName}, AI-помощник в Mexerica. Я расшифровываю эту встречу в реальном времени и сохраняю текст на Drive пригласившего (/transcriptions); аудио и видео не записываются. Вы можете попросить меня выйти в любой момент.`,
  ur: (botName) =>
    `السلام علیکم، میں ${botName} ہوں، Mexerica پر ایک AI اسسٹنٹ۔ میں اس کال کو براہِ راست تحریر میں بدلتا ہوں اور اسے دعوت دینے والے کے Drive (/transcriptions) میں محفوظ کرتا ہوں؛ کوئی آڈیو یا ویڈیو ریکارڈ نہیں کی جاتی۔ آپ کسی بھی وقت مجھ سے نکلنے کو کہہ سکتے ہیں۔`,
  gn: (botName) =>
    `Mba'éichapa, che ha'e ${botName}, pytyvõhára AI Mexerica-pegua. Ahai ko ñomongeta oiko jave ha añongatu cheinvitávape Drive-pe (/transcriptions); ndojegravaéi mba'epu térã ta'anga. Ikatu rejerure chéve asẽ hag̃ua oimeraẽ aravo.`,
  de: (botName) =>
    `Hallo, ich bin ${botName}, ein KI-Assistent auf Mexerica. Ich schreibe dieses Gespräch live mit und speichere die Mitschrift im Drive der einladenden Person (/transcriptions); Audio und Video werden nicht aufgezeichnet. Du kannst mich jederzeit bitten zu gehen.`,
  pl: (botName) =>
    `Cześć, jestem ${botName}, asystent AI w Mexerica. Zapisuję to spotkanie na żywo i umieszczam transkrypcję na Drive osoby, która mnie zaprosiła (/transcriptions); dźwięk ani obraz nie są nagrywane. W każdej chwili możesz poprosić mnie o opuszczenie spotkania.`,
  uk: (botName) =>
    `Привіт, я ${botName}, AI-помічник у Mexerica. Я розшифровую цю зустріч наживо і зберігаю текст на Drive того, хто мене запросив (/transcriptions); аудіо та відео не записуються. Ви можете попросити мене вийти будь-коли.`,
}

/** Pinned chat message sent when the bot joins a call, localized to the caller's Mexerica locale. */
export function meetingJoinNotice(botName: string, locale?: string): string {
  return JOIN_NOTICES[matchMeetingLocale(locale)](botName)
}
