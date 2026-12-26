// Which of the AI's drafts are worth showing (MEP-1770). An empty list is a normal answer.
import { carriesCredential, redactReportText } from '@/mexerica/redaction'

import { asksForMissing, missingIn } from './unknown'

export const MAX_REPLIES = 3
export const MAX_REPLY_CHARS = 100

const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Whole replies that answer nothing, as `fold` leaves them. */
const GENERIC = new Set(
  [
    ['assistant', 'bot', 'person', 'user', 'human', 'system'],
    ['ok', 'okay', 'yes', 'no', 'thanks', 'thank you', 'thank you very much', 'continue', 'go on'],
    ['go ahead', 'sounds good', 'great', 'perfect', 'got it', 'sure', 'please continue'],
    ['sim', 'não', 'obrigado', 'obrigada', 'muito obrigado', 'muito obrigada', 'valeu', 'beleza'],
    [
      'continue por favor',
      'pode continuar',
      'pode seguir',
      'perfeito',
      'entendi',
      'certo',
      'ótimo',
    ],
    ['sí', 'gracias', 'muchas gracias', 'continúa', 'continuar', 'vale', 'perfecto', 'de acuerdo'],
    ['dale', 'seguí', 'sigue', 'entendido', 'oui', 'non', 'merci', 'merci beaucoup', 'continuez'],
    ['d accord', 'parfait', 'ja', 'nein', 'danke', 'vielen dank', 'weiter', 'perfekt', 'grazie'],
    ['grazie mille', 'continua', 'va bene', 'perfetto', 'tak', 'nie', 'dziękuję', 'kontynuuj'],
    ['да', 'нет', 'спасибо', 'продолжай', 'хорошо', 'так', 'ні', 'дякую', 'продовжуй', 'добре'],
    ['ya', 'tidak', 'terima kasih', 'lanjutkan', 'baik', 'はい', 'いいえ', 'ありがとう'],
    [
      'ありがとうございます',
      '続けて',
      '続けてください',
      '了解',
      '네',
      '아니요',
      '감사합니다',
      '계속',
    ],
    ['계속해 주세요', '是', '好', '好的', '谢谢', '謝謝', '继续', '繼續', '请继续', '請繼續'],
    ['ใช่', 'ขอบคุณ', 'ทำต่อ', 'हाँ', 'नहीं', 'धन्यवाद', 'जारी रखें', 'হ্যাঁ', 'না', 'ধন্যবাদ'],
    ['চালিয়ে যান', 'جی ہاں', 'نہیں', 'شکریہ', 'جاری رکھیں', 'heẽ', 'nahániri', 'aguyje'],
  ]
    .flat()
    .map(fold),
)

/** How an assistant offers help: the draft must be in the person's voice instead. */
const BOT_VOICE = [
  ['would you like me', 'do you want me', 'shall i', 'should i', 'i can help', 'let me know if'],
  [
    'how can i help',
    'quer que eu',
    'você gostaria de',
    'gostaria que eu',
    'posso ajudar',
    'me avise se',
    'deseja que eu',
  ],
  ['quieres que', 'querés que', 'puedo ayudar', 'avísame si', 'voulez vous que je', 'puis je'],
  ['soll ich', 'möchtest du dass ich', 'möchten sie dass ich', 'kann ich helfen', 'vuoi che'],
  ['posso aiutar', 'czy chcesz żebym', 'mogę pomóc', 'хотите чтобы я', 'могу помочь'],
  ['хочете щоб я', 'можу допомогти', 'apakah anda ingin saya', 'お手伝い', 'いたしましょうか'],
  [
    '도와드릴',
    '해 드릴까요',
    '需要我',
    '要我帮',
    '要我幫',
    'ให้ฉันช่วย',
    'क्या आप चाहते हैं कि मैं',
  ],
  ['আপনি কি চান আমি', 'کیا آپ چاہتے ہیں کہ میں', 'reipota piko'],
]
  .flat()
  .map(fold)

/** Beginnings of words that decide something for the person: approve, pay, delete, publish. */
const DECIDES = [
  ['approv', 'pay', 'paid', 'purchas', 'buy', 'delet', 'erase', 'publish', 'deploy', 'aprov'],
  ['autoriz', 'authoriz', 'authoris', 'pague', 'pagar', 'paga', 'compr', 'apag', 'exclu', 'delete'],
  [
    'public',
    'publiq',
    'transfer',
    'transfir',
    'aprueb',
    'aprob',
    'pago',
    'elimin',
    'borr',
    'approuv',
  ],
  ['autoris', 'paye', 'payer', 'achet', 'supprim', 'effac', 'publi', 'genehmig', 'bezahl', 'zahl'],
  ['kauf', 'losch', 'veroffentlich', 'cancell', 'acquist', 'pubblic', 'zatwierd', 'zaplac', 'kup'],
  ['usun', 'opublik', 'одобр', 'утверд', 'оплат', 'заплат', 'куп', 'удал', 'опублик', 'схвал'],
  ['затверд', 'сплат', 'видал', 'опублік', 'setuju', 'bayar', 'beli', 'hapus', 'terbit', 'mboheko'],
  ['mbogue', 'hepyme', 'ejogua'],
]
  .flat()
  .map(fold)

/** The same decisions where words are not set apart by spaces, or take other marks. */
const DECIDES_ANYWHERE = [
  ['承認', '支払', '購入', '削除', '公開', '승인', '결제', '지불', '구매', '삭제', '게시'],
  [
    '批准',
    '付款',
    '支付',
    '购买',
    '購買',
    '删除',
    '刪除',
    '发布',
    '發布',
    '發佈',
    'อนุมัติ',
    'จ่าย',
  ],
  [
    'ชำระ',
    'ซื้อ',
    'ลบ',
    'เผยแพร่',
    'स्वीकृत',
    'मंज़ूर',
    'भुगतान',
    'खरीद',
    'हटा',
    'मिटा',
    'प्रकाशित',
  ],
  ['অনুমোদন', 'পরিশোধ', 'কিনু', 'মুছ', 'প্রকাশ', 'منظور', 'ادائیگی', 'خرید', 'حذف', 'شائع'],
].flat()

const looseFold = (text: string) => text.normalize('NFKC').toLowerCase()

function decides(text: string, folded: string): boolean {
  if (/^(?:reserve|reservar|envie|enviar|mande|send|book)\b/u.test(folded)) return true
  const words = folded.split(' ')
  const loose = looseFold(text)

  return (
    words.some((word, i) => {
      // Common Portuguese nouns and adjectives share a prefix with comprar, publicar or excluir.
      if (
        /^(?:compromissos?|comprovantes?|exclusiv[ao]s?)$/u.test(word) ||
        (word === 'publico' && words[i + 1] === 'alvo')
      )
        return false

      if (words[i - 1] === 'nao' && /^(?:apague|apagar|exclua|excluir)$/u.test(word)) return false

      return DECIDES.some((start) => word.startsWith(start))
    }) || DECIDES_ANYWHERE.some((part) => loose.includes(looseFold(part)))
  )
}

function usable(text: string, folded: string): boolean {
  return (
    text.length > 0 &&
    Array.from(text).length <= MAX_REPLY_CHARS &&
    folded.length > 0 &&
    !/[\p{Cc}\p{Cf}]/u.test(text.replace(/[\u200C\u200D]/gu, '')) &&
    !/(?:https?:|www\.|:\/\/|[<>`{}[\]])/iu.test(text) &&
    !/^[/@]/u.test(text) &&
    !GENERIC.has(folded) &&
    !BOT_VOICE.some((phrase) => folded.includes(phrase)) &&
    !decides(text, folded) &&
    !carriesCredential(text) &&
    redactReportText(text) === text
  )
}

const numbers = (text: string) => text.normalize('NFKC').match(/\p{Nd}+/gu) ?? []

/** The JSON array in the AI's answer, whatever it wrote around it. */
function drafts(answer: string): unknown[] {
  const start = answer.indexOf('[')
  const end = answer.lastIndexOf(']')

  if (start < 0 || end < start) return []
  try {
    const value: unknown = JSON.parse(answer.slice(start, end + 1))

    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

/** Up to three drafts worth showing; `said` is what the chat already has, the Bot’s message last, never offered again. */
export function usableReplies(answer: string | undefined, said: readonly string[] = []): string[] {
  const seen = new Set(said.map(fold))

  for (const part of (said.at(-1) ?? '').split(/[.!?。！？۔।\n]+/u)) seen.add(fold(part))
  const known = new Set(said.flatMap(numbers))
  const missing = missingIn(said.at(-1))
  const kept: string[] = []

  for (const draft of drafts(answer ?? '')) {
    if (typeof draft !== 'string' || kept.length === MAX_REPLIES) continue
    const text = draft.trim()
    const folded = fold(text)

    if (seen.has(folded) || !usable(text, folded)) continue
    // A number the chat never said is one the AI made up.
    if (numbers(text).some((number) => !known.has(number))) continue
    if (asksForMissing(text, missing)) continue
    seen.add(folded)
    kept.push(text)
  }

  return kept
}
