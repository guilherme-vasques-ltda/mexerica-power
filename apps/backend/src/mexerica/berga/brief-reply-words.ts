// Match a complete answer to a specific notice. A quotation, report, question or mixed answer
// cannot match. No transcript or message from the conversation enters this path.
import type { SupportedLanguage } from '@/mexerica/error-copy'

const answers: Record<SupportedLanguage, [postpone: string[], decline: string[]]> = {
  en: [
    ['not now', 'not this week'],
    ["i don't want this", "i don't want it", "don't offer this again"],
  ],
  'pt-BR': [
    ['agora não', 'não agora', 'esta semana não', 'não quero agora'],
    ['não quero', 'não quero isso', 'não me ofereça de novo'],
  ],
  'pt-PT': [
    ['agora não', 'não agora', 'esta semana não'],
    ['não quero', 'não quero isto', 'não me voltes a sugerir isto'],
  ],
  es: [
    ['ahora no', 'esta semana no'],
    ['no quiero', 'no quiero esto', 'no me lo vuelvas a sugerir'],
  ],
  'es-AR': [
    ['ahora no', 'esta semana no'],
    ['no quiero', 'no quiero esto', 'no me lo vuelvas a sugerir'],
  ],
  fr: [
    ['pas maintenant', 'pas cette semaine'],
    ["je n'en veux pas", 'ne me le propose plus'],
  ],
  it: [
    ['non ora', 'non questa settimana'],
    ['non lo voglio', 'non propormelo più'],
  ],
  de: [
    ['jetzt nicht', 'diese woche nicht'],
    ['das möchte ich nicht', 'schlag mir das nicht mehr vor'],
  ],
  pl: [
    ['nie teraz', 'nie w tym tygodniu'],
    ['nie chcę tego', 'nie proponuj mi tego więcej'],
  ],
  ru: [
    ['не сейчас', 'не на этой неделе'],
    ['я не хочу этого', 'больше не предлагай мне это'],
  ],
  uk: [
    ['не зараз', 'не цього тижня'],
    ['я цього не хочу', 'більше не пропонуй мені це'],
  ],
  hi: [
    ['अभी नहीं', 'इस हफ़्ते नहीं'],
    ['मुझे यह नहीं चाहिए', 'मुझे यह फिर मत सुझाना'],
  ],
  bn: [
    ['এখন নয়', 'এই সপ্তাহে নয়'],
    ['আমি এটা চাই না', 'আমাকে এটা আর প্রস্তাব কোরো না'],
  ],
  ur: [
    ['ابھی نہیں', 'اس ہفتے نہیں'],
    ['مجھے یہ نہیں چاہیے', 'مجھے دوبارہ یہ تجویز نہ دیں'],
  ],
  gn: [
    ['koʼág̃a nahániri', 'ko arapokõindýpe nahániri'],
    ['ndaipotái kóva', 'ani reikuaveʼẽ jey chéve'],
  ],
  id: [
    ['jangan sekarang', 'jangan minggu ini'],
    ['saya tidak mau ini', 'jangan tawarkan ini lagi'],
  ],
  ja: [
    ['今はいいです', '今週は結構です'],
    ['これはいりません', 'もう提案しないでください'],
  ],
  ko: [
    ['지금은 됐어요', '이번 주는 됐어요'],
    ['이건 원하지 않아요', '다시는 제안하지 마세요'],
  ],
  th: [
    ['ยังไม่ใช่ตอนนี้', 'สัปดาห์นี้ยังไม่เอา'],
    ['ฉันไม่ต้องการสิ่งนี้', 'ไม่ต้องแนะนำเรื่องนี้อีก'],
  ],
  'zh-Hans': [
    ['现在不用', '这周不用'],
    ['我不想要这个', '以后不要再推荐这个'],
  ],
  'zh-Hant': [
    ['現在不用', '這週不用'],
    ['我不想要這個', '以後不要再推薦這個'],
  ],
}

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/[.。!！]$/u, '')
}

export function noticeReplyIntent(
  text: string,
  language: SupportedLanguage,
): 'postpone' | 'decline' | 'unclear' {
  const [postpone, decline] = answers[language]
  const words = normalize(text)

  if (postpone.some((phrase) => normalize(phrase) === words)) return 'postpone'
  if (decline.some((phrase) => normalize(phrase) === words)) return 'decline'

  return 'unclear'
}
