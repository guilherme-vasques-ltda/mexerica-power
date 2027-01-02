// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { SkyLanguage } from './copy.ts'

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

export function aiChoiceWords(language: SkyLanguage) {
  const [label, fast, agent, active, fallback] = copy[language] ?? copy.en

  return { label, fast, agent, active, fallback }
}
