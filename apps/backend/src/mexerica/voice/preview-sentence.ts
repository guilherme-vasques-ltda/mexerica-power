const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u

/** A language tag the app sent, or English. */
export function callLanguage(value: unknown): string {
  return typeof value === 'string' && value.length <= 35 && LANGUAGE.test(value) ? value : 'en'
}

const sentences: Record<string, string> = {
  en: "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life.",
  bn: 'হ্যালো, আমি Mexerica! আপনার দিন গুছিয়ে নিতে আর আপনার ভাবনাগুলো বাস্তবে রূপ দিতে আমি সাহায্য করব।',
  de: 'Hallo, ich bin Mexerica! Ich helfe dir, deinen Tag zu planen und deine Ideen umzusetzen.',
  'es-ar':
    '¡Hola, soy Mexerica! Estoy acá para ayudarte a organizar tu día y hacer realidad tus ideas.',
  es: '¡Hola, soy Mexerica! Estoy aquí para ayudarte a organizar tu día y hacer realidad tus ideas.',
  fr: 'Bonjour, je suis Mexerica ! Je suis là pour vous aider à organiser votre journée et à concrétiser vos idées.',
  gn: 'Mba’éichapa, che Mexerica! Aipytyvõta ndéve remohenda hag̃ua nde ára ha rejapo hag̃ua umi mba’e repensáva.',
  hi: 'नमस्ते, मैं Mexerica हूँ! मैं आपका दिन व्यवस्थित करने और आपके विचारों को साकार करने में आपकी मदद करने के लिए यहाँ हूँ।',
  id: 'Hai, saya Mexerica! Saya siap membantu Anda mengatur hari dan mewujudkan ide.',
  it: 'Ciao, sono Mexerica! Sono qui per aiutarti a organizzare la giornata e a realizzare le tue idee.',
  ja: 'こんにちは、Mexerica です！一日の予定を整理して、アイデアを形にするお手伝いをします。',
  ko: '안녕하세요, Mexerica입니다! 하루 일정을 정리하고 아이디어를 실현하도록 도와드릴게요.',
  pl: 'Cześć, tu Mexerica! Pomogę Ci zaplanować dzień i zrealizować Twoje pomysły.',
  'pt-br':
    'Oi, sou o Mexerica! Estou aqui para ajudar você a organizar o dia e tirar suas ideias do papel.',
  'pt-pt':
    'Olá, sou o Mexerica! Estou aqui para ajudar a organizar o seu dia e a concretizar as suas ideias.',
  ru: 'Привет, я Mexerica! Помогу вам спланировать день и воплотить идеи в жизнь.',
  th: 'สวัสดี ฉันคือ Mexerica! ฉันจะช่วยคุณวางแผนแต่ละวันและทำให้ไอเดียของคุณเป็นจริง',
  uk: 'Привіт, я Mexerica! Допоможу вам спланувати день і втілити ідеї в життя.',
  ur: 'سلام، میں Mexerica ہوں! میں آپ کا دن منظم کرنے اور آپ کے خیالات کو عملی شکل دینے میں مدد کے لیے حاضر ہوں۔',
  'zh-cn': '你好，我是 Mexerica！我来帮你安排一天的日程，把想法变成现实。',
  'zh-tw': '你好，我是 Mexerica！我來幫你安排一天的行程，把想法化為現實。',
}

export function previewSentence(language: string): string {
  const tag = callLanguage(language).toLowerCase()

  if (tag.startsWith('zh-'))
    return /-(tw|hk|mo|hant)\b/u.test(tag) ? sentences['zh-tw']! : sentences['zh-cn']!
  const base = tag.split('-')[0]!

  if (base === 'pt') return tag === 'pt-pt' ? sentences['pt-pt']! : sentences['pt-br']!
  if (base === 'zh') return sentences['zh-cn']!
  if (Object.hasOwn(sentences, tag)) return sentences[tag]!

  return Object.hasOwn(sentences, base) ? sentences[base]! : sentences.en!
}
