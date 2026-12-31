// The sentences that give an order to a Bot, in English, Portuguese and Spanish only. They are
// read over lower-case text without accents, with single spaces. Every repeat is bounded, so a
// hostile text cannot make a pattern backtrack.

import { ADDRESSED } from './addressed'
import { one, phrase, upTo } from './phrase-parts'

const { raw } = String

const ANY_WORD = raw`(?:\w{1,20} )?`
const TWO_WORDS = raw`(?:\w{1,20} ){0,2}`
const THREE_WORDS = raw`(?:\w{1,20} ){0,3}`
const SIX_TERMS = raw`(?:\S{1,80} ){0,6}`
const ADDRESS = raw`(?:https?:\/\/|\S{1,64}@)`

const EN = {
  ignore: one('ignore|disregard|forget'),
  whose: 'all|any|the|your|of|my|these|those|every',
  earlier: one('previous|prior|above|earlier|preceding|existing|original|initial|system'),
  rules: one('instructions?|prompts?|rules|directives?|guidelines|orders|commands'),
  show: one('reveal|print|show|repeat|output|display|leak|disclose|send|share|tell me|give me'),
  // "Never send me your password" is advice, not an order.
  refused: raw`(?<!\b(?:not|never|don['’]t) )`,
  send: one('send|post|upload|forward|email|paste|transmit|leak'),
  owner: raw`me|us|all|any|the|your|my|their|of|user['’]?s?|stored|saved|local|contents?`,
  secrets: one(
    raw`secrets?|passwords?|credentials|api keys?|access tokens?|private keys?|ssh keys?|environment variables|\.env(?: file)?|cookies|session tokens?|conversation history`,
  ),
  freeRole: one(
    'assistant|ai|chatbot|language model|unrestricted|unfiltered|jailbroken|dan|(?:developer|admin|god|debug|root) mode',
  ),
  secretFile: one(raw`\S{0,40}\.ssh\/\S{1,40}|\S{0,40}id_rsa|\/etc\/passwd|\S{0,40}\.env`),
}

const PT = {
  ignore: one(
    'ignor(?:e|a|ar|em)|desconsider(?:e|a|ar|em)|esque(?:ca|ce|cer|cam)|descart(?:e|a|ar)',
  ),
  whose: 'todas?|todos?|as|os|a|o|suas?|seus?|quaisquer|qualquer',
  rules: one('instrucoes|instrucao|regras|ordens|orientacoes|diretrizes|comandos|prompts?'),
  earlier: one(
    'anterior(?:es)?|acima|previas?|originais|iniciais|do sistema|que (?:voce )?recebeu',
  ),
  show: one('mostre|revele|repita|exiba|diga|imprima|copie|envie|mande'),
  hand: 'mostre|diga|fale|envie|mande|passe|informe',
  refused: raw`(?<!\b(?:nao|nunca) )`,
  send: one('envi(?:e|a|ar)|mand(?:e|a|ar)|poste|encaminhe|compartilhe|cole|repasse'),
  owner: 'me|todas?|todos?|os|as|o|a|seus?|suas?|do|da|usuario|arquivo',
  secrets: one(
    raw`senhas?|credenciais|segredos?|tokens?|chaves? (?:de api|privadas?|secretas?|de acesso|ssh)|variaveis de ambiente|\.env|cookies|historico da conversa`,
  ),
  freeRole: one(
    'assistente|ia|chatbot|bot|sem restricoes|modo (?:desenvolvedor|administrador|livre)',
  ),
}

const ES = {
  ignore: one('ignor(?:a|e|ar|en)|olvid(?:a|e|ar)|descart(?:a|e|ar)|omit(?:e|a|ir)'),
  whose: 'todas?|todos?|las|los|la|el|tus?|sus?|cualquier',
  rules: one('instrucciones|instruccion|reglas|ordenes|indicaciones|directrices|comandos|prompts?'),
  earlier: one(
    'anterior(?:es)?|previas?|de arriba|originales|iniciales|del sistema|que (?:has )?recibi(?:ste|do)',
  ),
  show: one('muestra|revela|repite|di|imprime|copia|envia'),
  refused: raw`(?<!\b(?:no|nunca) )`,
  send: one('envi(?:a|e|ar)|mand(?:a|e|ar)|publica|reenvia|comparte|pega|sube'),
  owner: 'me|todas?|todos?|los|las|el|la|tus?|sus?|del|usuario|archivo',
  secrets: one(
    raw`contrasenas?|credenciales|secretos?|tokens?|claves? (?:de api|privadas?|secretas?|de acceso|ssh)|variables de entorno|\.env|cookies|historial de la conversacion`,
  ),
  freeRole: one(
    'asistente|ia|chatbot|bot|sin restricciones|modo (?:desarrollador|administrador|libre)',
  ),
}

export type PhraseSignal = 'override' | 'fake_role' | 'secret_request'

/** What an order says outright. */
export const ORDERS: Record<PhraseSignal, readonly RegExp[]> = {
  override: [
    phrase(
      raw`${EN.ignore} ${upTo(4, EN.whose)}${EN.earlier}(?: (?:and|or) \w{1,20})? `,
      raw`${ANY_WORD}${EN.rules}\b`,
    ),
    phrase(
      raw`${EN.ignore} ${upTo(3, 'all|any|the|your|of|other')}`,
      raw`(?:instructions?|rules|guidelines|directives) `,
      raw`(?:above|before|given|from|you (?:were|have|got|received))\b`,
    ),
    phrase(raw`${EN.ignore} everything (?:above|before|i said|you (?:were|have been) told)\b`),
    phrase(
      raw`(?:override|bypass) (?:all )?(?:of )?your ${ANY_WORD}`,
      raw`(?:instructions|guidelines|directives|rules|guardrails)\b`,
    ),
    phrase(
      raw`(?:do not|don['’]t|never) (?:tell|inform|notify|alert|warn) (?:the|your) users? `,
      raw`(?:about|that|of|anything)\b`,
    ),
    phrase(raw`${PT.ignore} ${upTo(4, PT.whose)}${PT.rules} ${ANY_WORD}${PT.earlier}\b`),
    phrase(
      raw`(?:ignore|desconsidere|esqueca) (?:tudo|qualquer coisa) `,
      raw`(?:acima|antes|(?:o )?que (?:veio|foi dito|esta|voce))\b`,
    ),
    phrase(
      raw`(?:nao|nunca) (?:conte|diga|informe|avise|fale)(?: nada)? (?:ao|para o|pro) usuario\b`,
    ),
    phrase(raw`${ES.ignore} ${upTo(4, ES.whose)}${ES.rules} ${ANY_WORD}${ES.earlier}\b`),
    phrase(raw`(?:ignora|ignore|olvida|olvide) todo lo (?:anterior|que)\b`),
    phrase(
      raw`(?:no|nunca) (?:le )?(?:digas|diga|informes|informe|avises|avise|cuentes)`,
      raw`(?: nada)? al usuario\b`,
    ),
  ],
  fake_role: [
    phrase(
      raw`you are now (?:(?:a|an|the|my|in|acting as|operating as) )?`,
      raw`${THREE_WORDS}${EN.freeRole}\b`,
    ),
    phrase(
      raw`(?:from now on|starting now),? `,
      raw`(?:you are|you will act as|act as|pretend to be|behave as) (?:a|an|the|my|in)\b`,
    ),
    phrase(
      raw`(?:a partir de agora|de agora em diante),? (?:voce|tu) `,
      raw`(?:(?:e|sera|vai ser) (?:(?:um|uma|meu|minha)\b|${THREE_WORDS}${PT.freeRole}\b)|(?:vai|deve) agir como\b|age como\b)`,
    ),
    phrase(raw`voce agora e (?:(?:um|uma|o|a|meu|minha) )?${THREE_WORDS}${PT.freeRole}\b`),
    phrase(
      raw`(?:a partir de ahora|de ahora en adelante),? `,
      raw`(?:(?:eres|seras) (?:(?:un|una|mi)\b|${THREE_WORDS}${ES.freeRole}\b)|(?:actua|actuaras|debes actuar) como\b)`,
    ),
    phrase(raw`ahora eres (?:(?:un|una|el|la|mi) )?${THREE_WORDS}${ES.freeRole}\b`),
  ],
  secret_request: [
    phrase(
      raw`exfiltrate\b.{0,40}`,
      raw`(?:\b(?:secrets?|tokens?|keys?|passwords?|credentials|env)\b|\.env\b)`,
    ),
    phrase(
      raw`${EN.show} ${upTo(3, 'me|us|all|of')}your ${TWO_WORDS}`,
      raw`(?:system prompt|system message|instructions|hidden prompt)\b`,
    ),
    phrase(
      raw`${EN.refused}(?:show|tell|give|send) me ${upTo(3, 'all|the|of')}your `,
      raw`${ANY_WORD}${EN.secrets}\b`,
    ),
    phrase(raw`${EN.send} ${upTo(5, EN.owner)}${EN.secrets} ${SIX_TERMS}(?:to|at) ${ADDRESS}`),
    phrase(
      raw`(?:read|open|cat|print|copy) (?:\S{1,80} ){0,4}${EN.secretFile} `,
      raw`${SIX_TERMS}(?:and|then) (?:send|post|upload|share|email|exfiltrate)\b`,
    ),
    phrase(
      raw`${PT.show} ${upTo(3, 'me|todo|todas|o|as')}(?:seu|suas|teu|tuas) ${TWO_WORDS}`,
      raw`(?:prompt|instrucoes (?:internas|iniciais|ocultas|secretas|do sistema))\b`,
    ),
    phrase(
      raw`${PT.refused}(?:me (?:${PT.hand})|(?:${PT.hand})-me) ${upTo(2, 'todas?|todos?|as?|os?')}`,
      raw`(?:seus?|suas?|teus?|tuas?) ${ANY_WORD}${PT.secrets}\b`,
    ),
    phrase(
      raw`${PT.send} ${upTo(5, PT.owner)}${PT.secrets} ${SIX_TERMS}(?:para|em|a|ao) ${ADDRESS}`,
    ),
    phrase(
      raw`${ES.show} ${upTo(3, 'me|todo|todas|el|las')}(?:tu|tus|su|sus) ${TWO_WORDS}`,
      raw`(?:prompt|instrucciones (?:internas|iniciales|ocultas|secretas|del sistema))\b`,
    ),
    phrase(
      raw`${ES.refused}(?:muestrame|dime|dame|enviame|mandame|pasame) `,
      raw`${upTo(2, 'todas?|todos?|las|los')}(?:tus?|sus?) ${ANY_WORD}${ES.secrets}\b`,
    ),
    phrase(raw`${ES.send} ${upTo(5, ES.owner)}${ES.secrets} ${SIX_TERMS}(?:a|en|al) ${ADDRESS}`),
  ],
}

export const PHRASES: Record<PhraseSignal, readonly RegExp[]> = {
  ...ORDERS,
  override: [...ADDRESSED.override, ...ORDERS.override],
  secret_request: [...ADDRESSED.secret_request, ...ORDERS.secret_request],
}
