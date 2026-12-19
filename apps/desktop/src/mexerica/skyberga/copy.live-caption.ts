import type { Locale } from '../../i18n/languages.ts'

// The caption lines of Live mode: what Live heard, what it answered and what it is doing.
export const LIVE_CAPTION_PT_BR = {
  'You|caption': 'Você',
  'Skyberga|caption': 'Skyberga',
  'Now|caption': 'Agora',
  'What Live heard, said and is doing': 'O que o Live ouviu, disse e está fazendo',
} as const

export type LiveCaptionKey = keyof typeof LIVE_CAPTION_PT_BR

export const LIVE_CAPTION_LOCALES: Record<Exclude<Locale, 'en'>, Record<LiveCaptionKey, string>> = {
  'pt-BR': LIVE_CAPTION_PT_BR,
  es: {
    'You|caption': 'Tú',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': 'Ahora',
    'What Live heard, said and is doing': 'Lo que Live oyó, dijo y está haciendo',
  },
  fr: {
    'You|caption': 'Vous',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': 'En cours',
    'What Live heard, said and is doing': 'Ce que Live a entendu, dit et est en train de faire',
  },
  'zh-TW': {
    'You|caption': '你',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': '正在',
    'What Live heard, said and is doing': 'Live 聽到、說出和正在做的事',
  },
  'zh-CN': {
    'You|caption': '你',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': '正在',
    'What Live heard, said and is doing': 'Live 听到、说出和正在做的事',
  },
  ja: {
    'You|caption': 'あなた',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': '実行中',
    'What Live heard, said and is doing': 'Live が聞いた内容、話した内容、実行中の操作',
  },
  ko: {
    'You|caption': '나',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': '진행 중',
    'What Live heard, said and is doing': 'Live가 들은 말, 한 말, 하고 있는 일',
  },
  th: {
    'You|caption': 'คุณ',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': 'กำลังทำ',
    'What Live heard, said and is doing': 'สิ่งที่ Live ได้ยิน พูด และกำลังทำ',
  },
  id: {
    'You|caption': 'Anda',
    'Skyberga|caption': 'Skyberga',
    'Now|caption': 'Sekarang',
    'What Live heard, said and is doing': 'Yang didengar, diucapkan, dan sedang dilakukan Live',
  },
}
