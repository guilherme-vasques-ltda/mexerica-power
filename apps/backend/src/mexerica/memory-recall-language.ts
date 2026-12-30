import { aspectWordsFor } from './memory-recall-aspects'

export const UNRESOLVED_RECALL_SUBJECT = 'unresolved'

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const questionWithNoPreamble = (question: string) =>
  fold(question)
    .trim()
    .replace(/^(?:ta|certo|entao|beleza|ok),[ \t]*/u, '')
    .replace(/^(?:e[ ,]+|por favor,? )/u, '')
    .replace(/^me (?:diga|informe|conte|lembra|lembre) /u, '')
    .replace(/^(?:pode (?:me )?(?:dizer|lembrar)|voce (?:sabe|lembra)|quero saber) /u, '')
const questionBody = (question: string) =>
  questionWithNoPreamble(question)
    .replace(/\?$/u, '')
    .replace(/(?:,? (?:por favor|mesmo))$/u, '')
    .trim()
const masculineReference = / (?:esse|este|desse|deste|nesse|neste) (cliente|projeto)$/u
const feminineReference = / (?:essa|esta|dessa|desta|nessa|nesta) (campanha)$/u

export function followUpSubjectKind(question: string): string | undefined {
  const text = questionBody(question)

  return masculineReference.exec(text)?.[1] ?? feminineReference.exec(text)?.[1]
}

export function recallFollowUpWords(question: string): readonly string[] | undefined {
  const core = questionBody(question)
    .replace(/ (?:por isso|para isso|pra isso|disso|isso|dele|dela|nele|nela)$/u, '')
    .replace(masculineReference, '')
    .replace(feminineReference, '')
    .replace(/^qual (?:(?:e|era) )?/u, '')
    .replace(/^de quanto e /u, '')
    .replace(/^quem e que /u, 'quem ')
    .replace(/^quem (?:pode|deve|vai|precisa de|precisa) /u, 'quem ')
    .trim()

  return aspectWordsFor(core)
}

/** An explicit mention can introduce the question or appear at its end. */
export function recallQuestionWords(
  question: string,
  subject?: string,
): readonly string[] | undefined {
  const followUp = recallFollowUpWords(question)

  if (followUp || !subject || subject === UNRESOLVED_RECALL_SUBJECT) return followUp
  const body = questionBody(question).replace(/[ \t]+/gu, ' ')
  const name = fold(subject)
  const comma = body.indexOf(`${name},`)

  if (comma >= 0 && /^(?:sobre )?(?:(?:[oa]|n[oa]|d[oa]|ao) )?$/u.test(body.slice(0, comma)))
    return recallFollowUpWords(body.slice(comma + name.length + 1))
  if (body.endsWith(` ${name}`)) {
    const clause = body
      .slice(0, -name.length)
      .trimEnd()
      .replace(/ (?:[oa]|n[oa]|d[oa]|ao)$/u, '')

    return recallFollowUpWords(clause)
  }
}

export const isRecallInquiry = (text: string): boolean => {
  const core = questionWithNoPreamble(text)

  return (
    /^(?:quem|qual|quanto|quando|ate quando)\b/u.test(core) ||
    /^[oa] (?:prazo|data|responsavel|verba|orcamento|valor)\b/u.test(core)
  )
}

const label =
  /(?<![\p{L}\p{M}\p{N}_])(cliente|projeto|campanha)(s?)(?![\p{L}\p{M}\p{N}_])(?:[ \t]*:[ \t]*|[ \t]+)/giu
const word = /^[\p{L}\p{M}\p{N}]+(?:[-’'][\p{L}\p{M}\p{N}]+)*/u
const named = /^[\p{Lu}\p{Lt}]/u
const connector = /^(?:da|das|de|do|dos)$/u
const nameTail = /^[,.;:!?)\]\n\r]/u

export const recallSubjectBoundaryVerbs =
  'é era são está estão tem teve será vai fica ficou precisa requer aprova autorizou autoriza pediu entrega'.split(
    ' ',
  )
const boundaryVerbs = new Set(recallSubjectBoundaryVerbs)
const genericNameWords = new Set(
  (
    'a o os as um uma e ou versus vs ao com como em entre no na nas nos para por sem que quem ' +
    'atual anterior seguinte mesmo mesma outro outra dele dela esse essa este esta ' +
    'desse dessa deste desta passado passada regional local generico generica nao foi foram havia'
  ).split(' '),
)
const personClause = /^quem (?:aprova|autoriza|assina|valida|libera|cuida|toca)\b/u
const factLabel = /^(?:prazo|entrega|data|verba|orcamento|responsavel|valor|custo|aprovacao)\b/u
const factVerb = /^(?:e|era|sera|foi|fica|ficou|vence|termina|acaba|esta|estao|tem)\b/u

function startsFact(clause: string) {
  const person = personClause.exec(clause)?.[0]
  const body = clause.replace(/^[oa] /u, '')
  const prefix = person ?? factLabel.exec(body)?.[0]

  if (!prefix) return false
  let rest = (person ? clause : body).slice(prefix.length)

  if (prefix === 'data') rest = rest.replace(/^ (?:limite|de entrega)\b/u, '')
  if (!person) rest = rest.replace(/^ (?:final|previst[oa])\b/u, '')

  return rest.startsWith(':') || (rest.startsWith(' ') && factVerb.test(rest.trimStart()))
}

const commaAction = /^(?:eu )?(?:preciso|quero|queria|gostaria|precisamos|vamos)\b/u
const disallowedOwnerWords = new Set(
  'nao nem exceto ignore esqueca segundo disse dizem falou falaram comentou pediu escreveu relatou encaminhei recebi repasse troque troca mudamos substitua'.split(
    ' ',
  ),
)
const changesOfSubject = [
  /\b(?:esqueca|esquece|ou melhor|quer dizer|corrigindo|correcao)\b/u,
  /\b(?:trocamos|mudamos|mudou) (?:de assunto|o assunto|a pauta)\b/u,
  /\b(?:agora|na verdade) (?:e outr[oa]|passamos|vamos (?:falar|tratar))\b/u,
  /\bsubstitui(?:d[ao]|mos|u)\b/u,
  /\b(?:outr[oa]|nov[oa]) (?:campanha|cliente|projeto)\b/u,
]
const quoted = /["“”«»`>\n\r\p{Cf}]|(?:^|\s)['‘]/u

function endsName(tail: string, lowercase: boolean) {
  if (/^[ \t]+(?:e|ou|versus|vs\.?)[ \t]+/iu.test(tail)) return false
  if (/^[ \t]*[-–—/&+|]|^[ \t]*[.:][\p{L}\p{M}\p{N}]/u.test(tail)) return false
  const next = tail.replace(/^[ \t]+/u, '')

  if (next.startsWith(',')) {
    const afterComma = next.slice(1).trimStart()
    const clause = fold(afterComma)

    return (
      (!lowercase && !named.test(afterComma)) ||
      startsFact(clause) ||
      commaAction.test(clause) ||
      Boolean(recallFollowUpWords(clause))
    )
  }

  return (
    !next || nameTail.test(next) || (!lowercase && boundaryVerbs.has(word.exec(next)?.[0] ?? ''))
  )
}

function namePart(found: string, tail: string, parts: string[], lowercase: boolean) {
  if (parts.length && /^\d{1,6}$/u.test(found)) return 'name'
  if (connector.test(found)) {
    if (!parts.length || connector.test(parts.at(-1) ?? '')) return

    return lowercase || named.test(tail.trimStart()) ? 'join' : undefined
  }
  if (!lowercase) return named.test(found) ? 'name' : undefined
  const folded = fold(found)

  if (!/^\p{L}/u.test(found) || connector.test(folded) || genericNameWords.has(folded)) return
  if (boundaryVerbs.has(found) && (found !== 'são' || parts.length)) return

  return 'name'
}

function nameAfter(text: string) {
  const parts: string[] = []
  const lowercase = !named.test(text)
  let remaining = text
  let meaningful = 0

  if (lowercase && /^nov[oa][ \t]+/u.test(text)) return
  for (let index = 0; index < 10; index++) {
    const next = remaining.replace(/^[ \t]+/u, '')
    const found = word.exec(next)?.[0]

    if (!found) break
    const tail = next.slice(found.length)
    const part = namePart(found, tail, parts, lowercase)

    if (!part) break
    parts.push(found)
    remaining = tail
    if (part === 'name') meaningful++
  }
  const name = parts.join(' ')

  if (!name) return
  // A lowercase mention needs a compound name and an explicit end to the mention.
  if (
    name.length > 90 ||
    parts.length > 8 ||
    (lowercase && (meaningful < 2 || connector.test(parts.at(-1) ?? ''))) ||
    !endsName(remaining, lowercase)
  )
    return null

  return name
}

/** A full, typed name. Reject lists, split references and more than one distinct entity. */
export function namedRecallSubject(value: string): string | undefined {
  const text = value.normalize('NFC')
  const normalized = fold(text)
  const changed = changesOfSubject.some((pattern) => pattern.test(normalized))
  let subject: string | undefined

  for (const match of text.matchAll(label)) {
    const [, kind, plural] = match
    const rest = text.slice(match.index + match[0].length)

    if (!kind || plural || changed) return UNRESOLVED_RECALL_SUBJECT
    const name = nameAfter(rest)

    if (!name)
      return subject || name === null || named.test(rest) ? UNRESOLVED_RECALL_SUBJECT : undefined
    const key = `${kind.toLowerCase()} ${name.toLowerCase()}`

    if (subject && key !== subject) return UNRESOLVED_RECALL_SUBJECT
    subject = key
  }

  return subject
}

export function subjectFromTurn(text: string): string | undefined {
  const normalized = fold(text)
  const words = normalized.match(/\p{L}+/gu) ?? []

  if (
    quoted.test(text) ||
    words.some((token) => disallowedOwnerWords.has(token)) ||
    /\b(?:em vez d[aoe]|de acordo com)\b/u.test(normalized) ||
    /^(?:obrigad[oa]|valeu|ok|beleza)\b/u.test(normalized)
  )
    return
  const subject = namedRecallSubject(text)

  return subject && /[.!?;][ \t]+\S/u.test(text) ? UNRESOLVED_RECALL_SUBJECT : subject
}
