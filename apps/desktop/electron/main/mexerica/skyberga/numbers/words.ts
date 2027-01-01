// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the person says or types about the numbers: Portuguese first, then English and Spanish.

export type NumberCommand =
  { kind: 'show' | 'hide' | 'next' | 'previous' } | { kind: 'choose'; number: number }

const UNITS =
  'zero um dois tres quatro cinco seis sete oito nove dez onze doze treze catorze quinze dezesseis dezessete dezoito dezenove'.split(
    ' ',
  )
const TENS = 'vinte trinta quarenta cinquenta sessenta setenta oitenta noventa'.split(' ')
const ENGLISH = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ')
const OTHER: Record<string, number> = {
  uma: 1,
  duas: 2,
  quatorze: 14,
  dezasseis: 16,
  dezassete: 17,
}

function spoken(words: string): number | null {
  if (/^\d{1,3}$/u.test(words)) return Number(words)
  if (Object.hasOwn(OTHER, words)) return OTHER[words] ?? null
  const unit = UNITS.indexOf(words)

  if (unit >= 0) return unit
  const english = ENGLISH.indexOf(words)

  if (english >= 0) return english
  const [ten = '', and, one = '', more] = words.split(' ')
  const tens = TENS.indexOf(ten)

  if (tens < 0 || more) return null
  if (!and) return (tens + 2) * 10
  const last = OTHER[one] ?? UNITS.indexOf(one)

  return and === 'e' && last > 0 && last < 10 ? (tens + 2) * 10 + last : null
}

const THE = '(?:os |the |los )?'
const NUMBERS = `${THE}(?:numeros|numbers)`
const SHOW = new RegExp(
  `^(?:(?:mostr(?:e|a|ar)|exib(?:e|a|ir)|numer(?:e|ar)|show|muestra|mostrar) ${NUMBERS}|numere a (?:tela|janela))$`,
  'u',
)
const HIDE = new RegExp(
  `^(?:esconda|esconde|esconder|tire|tira|tirar|oculte|oculta|ocultar|feche|hide|remove) ${NUMBERS}$`,
  'u',
)
const NEXT = /^(?:(?:os )?proximos?(?: numeros)?|next(?: numbers)?|siguientes)$/u
const PREVIOUS = /^(?:(?:os )?anteriores|(?:numeros )?anteriores|previous(?: numbers)?)$/u
const VERBS = [
  ...['clique', 'clica', 'clicar', 'aperte', 'aperta', 'toque', 'toca', 'escolha', 'escolhe'],
  ...['abra', 'click', 'press', 'pulsa', 'haz clic'],
]
/** "On the", "the" and "number" between the verb and the number. */
const LINKS = new Set(['no', 'na', 'em', 'o', 'a', 'on', 'en', 'el', 'numero', 'number'])

function chosen(words: string): number | null {
  const verb = VERBS.find((said) => words.startsWith(`${said} `))
  const rest = (verb ? words.slice(verb.length + 1) : words).split(' ')

  while (rest.length > 1 && LINKS.has(rest[0] ?? '')) rest.shift()

  return spoken(rest.join(' '))
}

const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[.!?]{1,3}$/u, '')
    .replace(/[\s-]+/gu, ' ')
    .replace(/ (?:por favor|please)$/u, '')

/** With no numbers on screen only asking for them counts: "click 7" may be a button named 7. */
export function numberCommand(text: string, showing: boolean): NumberCommand | null {
  const words = plain(text)

  if (SHOW.test(words)) return { kind: 'show' }
  if (!showing) return null
  if (HIDE.test(words)) return { kind: 'hide' }
  if (NEXT.test(words)) return { kind: 'next' }
  if (PREVIOUS.test(words)) return { kind: 'previous' }
  const number = chosen(words)

  return number === null ? null : { kind: 'choose', number }
}
