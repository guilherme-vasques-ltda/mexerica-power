// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The number a site gives back, which the redaction takes for a phone. The Bot needs it to carry it
// somewhere else, so it stays when the words right before it say what it is.
import { redactAxLabel } from './decision-redaction.ts'

const words =
  'protocol|receipt|recibo|comprovante|comprobante|order|pedido|reference|referência|referencia|' +
  'ticket|chamado|reçu|commande|référence|beleg|bestell|auftrag|vorgang|ricevuta|ordine|zamówieni|' +
  'protokół|protokol|заказ|заявк|квитанц|замовлен|pesanan|struk|ऑर्डर|रसीद|অর্ডার|রসিদ|آرڈر|رسید'
const joinedWords =
  '受付番号|注文番号|領収|접수번호|주문번호|订单|訂單|回执|回執|收据|收據|受理|คำสั่งซื้อ|ใบเสร็จ'
const named = new RegExp(
  `(?:(?<!\\p{L})(?:${words})|${joinedWords})[\\p{L}\\p{M}]{0,8}(?:\\s+\\p{L}{1,10}){0,2}[\\s:：#№º°.-]*$`,
  'iu',
)
const secrets = [
  'pass|pin\\b|senha|contrase|kennwort|parol|tarjet|kart|cvv|cvc|card|cart|cpf|cnpj|secret|segredo',
  'tel[eé]f|telefon|телефон|celular|mobile|whats|phone|fone|token|key|chave|otp|code|código|codigo',
]
const secret = new RegExp(secrets.join('|'), 'iu')
const number = /(?<![\p{L}\p{N}+])\p{Nd}[\p{Nd}./-]{5,22}\p{Nd}(?![\p{L}\p{N}])/gu

function isCard(digits: string) {
  if (digits.length < 13 || digits.length > 19) return false
  const sum = Array.from(digits)
    .reverse()
    .reduce((total, digit, at) => {
      const value = Number(digit) * (at % 2 ? 2 : 1)

      return total + (value > 9 ? value - 9 : value)
    }, 0)

  return sum % 10 === 0
}

function isCpf(digits: string) {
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

/** The redacted text, with the receipt number left in. `before` is the text just above it. */
export function redactKeepingReceipt(raw: string, before = ''): string {
  const text = raw.normalize('NFKC').slice(0, 2048)

  for (const match of text.matchAll(number)) {
    const [found] = match
    const start = text.slice(0, match.index)
    const said = start.trim() ? start : before.normalize('NFKC').slice(-200)
    const digits = found.replace(/\P{Nd}/gu, '')
    // Alone under a word like Order, a number this long is as likely the phone of who ordered.
    const maybePhone =
      /\btel\b/iu.test(said) ||
      (!start.trim() &&
        digits.length >= 10 &&
        digits.length <= 15 &&
        (digits.length <= 11 || !/^(?:protocol[o]?|protokoll?)\s*[:#]?$/iu.test(said.trim())))

    if (!named.test(said) || secret.test(said) || isCard(digits) || isCpf(digits)) continue
    if (maybePhone) continue
    const rest = redactAxLabel(text.slice(match.index + found.length))

    return [redactAxLabel(start), found, rest].filter(Boolean).join(' ').slice(0, 160)
  }

  return redactAxLabel(raw)
}
