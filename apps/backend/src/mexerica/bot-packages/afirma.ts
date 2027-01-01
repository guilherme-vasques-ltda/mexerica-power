// Which sentences claim nothing, so there is nothing in them to confirm: a question, a heading, a
// line that announces a list, a bare instruction or invitation, a greeting. Short lists, no AI.
// Whatever these do not clearly recognize stays a claim: a needless mark costs less than a missed one.

export function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

const list = (words: string) => fold(words).split(' ').join('|')

/** What a post tells the reader to do, or invites them to. */
const COMMANDS = list(
  'abra abre aperta aperte arrasta arraste baixa baixe chama chame clica clique comenta comente ' +
    'compartilha compartilhe confere confira conta conte copia copie dobra dobre escreva escreve ' +
    'faça faz guarda guarde manda mande olha olhe pega pegue procura procure puxa puxe responda ' +
    'responde salva salve segue segura segure separa separe siga teste traga traz veja vem venha ' +
    'vira vire',
)
/** A cause, a condition, a result, a deadline or a promise riding along. */
const CLAIM_MARKS = new RegExp(
  `\\b(?:${list(
    'se porque pois senão quando caso enquanto então vai vão até hoje amanhã hora horas dia dias ' +
      'semana mês ano sempre nunca grátis garantido',
  )})\\b|\\b(?:para|pra) nao\\b|\\bque (?:a gente|eu|nos)\\b|\\be (?:o|a|os|as)\\b`,
  'u',
)
const GREETING = new RegExp(
  `^(?:${list('oi olá obrigada obrigado desculpa desculpe valeu')}|bom dia|boa (?:tarde|noite))\\b`,
  'u',
)
const GREETING_WORDS = 4
const HEADING_WORDS = 4

const ORDINAL = `(?:${list('primeiro segundo terceiro quarto depois agora por fim')}),? +`
/** "o teste da luz", "a barra do outro pé": a thing named, with no verb. */
const THING = String.raw`(?:o|a|os|as|um|uma) \w+(?: (?:de|da|do|das|dos) (?:outr[oa] )?\w+)?`
/** What may come before the verb of an instruction: "Depois,", "Antes de sair,", "O tecido:". */
const LEAD = new RegExp(
  `^(?:${ORDINAL}|(?:antes|depois) de [^,:]+, +|${THING}: +|(?:nao|me) +)+`,
  'u',
)
const COMMAND = new RegExp(`^(?:${COMMANDS})\\b`, 'u')
const NAMED_THINGS = new RegExp(`^${THING}(?:, ${THING})*$`, 'u')
const ANNOUNCED_PART = new RegExp(`^(?:${ORDINAL})${THING}$`, 'u')

/** A question asks and claims nothing, unless it is words put in someone's mouth. */
const onlyAsks = (sentence: string) =>
  /\?["”'’)\]]*$/u.test(sentence) &&
  // A one-word label ("Segunda: …") names the item, it quotes nobody.
  !/[:"“”«»]/u.test(sentence.replace(/^[\p{L}\p{N}]+:\s/u, ''))

/** Each part of an instruction tells what to do, or names the things to do it with. */
function onlyTells(plain: string) {
  const [first = '', ...rest] = plain.replace(LEAD, '').split(/[:;] */u)

  return (
    COMMAND.test(first) &&
    rest.every((part) => NAMED_THINGS.test(part) || COMMAND.test(part.replace(LEAD, '')))
  )
}

const wordCount = (plain: string) => plain.split(/\s+/u).length

/** `alone` says the sentence has its own line above more text, as a title does. */
export function claimsNothing(sentence: string, alone: boolean) {
  if (onlyAsks(sentence) || sentence.endsWith(':')) return true
  const plain = fold(sentence).replace(/(?<![.!…])[.!…]+$/u, '')

  if (GREETING.test(plain) && wordCount(plain) <= GREETING_WORDS) return true
  if (CLAIM_MARKS.test(plain)) return false
  const title = alone && !/[.!…;]$/u.test(sentence) && wordCount(plain) <= HEADING_WORDS

  return title || ANNOUNCED_PART.test(plain) || onlyTells(plain)
}
