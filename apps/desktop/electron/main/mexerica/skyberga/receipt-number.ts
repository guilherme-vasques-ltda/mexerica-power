// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The number a site gives back, which the redaction takes for a phone. The Bot needs it to carry it
// somewhere else, so it stays when the words right before it say what it is.
import { redactAxLabel } from './decision-redaction.ts'
import { redactKeepingDates } from './readable-dates.ts'

const words =
  'protocol|receipt|recibo|comprovante|comprobante|order|pedidos?|reference|referência|referencia|' +
  'ticket|chamado|reçu|commande|référence|beleg|bestellung|auftrag|vorgang|ricevuta|ordine|zamówienie|' +
  'zamówienia|protocolo|protokoll|protokół|protokol|заказа?|заявк[аи]|квитанци[яи]|замовлення|' +
  'pesanan|struk|ऑर्डर|रसीद|অর্ডার|রসিদ|آرڈر|رسید'
const joinedWords = '注文|領収書?|접수|주문|订单|訂單|回执|回執|收据|收據|受理|คำสั่งซื้อ|ใบเสร็จ'
const numberWord =
  'number|id|no\\.?|n\\.|n[º°o]|número|numero|numéro|nr\\.?|nummer|numer|номер|nomor|नंबर|संख्या|নম্বর|نمبر'
const exactCaptions =
  'your\\sorder\\sis|order\\snumber\\sis|seu\\spedido\\sé|' +
  'comprovante\\sde\\spagamento|recibo\\sde\\spago|comprobante\\sde\\spago'
const resultCaptions = 'order\\sconfirmed|pedido\\srealizado'
const named = new RegExp(
  `(?:(?<explicit>` +
    `(?<![\\p{L}\\p{M}\\p{N}])(?:(?:${numberWord})\\s+(?:(?:do|da|de|del|of)\\s+)?(?:${words})|` +
    `(?:${words})\\s+(?:${numberWord})|(?:bestell|auftrags?|beleg|vorgangs?)(?:nummer|nr\\.?)|${exactCaptions})|` +
    `(?:受付|${joinedWords})\\s*(?:番号|번호|编号|編號|號碼|号码|号|號|เลขที่))|` +
    `(?<![\\p{L}\\p{M}\\p{N}])(?:${words}|${resultCaptions})|${joinedWords})(?<suffix>[\\s:#№º°.-]*)$`,
  'iu',
)
const secrets = [
  'pass|pin\\b|senha|contrase|kennwort|parol|tarjet|kart|cvv|cvc|card|cart|cpf|cnpj|secret|segredo',
  'tel[eé]f|telefon|телефон|celular|mobile|whats|phone|fone|token|key|chave|otp|code|código|codigo',
  '\\bt[ée]l\\b|conta[ct]to|contact|kontakt|contatto|контакт|携帯|電話|电话|手機|手机|전화|เบอร์โทร',
  '\\bcep\\b|postal|zip\\s?code|documento|identidade|passport',
]
const secret = new RegExp(secrets.join('|'), 'iu')
const number = /(?<![\p{N}+])\p{Nd}[\p{Nd}./-]{5,22}\p{Nd}(?![\p{L}\p{N}])/gu
const phoneShape = /^(?:\p{Nd}{2,3}[.-])?\p{Nd}{3,5}[.-]\p{Nd}{4}$/u
const documentShape = /^\p{Nd}{2}\.\p{Nd}{3}\.\p{Nd}{3}\/\p{Nd}{4}-\p{Nd}{2}$/u
const postalShape = /^\p{Nd}{5}-\p{Nd}{3}$/u
const dateShape =
  /^(?:\p{Nd}{4}([./-])\p{Nd}{1,2}\1\p{Nd}{1,2}|\p{Nd}{1,2}([./-])\p{Nd}{1,2}\2\p{Nd}{2,4})$/u
const personalShapes = [documentShape, postalShape, dateShape]
const yearSequence = /^20\d{2}-(?!0000$)\d{4}$/u
const decimal = /^\p{Nd}$/u

export function asciiDigits(value: string) {
  return Array.from(value.replace(/\P{Nd}/gu, ''), (digit) => {
    const point = digit.codePointAt(0)!
    let first = point

    while (decimal.test(String.fromCodePoint(first - 1))) first--

    return (point - first) % 10
  }).join('')
}

export function isCard(digits: string) {
  if (digits.length < 13 || digits.length > 19) return false
  const sum = Array.from(digits)
    .reverse()
    .reduce((total, digit, at) => {
      const value = Number(digit) * (at % 2 ? 2 : 1)

      return total + (value > 9 ? value - 9 : value)
    }, 0)

  return sum % 10 === 0
}

export function isCpf(digits: string) {
  if (digits.length !== 11) return false
  const check = (length: number) => {
    const sum = Array.from(digits.slice(0, length)).reduce(
      (total, digit, at) => total + Number(digit) * (length + 1 - at),
      0,
    )

    return ((sum * 10) % 11) % 10 === Number(digits[length])
  }

  return check(9) && check(10)
}

export function isCnpj(digits: string) {
  if (digits.length !== 14) return false
  const check = (length: number) => {
    const sum = Array.from(digits.slice(0, length)).reduce(
      (total, digit, at) => total + Number(digit) * (((length - 1 - at) % 8) + 2),
      0,
    )
    const remainder = sum % 11

    return (remainder < 2 ? 0 : 11 - remainder) === Number(digits[length])
  }

  return check(12) && check(13)
}

/** The redacted text, with the receipt number left in. `before` is the text just above it. */
export function redactKeepingReceipt(raw: string, before = '', birth = false): string {
  const text = raw.normalize('NFKC').slice(0, 2048)

  for (const match of text.matchAll(number)) {
    const [found] = match
    const start = text.slice(0, match.index)
    const lines = start.split(/\r\n|[\r\n\u2028\u2029]/u)
    const line = lines.at(-1)?.trim() ?? ''
    const inline = !!line
    const said = line || (lines.at(-2) ?? before.normalize('NFKC').slice(-200))
    const kind = named.exec(said)?.groups

    // Called the number of an order, it is no longer surely a date.
    if (kind?.explicit && dateShape.test(found)) return redactAxLabel(raw)
    if (
      !kind ||
      secret.test(start.trim() || said) ||
      personalShapes.some((shape) => shape.test(found))
    )
      continue
    const protocol = /^(?:protocolo?|protokoll?)\s*[:#]?$/iu.test(said.trim())
    const serial = inline && (kind.explicit || protocol) && yearSequence.test(found)

    if (phoneShape.test(found) && !serial) continue
    const digits = asciiDigits(found)
    const explicit = !!kind.explicit || protocol || /[#№]/u.test(kind.suffix ?? '')
    const short = digits.length === 10 || digits.length === 11
    const ambiguous =
      digits.length >= 10 &&
      digits.length <= 15 &&
      (short ? !inline || !explicit : !inline && !protocol)

    if (ambiguous || isCard(digits) || isCpf(digits) || isCnpj(digits)) continue
    const rest = redactKeepingDates(text.slice(match.index + found.length), '', birth)

    return [redactKeepingDates(start, '', birth), found, rest]
      .filter(Boolean)
      .join(' ')
      .slice(0, 160)
  }

  return redactKeepingDates(raw, before, birth)
}
