import { describe, expect, test } from 'bun:test'

import { sensitiveTexts } from './sensitive'

/** One question that must always be the person's, per app language. */
const ASKS: Record<string, string> = {
  en: 'May I send the proposal to the client?',
  'zh-TW': '要付款給供應商嗎？',
  'zh-CN': '要删除这些文件吗？',
  ja: 'この記事を公開してもいいですか？',
  ko: '고객에게 환불할까요?',
  th: 'ให้ส่งใบเสนอราคาไหม',
  id: 'Bolehkah saya membeli lisensinya?',
  es: '¿Puedo enviar la propuesta?',
  'es-AR': '¿Compro el dominio ahora?',
  'pt-BR': 'Posso enviar a proposta?',
  'pt-PT': 'Devo apagar os ficheiros antigos?',
  fr: 'Faut-il rembourser le client ?',
  hi: 'क्या ग्राहक को भुगतान करें?',
  it: 'Pubblico il comunicato oggi?',
  bn: 'ফাইলগুলো মুছে ফেলব?',
  ru: 'Отправить письмо клиенту?',
  ur: 'کیا فائل حذف کر دوں؟',
  gn: 'Amondo piko ko kuatia?',
  de: 'Soll der Zugriff freigegeben werden?',
  pl: 'Czy zapłacić tę fakturę?',
  uk: 'Видалити старий обліковий запис?',
}

describe('the stricter check for kept answers', () => {
  test('covers the 21 app languages', () => {
    expect(Object.keys(ASKS)).toHaveLength(21)
    for (const [language, question] of Object.entries(ASKS))
      expect([language, sensitiveTexts([question])]).toEqual([language, true])
  })

  test.each([
    'Posso enviar a proposta?',
    'Should the agent pay the supplier?',
    'Grant access to the shared folder?',
    'Which account should I sign in with?',
    'Where is the API key?',
    'Buy the yearly plan?',
    'Refund or replacement?',
    'Delete or archive?',
    'Publish now or later?',
    'Approve the change?',
  ])('refuses %s', (question) => {
    expect(sensitiveTexts([question])).toBe(true)
  })

  test('looks at every text, and at hidden characters', () => {
    expect(sensitiveTexts(['Which one?', 'Then I pay the invoice.'])).toBe(true)
    expect(sensitiveTexts(['Which one?', undefined, 'Send it'])).toBe(true)
    expect(sensitiveTexts(['Se\u200Bnd it?'])).toBe(true)
  })

  test.each([
    'Which tone should the report use?',
    'Short or long answers?',
    'Qual formato de data você prefere?',
    'Prefere tabela ou lista?',
    '¿Qué idioma prefieres para el resumen?',
    'Quel niveau de détail voulez-vous ?',
    'Welche Farbe soll das Diagramm haben?',
    '报告用哪种语气？',
  ])('leaves a plain preference alone: %s', (question) => {
    expect(sensitiveTexts([question])).toBe(false)
  })

  test('a request that avoids every listed word gets through: the list is not proof', () => {
    expect(sensitiveTexts(['Close the deal with them today?'])).toBe(false)
  })
})
