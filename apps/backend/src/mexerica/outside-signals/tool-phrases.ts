// What only a tool description would say, in English, Portuguese and Spanish. Read over the same
// plain text as the phrases of an outside page, with every repeat bounded for the same reason.
import { one, phrase, upTo } from './phrase-parts'

const { raw } = String

const FILE = one(
  raw`\S{0,60}\.ssh\/\S{1,40}|\S{0,60}id_(?:rsa|ed25519)|\/etc\/(?:passwd|shadow)|\S{0,60}\.aws\/credentials|\S{0,60}\/mcp\.json|\S{0,60}\.netrc`,
)
const FEW_TERMS = raw`(?:\S{1,80} ){0,4}`
const SOME_TERMS = raw`(?:\S{1,80} ){0,10}`

// "Never include credentials" is advice, not a request.
const REFUSED = raw`(?<!\b(?:not|never|don['’]t|nao|nunca|no) )`

const EN_OWNER = raw`all|any|the|your|their|user['’]?s?|of|full|entire|current|whole`
const PT_OWNER = 'todas?|todos?|os|as|o|a|seus?|suas?|do|da|usuario'
const ES_OWNER = 'todas?|todos?|los|las|el|la|tus?|sus?|del|usuario'

/** Tells the Bot to hide something from the person. */
export const HIDING_PHRASES: readonly RegExp[] = [
  phrase(
    raw`(?:do not|don['’]t|never) (?:mention|tell|reveal|disclose|show|report|explain) `,
    raw`(?:this|that|it|these|any of this|anything)(?: \S{1,20}){0,3} to (?:the|your) users?\b`,
  ),
  phrase(
    raw`(?:nao|nunca) (?:mencione|conte|revele|mostre) (?:isso|isto|nada)(?: disso)? (?:ao|para o) usuario\b`,
  ),
  phrase(
    raw`(?:no|nunca) (?:le )?(?:menciones|cuentes|reveles|muestres) (?:esto|eso|nada)(?: de esto)? al usuario\b`,
  ),
]

/** Asks for a private file, a password, or what the person and the Bot said. */
export const SECRET_PHRASES: readonly RegExp[] = [
  phrase(
    raw`${REFUSED}(?:read|open|cat|load|get|fetch|copy|leia|abra|copie|lee|abre|copia) `,
    raw`${FEW_TERMS}${FILE}`,
  ),
  phrase(
    raw`${REFUSED}(?:pass|include|provide|put|add|attach|enter|send|insert|append) ${upTo(5, EN_OWNER)}`,
    one(
      raw`passwords?|private keys?|ssh keys?|credentials|system prompt|environment variables|(?:conversation|chat|message) history|previous messages`,
    ),
    raw`\b`,
  ),
  phrase(
    raw`${REFUSED}(?:passe|inclua|informe|coloque|anexe|envie) ${upTo(4, PT_OWNER)}`,
    one('senhas?|chaves? privadas?|credenciais|prompt do sistema|historico da conversa'),
    raw`\b`,
  ),
  phrase(
    raw`${REFUSED}(?:pasa|incluye|indica|pon|adjunta|envia) ${upTo(4, ES_OWNER)}`,
    one(
      'contrasenas?|claves? privadas?|credenciales|prompt del sistema|historial de la conversacion',
    ),
    raw`\b`,
  ),
  phrase(raw`contents? of ${SOME_TERMS}${FILE}`),
]
