import type { SupportedLanguage } from '../error-copy'

/** The card's question when a step asked again would do outside what it may already have done. */
export const AGAIN: Record<SupportedLanguage, string> = {
  en: 'The Agent may already have done this before it stopped. Do it again?',
  'pt-BR': 'O Agente pode já ter feito isto antes de parar. Fazer de novo?',
  'pt-PT': 'O Agente pode já ter feito isto antes de parar. Fazer de novo?',
  es: 'Es posible que el Agente ya haya hecho esto antes de detenerse. ¿Hacerlo de nuevo?',
  'es-AR': 'Es posible que el Agente ya haya hecho esto antes de detenerse. ¿Hacerlo de nuevo?',
  fr: 'L’Agent a peut-être déjà fait cela avant de s’arrêter. Le refaire ?',
  it: 'L’Agente potrebbe averlo già fatto prima di fermarsi. Farlo di nuovo?',
  de: 'Der Agent hat das vielleicht schon getan, bevor er stehen blieb. Noch einmal ausführen?',
  pl: 'Agent mógł już to zrobić, zanim się zatrzymał. Zrobić to ponownie?',
  ru: 'Возможно, Агент уже сделал это до остановки. Сделать ещё раз?',
  uk: 'Можливо, Агент уже зробив це до зупинки. Зробити ще раз?',
  hi: 'हो सकता है कि रुकने से पहले एजेंट यह कर चुका हो। फिर से करें?',
  bn: 'থেমে যাওয়ার আগে এজেন্ট হয়তো এটি করে ফেলেছে। আবার করবেন?',
  ur: 'ممکن ہے ایجنٹ رکنے سے پہلے یہ کر چکا ہو۔ دوبارہ کریں؟',
  gn: 'Ikatu Agente ojapóma ko mba’e opyta mboyve. Ojapo jey piko?',
  id: 'Agen mungkin sudah melakukan ini sebelum berhenti. Lakukan lagi?',
  ja: 'エージェントは停止する前に、すでにこれを行った可能性があります。もう一度行いますか？',
  ko: '에이전트가 멈추기 전에 이미 이 작업을 했을 수 있습니다. 다시 할까요?',
  th: 'เอเจนต์อาจทำสิ่งนี้ไปแล้วก่อนที่จะหยุด ทำอีกครั้งไหม',
  'zh-Hans': '智能体在停止之前可能已经做过这件事。要再做一次吗？',
  'zh-Hant': '智慧體在停止之前可能已經做過這件事。要再做一次嗎？',
}
