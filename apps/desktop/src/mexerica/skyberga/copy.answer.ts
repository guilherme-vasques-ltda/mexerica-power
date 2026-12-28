// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the request card says when an answer was not accepted, in every app locale (English key).
import type { Locale } from '../../i18n/languages.ts'

export const ANSWER_PT_BR = {
  'Your answer did not go through. Try again, or press {keys} first.':
    'A sua resposta não foi aceita. Tente de novo ou aperte {keys} antes.',
} as const

export type AnswerKey = keyof typeof ANSWER_PT_BR

export const ANSWER_LOCALES: Record<Exclude<Locale, 'en'>, Record<AnswerKey, string>> = {
  'pt-BR': ANSWER_PT_BR,
  'pt-PT': {
    'Your answer did not go through. Try again, or press {keys} first.':
      'A sua resposta não foi aceite. Tente novamente ou prima {keys} primeiro.',
  },
  es: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Tu respuesta no se aceptó. Inténtalo de nuevo o pulsa {keys} primero.',
  },
  'es-AR': {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Tu respuesta no se aceptó. Intentá de nuevo o presioná {keys} primero.',
  },
  fr: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Votre réponse n’a pas été prise en compte. Réessayez ou appuyez d’abord sur {keys}.',
  },
  it: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'La tua risposta non è stata accettata. Riprova o premi prima {keys}.',
  },
  de: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Deine Antwort wurde nicht angenommen. Versuche es erneut oder drücke zuerst {keys}.',
  },
  pl: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Twoja odpowiedź nie została przyjęta. Spróbuj ponownie lub najpierw naciśnij {keys}.',
  },
  ru: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Ваш ответ не принят. Попробуйте ещё раз или сначала нажмите {keys}.',
  },
  uk: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Вашу відповідь не прийнято. Спробуйте ще раз або спершу натисніть {keys}.',
  },
  'zh-CN': {
    'Your answer did not go through. Try again, or press {keys} first.':
      '你的回答未被接受。请重试，或先按 {keys}。',
  },
  'zh-TW': {
    'Your answer did not go through. Try again, or press {keys} first.':
      '你的回答未被接受。請再試一次，或先按 {keys}。',
  },
  ja: {
    'Your answer did not go through. Try again, or press {keys} first.':
      '回答は受け付けられませんでした。もう一度試すか、先に {keys} を押してください。',
  },
  ko: {
    'Your answer did not go through. Try again, or press {keys} first.':
      '응답이 접수되지 않았습니다. 다시 시도하거나 먼저 {keys}를 누르세요.',
  },
  th: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'ระบบไม่ได้รับคำตอบของคุณ ลองอีกครั้ง หรือกด {keys} ก่อน',
  },
  id: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Jawaban Anda tidak diterima. Coba lagi, atau tekan {keys} dulu.',
  },
  hi: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'आपका जवाब स्वीकार नहीं हुआ। फिर कोशिश करें या पहले {keys} दबाएँ।',
  },
  bn: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'আপনার উত্তর গৃহীত হয়নি। আবার চেষ্টা করুন, অথবা আগে {keys} চাপুন।',
  },
  ur: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'آپ کا جواب قبول نہیں ہوا۔ دوبارہ کوشش کریں یا پہلے {keys} دبائیں۔',
  },
  gn: {
    'Your answer did not go through. Try again, or press {keys} first.':
      'Ne mbohovái ndojeguerohorýi. Eñeha’ã jey térã eity raẽ {keys}.',
  },
}
