// A question about what the Bot just said it does not know only comes back to the person (MEP-1770).

import { LINE_CHARS } from './prompt'

const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/gu, '')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('’', "'")

/** How a sentence says a detail is missing, without marks and in small letters. */
const MISSING = [
  ['not find', "n't find", 'not found', 'do not know', "don't know", 'do not have', "don't have"],
  ['not sure', 'left blank', 'in blank', 'still open', 'unknown', 'not decided'],
  ['nao encontrei', 'nao achei', 'nao sei', 'nao tenho', 'em branco', 'sem decisao'],
  [
    'falta definir',
    'falta so definir',
    'nao localizei',
    'em aberto',
    'nao consegui encontrar',
    'no encontre',
    'no pude encontrar',
  ],
  ['no se ', 'no tengo', 'en blanco', 'sin definir', 'pas trouve', 'ne sais pas', "n'ai pas"],
  ['en blanc', 'non ho trovato', 'non lo so', 'non so ', 'in bianco', 'da definire'],
  ['nicht gefunden', 'nicht finden', 'weiß nicht', 'leer gelassen', 'nicht bekannt'],
  ['nie znalazl', 'nie wiem', 'nie mam', 'не наш', 'не знаю', 'нет данных'],
  ['не знайш', 'немає даних', 'tidak menemukan', 'tidak tahu', 'belum ada'],
  ['ndajuhui', 'ndaikuaai', 'opyta nandi', '見つかり', 'わかりません', '分かりません', '未定'],
  ['空欄', '찾지 못', '모르', '비워', '没有找到', '没找到', '不知道', '空白'],
  ['沒有找到', '沒找到', 'ไม่พบ', 'ไม่ทราบ', 'ไม่รู้', 'नहीं मिल', 'नहीं पता', 'खाली'],
  ['পাইনি', 'জানি না', 'খালি', 'نہیں مل', 'معلوم نہیں', 'خالی'],
]
  .flat()
  .map(fold)

/** Asking for an idea or an opinion: the Bot can answer that about anything. */
const ADVICE = [
  ['suggest', 'recommend', 'idea', 'suger', 'sugier', 'recom', 'ideia', 'sugger', 'propos'],
  ['conseil', 'consigl', 'vorschl', 'vorschlag', 'empfiehl', 'empfehl', 'propon', 'polec', 'радиш'],
  ['предлож', 'предлаг', 'посовет', 'пропону', 'порад', 'saran', 'rekomend', 'おすすめ', '提案'],
  ['추천', '제안', '建议', '建議', '推荐', '推薦', 'แนะนำ', 'सुझाव', 'পরামর্শ', 'تجویز', 'مشورہ'],
]
  .flat()
  .map(fold)

/** Long enough to look like a subject, yet only holding a sentence together. */
const FILLER = new Set(
  [
    ['what', 'which', 'when', 'where', 'that', 'this', 'with', 'from', 'have', 'does', 'your'],
    ['could', 'would', 'should', 'there', 'they', 'them', 'been', 'about', 'because', 'know'],
    ['qual', 'quais', 'quando', 'onde', 'como', 'para', 'porque', 'esta', 'isso', 'essa', 'esse'],
    ['voce', 'pode', 'mais', 'cual', 'cuales', 'cuando', 'donde', 'este', 'esto', 'puedes'],
    ['quel', 'quelle', 'quels', 'quelles', 'quand', 'dans', 'pour', 'vous', 'avec', 'sont'],
    ['quale', 'quali', 'dove', 'come', 'sono', 'della', 'welche', 'welcher', 'welches', 'wann'],
    ['eine', 'einen', 'nicht', 'habe', 'sind', 'ktory', 'ktora', 'ktore', 'kiedy', 'jest'],
    ['какой', 'какая', 'какие', 'когда', 'який', 'яка', 'коли', 'yang', 'untuk', 'dengan', 'mana'],
  ].flat(),
)

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

function subjects(text: string): Set<string> {
  const words = [...segmenter.segment(fold(text))].filter((part) => part.isWordLike)

  return new Set(
    words
      .map(({ segment }) => segment)
      .filter((word) =>
        /^[\p{sc=Latin}\p{sc=Cyrillic}\d'-]+$/u.test(word) ? word.length >= 4 : word.length >= 2,
      )
      .filter((word) => !FILLER.has(word)),
  )
}

/** What the Bot's message says it does not have, read once per answer and only as far as the AI read it. */
export function missingIn(message = ''): Set<string> {
  const sentences = message.slice(0, LINE_CHARS).split(/[.!?。！？۔।\n]+/u)

  return new Set(
    sentences
      .filter((sentence) => {
        const folded = fold(sentence)

        return MISSING.some((part) => folded.includes(part))
      })
      .flatMap((sentence) => [...subjects(sentence)]),
  )
}

/** Whether `draft` asks the Bot for one of those. */
export function asksForMissing(draft: string, missing: ReadonlySet<string>): boolean {
  if (missing.size === 0 || !/[?？؟]/u.test(draft)) return false
  const question = fold(draft)

  return (
    !ADVICE.some((part) => question.includes(part)) &&
    [...subjects(draft)].some((word) => missing.has(word))
  )
}
