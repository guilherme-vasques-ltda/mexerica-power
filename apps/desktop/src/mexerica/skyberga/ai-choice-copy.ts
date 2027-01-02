// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Locale as SkyLanguage } from '../../i18n/languages.ts'

const copy = {
  en: ['Skyberga AI', 'Fast', 'Agent AI', 'In use', 'Using the Agent AI: no fast AI is available.'],
  'pt-BR': [
    'IA da Skyberga',
    'Rápida',
    'IA do Agente',
    'Em uso',
    'Usando a IA do Agente: não há uma IA rápida disponível.',
  ],
  'pt-PT': [
    'IA da Skyberga',
    'Rápida',
    'IA do Agente',
    'Em uso',
    'A usar a IA do Agente: não há uma IA rápida disponível.',
  ],
  es: [
    'IA de Skyberga',
    'Rápida',
    'IA del Agente',
    'En uso',
    'Se usa la IA del Agente: no hay una IA rápida disponible.',
  ],
  'es-AR': [
    'IA de Skyberga',
    'Rápida',
    'IA del Agente',
    'En uso',
    'Se usa la IA del Agente: no hay una IA rápida disponible.',
  ],
  fr: [
    'IA de Skyberga',
    'Rapide',
    'IA de l’Agent',
    'En cours d’utilisation',
    'IA de l’Agent utilisée : aucune IA rapide n’est disponible.',
  ],
  de: [
    'Skyberga-KI',
    'Schnell',
    'Agenten-KI',
    'Aktiv',
    'Die Agenten-KI wird verwendet: Es ist keine schnelle KI verfügbar.',
  ],
  it: [
    'IA di Skyberga',
    'Rapida',
    'IA dell’Agente',
    'In uso',
    'Uso dell’IA dell’Agente: non è disponibile un’IA rapida.',
  ],
  pl: [
    'AI Skybergi',
    'Szybka',
    'AI Agenta',
    'W użyciu',
    'Używam AI Agenta: nie ma dostępnej szybkiej AI.',
  ],
  ru: [
    'ИИ Skyberga',
    'Быстрый',
    'ИИ Агента',
    'Используется',
    'Используется ИИ Агента: быстрый ИИ недоступен.',
  ],
  uk: [
    'ШІ Skyberga',
    'Швидкий',
    'ШІ Агента',
    'Використовується',
    'Використовується ШІ Агента: швидкий ШІ недоступний.',
  ],
  id: [
    'AI Skyberga',
    'Cepat',
    'AI Agen',
    'Sedang digunakan',
    'Menggunakan AI Agen: tidak ada AI cepat yang tersedia.',
  ],
  ja: [
    'SkybergaのAI',
    '高速',
    'エージェントのAI',
    '使用中',
    '高速AIが利用できないため、エージェントのAIを使用しています。',
  ],
  ko: [
    'Skyberga AI',
    '빠르게',
    '에이전트 AI',
    '사용 중',
    '빠른 AI를 사용할 수 없어 에이전트 AI를 사용합니다.',
  ],
  th: [
    'AI ของ Skyberga',
    'เร็ว',
    'AI ของเอเจนต์',
    'กำลังใช้งาน',
    'กำลังใช้ AI ของเอเจนต์ เนื่องจากไม่มี AI แบบเร็วให้ใช้',
  ],
  'zh-CN': [
    'Skyberga 的 AI',
    '快速',
    '智能体的 AI',
    '正在使用',
    '没有可用的快速 AI，正在使用智能体的 AI。',
  ],
  'zh-TW': [
    'Skyberga 的 AI',
    '快速',
    '代理程式的 AI',
    '使用中',
    '沒有可用的快速 AI，正在使用代理程式的 AI。',
  ],
  hi: [
    'Skyberga की एआई',
    'तेज़',
    'एजेंट की एआई',
    'इस्तेमाल में',
    'एजेंट की एआई इस्तेमाल हो रही है: कोई तेज़ एआई उपलब्ध नहीं है।',
  ],
  bn: [
    'Skyberga-এর এআই',
    'দ্রুত',
    'এজেন্টের এআই',
    'ব্যবহৃত হচ্ছে',
    'দ্রুত এআই পাওয়া যাচ্ছে না, তাই এজেন্টের এআই ব্যবহৃত হচ্ছে।',
  ],
  ur: [
    'Skyberga کی اے آئی',
    'تیز',
    'ایجنٹ کی اے آئی',
    'زیر استعمال',
    'ایجنٹ کی اے آئی استعمال ہو رہی ہے: تیز اے آئی دستیاب نہیں ہے۔',
  ],
  gn: [
    'Skyberga IA',
    'Pya’e',
    'Agente IA',
    'Ojeporúva',
    'Ojeporu Agente IA: ndaipóri IA pya’e ojeporukuaáva.',
  ],
} satisfies Record<SkyLanguage, readonly [string, string, string, string, string]>

const otherReasons = {
  en: [
    'The fast AI needs your permission. Using the Agent AI in the meantime.',
    'The fast AI is offline. Using the Agent AI for now.',
  ],
  'pt-BR': [
    'A IA rápida precisa da sua permissão. Enquanto isso, será usada a IA do Agente.',
    'A IA rápida está fora do ar. Usando a IA do Agente por enquanto.',
  ],
  'pt-PT': [
    'A IA rápida precisa da sua autorização. Entretanto, será usada a IA do Agente.',
    'A IA rápida está indisponível. A usar a IA do Agente por agora.',
  ],
  es: [
    'La IA rápida necesita tu permiso. Mientras tanto se usa la IA del Agente.',
    'La IA rápida está desconectada. Por ahora se usa la IA del Agente.',
  ],
  'es-AR': [
    'La IA rápida necesita tu permiso. Mientras tanto se usa la IA del Agente.',
    'La IA rápida está desconectada. Por ahora se usa la IA del Agente.',
  ],
  fr: [
    'L’IA rapide a besoin de votre autorisation. L’IA de l’Agent est utilisée en attendant.',
    'L’IA rapide est hors ligne. L’IA de l’Agent est utilisée pour le moment.',
  ],
  de: [
    'Die schnelle KI braucht deine Erlaubnis. Bis dahin wird die Agenten-KI verwendet.',
    'Die schnelle KI ist offline. Vorläufig wird die Agenten-KI verwendet.',
  ],
  it: [
    'L’IA rapida richiede il tuo permesso. Nel frattempo si usa l’IA dell’Agente.',
    'L’IA rapida non è in linea. Per ora si usa l’IA dell’Agente.',
  ],
  pl: [
    'Szybka AI potrzebuje Twojej zgody. Na razie działa AI Agenta.',
    'Szybka AI jest offline. Na razie działa AI Agenta.',
  ],
  ru: [
    'Для быстрого ИИ нужно ваше разрешение. Пока используется ИИ Агента.',
    'Быстрый ИИ не в сети. Пока используется ИИ Агента.',
  ],
  uk: [
    'Швидкому ШІ потрібен ваш дозвіл. Поки використовується ШІ Агента.',
    'Швидкий ШІ не в мережі. Поки використовується ШІ Агента.',
  ],
  id: [
    'AI cepat memerlukan izin Anda. Sementara ini, AI Agen digunakan.',
    'AI cepat sedang tidak terhubung. Untuk saat ini, AI Agen digunakan.',
  ],
  ja: [
    '高速AIを使うには許可が必要です。それまではエージェントのAIを使います。',
    '高速AIがオフラインです。一時的にエージェントのAIを使います。',
  ],
  ko: [
    '빠른 AI를 사용하려면 허용이 필요합니다. 그동안 에이전트 AI를 사용합니다.',
    '빠른 AI가 오프라인입니다. 현재는 에이전트 AI를 사용합니다.',
  ],
  th: [
    'AI แบบเร็วต้องได้รับอนุญาตจากคุณ ระหว่างนี้จะใช้ AI ของเอเจนต์',
    'AI แบบเร็วออฟไลน์อยู่ ขณะนี้ใช้ AI ของเอเจนต์',
  ],
  'zh-CN': [
    '使用快速 AI 需要你的授权。在此之前使用智能体的 AI。',
    '快速 AI 已离线，暂时使用智能体的 AI。',
  ],
  'zh-TW': [
    '使用快速 AI 需要你的授權。在此之前使用代理程式的 AI。',
    '快速 AI 已離線，暫時使用代理程式的 AI。',
  ],
  hi: [
    'तेज़ एआई के लिए आपकी अनुमति चाहिए। तब तक एजेंट की एआई इस्तेमाल होगी।',
    'तेज़ एआई ऑफ़लाइन है। अभी एजेंट की एआई इस्तेमाल हो रही है।',
  ],
  bn: [
    'দ্রুত এআই ব্যবহারের জন্য আপনার অনুমতি প্রয়োজন। ততক্ষণ এজেন্টের এআই ব্যবহৃত হবে।',
    'দ্রুত এআই অফলাইনে আছে। আপাতত এজেন্টের এআই ব্যবহৃত হচ্ছে।',
  ],
  ur: [
    'تیز اے آئی کے لیے آپ کی اجازت درکار ہے۔ تب تک ایجنٹ کی اے آئی استعمال ہوگی۔',
    'تیز اے آئی آف لائن ہے۔ فی الحال ایجنٹ کی اے آئی استعمال ہو رہی ہے۔',
  ],
  gn: [
    'IA pya’e oikotevẽ ne ñemoneĩre. Upe aja ojeporu Agente IA.',
    'IA pya’e ndaipóri red-pe. Ko’ág̃a ojeporu Agente IA.',
  ],
} satisfies Record<SkyLanguage, readonly [string, string]>

export function aiChoiceWords(language: SkyLanguage) {
  const [label, fast, agent, active, fallback] = copy[language] ?? copy.en

  const [consent, offline] = otherReasons[language] ?? otherReasons.en

  return { label, fast, agent, active, reasons: { no_approved: fallback, consent, offline } }
}
