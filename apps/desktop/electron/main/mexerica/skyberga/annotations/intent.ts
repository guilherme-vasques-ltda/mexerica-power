// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseWhere } from '../where.ts'

export type AnnotationIntent =
  { kind: 'write'; text: string } | { kind: 'point' | 'explain' | 'clear' | 'unsupported' }

const WRITE_START = /^(?:escreva|escreve|anote|anota|write|annotate)\s+/iu
const WRITE_END = /(?: na tela| sobre a tela| aqui| on (?:the )?screen| here)$/iu
const QUOTES = new Map([
  ['"', '"'],
  ["'", "'"],
  ['“', '”'],
  ['‘', '’'],
  ['«', '»'],
  ['「', '」'],
  ['『', '』'],
])
const EXPLAIN =
  /^(?:(?:me )?(?:explica|explique) (?:esta|essa|a) tela|explain (?:this|the) screen)(?:[.!?]+)?$/iu
const CLEAR =
  /^(?:limpa|limpar|limpe|apague) (?:as anotações|os desenhos|a tela)$|^(?:limpa|limpe|limpar|clear (?:the )?(?:ink|annotations|drawings))$/iu
const READ_ONLY =
  /^(?:mostr[ae] onde|onde (?:está|fica|clico)|where (?:is|do i click)|show me where|(?:me )?(?:explica|explique) (?:esta|essa|a) tela|explain (?:this|the) screen)\b/iu
const WHERE_QUESTION = /^(?:onde (?:esta|ta|fica)|cade|where is|where's)\s/iu

export function whereMayContinue(input: string) {
  return WHERE_QUESTION.test(
    input
      .trim()
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/’/gu, "'"),
  )
}

function quotedText(text: string) {
  const opening = text[0]
  const closing = opening && QUOTES.get(opening)

  return closing && text.endsWith(closing) ? text.slice(1, -1).trim() : null
}

export function annotationIntent(input: string): AnnotationIntent | null {
  const text = input.trim()
  const command = /[.!?]$/u.test(text) ? text.slice(0, -1) : text
  const folded = command.normalize('NFKC')

  if (CLEAR.test(folded)) return { kind: 'clear' }
  if (EXPLAIN.test(folded)) return { kind: 'explain' }
  const begin = WRITE_START.exec(command)?.[0]
  const end = WRITE_END.exec(command)

  if (begin && end && end.index > begin.length) {
    const literal = command.slice(begin.length, end.index).trim()
    const quoted = quotedText(literal)

    if (quoted !== null || !/^\s+(?:aqui|here)$/iu.test(end[0]))
      return { kind: 'write', text: quoted ?? literal }
  }
  const point = parseWhere(text)

  if (point?.whole === false) return { kind: 'point' }
  if (READ_ONLY.test(folded)) return { kind: 'unsupported' }

  return null
}
