// MEP-2052: what stays on a tool call that a server restart cut, in the person's language.
import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const RESTARTED: Record<SupportedLanguage, string> = {
  en: 'The server restarted before this tool reported back. The reply continues below.',
  'pt-BR':
    'O servidor reiniciou antes de esta ferramenta responder. A resposta continua logo abaixo.',
  'pt-PT':
    'O servidor reiniciou antes de esta ferramenta responder. A resposta continua mais abaixo.',
  es: 'El servidor se reinició antes de que esta herramienta respondiera. La respuesta continúa abajo.',
  'es-AR':
    'El servidor se reinició antes de que esta herramienta respondiera. La respuesta sigue abajo.',
  fr: 'Le serveur a redémarré avant que cet outil ne réponde. La réponse continue ci-dessous.',
  it: 'Il server si è riavviato prima che questo strumento rispondesse. La risposta continua qui sotto.',
  de: 'Der Server wurde neu gestartet, bevor dieses Tool geantwortet hat. Die Antwort geht unten weiter.',
  pl: 'Serwer uruchomił się ponownie, zanim to narzędzie odpowiedziało. Odpowiedź jest kontynuowana poniżej.',
  ru: 'Сервер перезапустился до того, как этот инструмент ответил. Ответ продолжается ниже.',
  uk: 'Сервер перезапустився до того, як цей інструмент відповів. Відповідь продовжується нижче.',
  hi: 'इस टूल का जवाब आने से पहले सर्वर फिर से शुरू हो गया। जवाब नीचे जारी है।',
  bn: 'এই টুল সাড়া দেওয়ার আগেই সার্ভার আবার চালু হয়েছে। উত্তর নিচে চলছে।',
  ur: 'اس ٹول کے جواب دینے سے پہلے سرور دوبارہ شروع ہو گیا۔ جواب نیچے جاری ہے۔',
  gn: 'Servidor oñepyrũ jey ko tembiporu ombohovái mboyve. Ñembohovái oku’e gueteri iguype.',
  id: 'Server dimulai ulang sebelum alat ini merespons. Jawaban berlanjut di bawah.',
  ja: 'このツールが応答する前にサーバーが再起動しました。返信は下に続きます。',
  ko: '이 도구가 응답하기 전에 서버가 다시 시작되었습니다. 답변은 아래에서 이어집니다.',
  th: 'เซิร์ฟเวอร์เริ่มทำงานใหม่ก่อนที่เครื่องมือนี้จะตอบกลับ คำตอบจะต่อด้านล่าง',
  'zh-Hans': '此工具返回结果之前，服务器已重新启动。回复会在下方继续。',
  'zh-Hant': '此工具傳回結果之前，伺服器已重新啟動。回覆會在下方繼續。',
}

const TEXTS = new Set(Object.values(RESTARTED))

export const restartedToolText = (locale: string) => RESTARTED[normalizeLanguage(locale) ?? 'en']

export const isRestartedToolText = (text: string | undefined) =>
  text !== undefined && TEXTS.has(text)
