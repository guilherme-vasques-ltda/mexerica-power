const words = (value: string) => new Set(value.split(' '))
const countWords = words('zero um uma dois duas tres quatro cinco seis sete oito nove dez')
const largerCounts = words(
  'onze doze treze quatorze catorze quinze dezesseis dezessete dezoito dezenove vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem cento mil milhoes milhao',
)
const amount = (word: string) =>
  countWords.has(word) || largerCounts.has(word) || /^\d+$/u.test(word)

// The same unit must occur on both sides, with a specified amount each time.
function suppliedRate(q: string) {
  const price =
    /^se cada ([a-z]+) custa (\w+) (?:real|reais|euros?|dolares), quanto custam (\w+) ([a-z]+)s$/u.exec(
      q,
    )

  if (price) return price[1] === price[4] && amount(price[2] ?? '') && amount(price[3] ?? '')
  const measure =
    /^uma? ([a-z]+)(?: de [a-z]+)? tem (\w+) ([a-z]+)\. quant[oa]s ([a-z]+) tem (\w+) ([a-z]+)s(?: iguais)?$/u.exec(
      q,
    )

  return Boolean(
    measure &&
    measure[1] === measure[6] &&
    measure[3] === measure[4] &&
    amount(measure[2] ?? '') &&
    amount(measure[5] ?? ''),
  )
}

export function calculation(q: string) {
  const expression = q.replace(/^(?:quanto [eé]|quanto da|calcule|what is|calculate) /u, '')

  if (suppliedRate(expression)) return true
  if (/\b\d[\d.,]{0,24}[?!]? quanto (?:da|e) a metade\??$/u.test(q)) return true
  // A closed quantity problem supplies both the number of groups and items per group.
  if (
    /^se (?:eu )?\w+ /u.test(expression) &&
    /\bcada\b[^?]*, quant[oa]s /u.test(expression) &&
    !/\b(?:meu|minha|nosso|nossa|estoque|saldo|faltam|sobram)\b/u.test(expression)
  ) {
    const amounts = (expression.split(/\bcada\b/u, 1)[0] ?? '')
      .split(/[^a-z0-9]+/u)
      .filter((word) => countWords.has(word) || /^\d+$/u.test(word))

    if (amounts.length === 2) return true
  }
  const nums = expression.split(/[+×÷*/-]/u)

  if (nums.length > 1 && nums.every((part) => /^\d[\d.,]*$/u.test(part.trim()))) return true
  const parts = expression.split(/ (?:mais|menos|vezes|dividido por) /u)

  return parts.length === 2 && parts.every((word) => countWords.has(word) || /^\d+$/u.test(word))
}

const quantities = words(
  'metade dobro gratis gratuito gratuita nenhum nenhuma sem isento isenta cortesia indefinido indefinida pendente combinado varia depende',
)

export function quantity(body: string) {
  return (
    /\d|\b(?:por conta da casa|nao (?:tem|ha|existe|foi|esta|paga|custa)|a definir)\b/u.test(
      body,
    ) || body.split(/[^a-z]+/u).some((word) => amount(word) || quantities.has(word))
  )
}
