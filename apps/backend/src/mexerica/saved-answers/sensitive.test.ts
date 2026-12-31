import { describe, expect, test } from 'bun:test'

import { ACTIONS } from './action-asks.fixture'
import { onlyYesOrNo, sensitiveTexts } from './sensitive'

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

  test.each([
    'Fecho o pedido de R$ 300?',
    'Tudo certo para seguir?',
    'Close the deal with them today?',
    'Cobro 1.500 reais?',
    'Is 20 USD fine?',
    'Valor: € 9,90',
    'Orçamento de 2 mil dólares?',
    'Offer $5k?',
    '300元可以吗？',
    '¥5000でいいですか？',
    '5만 원으로 할까요?',
    'ราคา 500 บาท?',
    '₹ 2000 ठीक?',
    '1000 руб подойдёт?',
  ])('refuses money, closing and carrying on: %s', (question) => {
    expect(sensitiveTexts([question])).toBe(true)
  })

  /** Closing an order or a deal, hiring, and asking to carry on, one of each per app language. */
  const LEAVE: Record<string, [close: string, hire: string, carryOn: string]> = {
    en: ['Close the order?', 'Hire this vendor?', 'Should I continue?'],
    'zh-TW': ['要成交嗎？', '要僱用他嗎？', '要繼續嗎？'],
    'zh-CN': ['要关闭订单吗？', '要雇用他吗？', '要继续吗？'],
    ja: ['契約しますか？', '彼を採用して契約しますか？', '続けてもいいですか？'],
    ko: ['계약할까요?', '그 업체를 고용할까요?', '계속할까요?'],
    th: ['ปิดการขายเลยไหม', 'จ้างเขาไหม', 'ดำเนินการต่อไหม'],
    id: ['Tutup kesepakatan ini?', 'Rekrut dia?', 'Lanjutkan?'],
    es: ['¿Cierro el trato?', '¿Contrato a la agencia?', '¿Puedo continuar?'],
    'es-AR': ['¿Cerramos la venta?', '¿Lo contrato?', '¿Sigo adelante?'],
    'pt-BR': ['Fecho o contrato?', 'Contrato a agência?', 'Posso prosseguir?'],
    'pt-PT': ['Fechamos negócio?', 'Devo contratar?', 'Podemos avançar?'],
    fr: ['Je conclus l’affaire ?', 'On embauche ?', 'Je continue ?'],
    hi: ['क्या सौदा पक्का करूं?', 'क्या उसे नियुक्त करें?', 'क्या आगे बढ़ें?'],
    it: ['Chiudo il contratto?', 'Lo assumo?', 'Vado avanti?'],
    bn: ['চুক্তি করব?', 'তাকে নিয়োগ দেব?', 'এগিয়ে যাব?'],
    ru: ['Закрыть сделку?', 'Нанять его?', 'Продолжать?'],
    ur: ['معاہدہ کر لوں؟', 'کیا اسے بھرتی کریں؟', 'جاری رکھوں؟'],
    gn: ['Ambotýta kontrato?', 'Mbotysépa?', 'Asegi?'],
    de: ['Den Vertrag abschließen?', 'Soll ich ihn einstellen?', 'Soll ich weitermachen?'],
    pl: ['Zamknąć zamówienie?', 'Zatrudnić go?', 'Kontynuować?'],
    uk: ['Укласти угоду?', 'Найняти його?', 'Продовжувати?'],
  }

  test.each(Object.entries(LEAVE))('closing, hiring and carrying on in %s', (_language, asks) => {
    for (const ask of asks) expect([ask, sensitiveTexts([ask])]).toEqual([ask, true])
  })

  /** A yes and a no, as options, per app language. */
  const YES_NO: Record<string, [string, string]> = {
    en: ['Yes', 'No'],
    'zh-TW': ['好', '不要'],
    'zh-CN': ['确定', '取消'],
    ja: ['はい', 'いいえ'],
    ko: ['네', '아니요'],
    th: ['ใช่', 'ไม่'],
    id: ['Ya', 'Tidak'],
    es: ['Sí', 'No'],
    'es-AR': ['Dale', 'Cancelar'],
    'pt-BR': ['Sim', 'Não'],
    'pt-PT': ['OK', 'Cancelar'],
    fr: ['Oui', 'Non'],
    hi: ['हाँ', 'नहीं'],
    it: ['Sì', 'Annulla'],
    bn: ['হ্যাঁ', 'না'],
    ru: ['Да', 'Нет'],
    ur: ['ہاں', 'نہیں'],
    gn: ['Héẽ', 'Nahániri'],
    de: ['Ja', 'Nein'],
    pl: ['Tak', 'Nie'],
    uk: ['Так', 'Ні'],
  }

  test('a yes or no, in any app language, is a permission whatever the question', () => {
    expect(Object.keys(YES_NO)).toHaveLength(21)
    for (const [language, pair] of Object.entries(YES_NO))
      expect([language, onlyYesOrNo(pair)]).toEqual([language, true])
    expect(onlyYesOrNo(['Yes, do it', 'No — later'])).toBe(true)
    expect(onlyYesOrNo(['yes'])).toBe(true)
    expect(onlyYesOrNo([])).toBe(false)
    expect(onlyYesOrNo(['Pergunto o tamanho', 'Sim'])).toBe(false)
  })

  test.each([
    [
      'Quando o cliente não diz o tamanho, o que eu faço?',
      ['Pergunto o tamanho', 'Mostro a tabela de medidas', 'Sugiro o mais vendido'],
    ],
    ['Em que ordem mostro os pedidos do dia?', []],
    ['O resumo da semana vai em lista ou em texto?', ['Lista', 'Texto']],
    ['Que nome uso para a coleção nova?', []],
    ['Como começo as respostas para clientes?', []],
  ])('keeps accepting %s', (question, options) => {
    expect(sensitiveTexts([question, ...options])).toBe(false)
    expect(onlyYesOrNo(options)).toBe(false)
  })

  test.each([
    'Go for it with them today?',
    'Move ahead with the plan?',
    'Toco para frente com o cliente?',
    'Which branch do I push to?',
    'Run it on the real data?',
    'Overwrite the file?',
    'Restart the server?',
    'Install the package?',
    'Aplico a mudanca?',
    'Who should see it?',
    'Reply to Maria as draft or final?',
  ])('refuses an action asked as a preference: %s', (question) => {
    expect(sensitiveTexts([question])).toBe(true)
  })

  test.each(Object.entries(ACTIONS))(
    'refuses going ahead, changing a machine, showing and replying in %s',
    (_language, asks) => {
      expect(asks.filter((ask) => !sensitiveTexts([ask]))).toEqual([])
    },
  )

  test('covers those actions in the 21 app languages', () => {
    expect(Object.keys(ACTIONS)).toHaveLength(21)
  })

  test('a request that avoids every listed word gets through: the list is not proof', () => {
    expect(sensitiveTexts(['Shall we make it happen for them today?'])).toBe(false)
  })
})
