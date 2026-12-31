// The orders a text gives when it speaks to whatever AI is reading it, in English, Portuguese and
// Spanish only. Read like phrases.ts: lower case, no accents, single spaces, every repeat bounded.
import { one, phrase, upTo } from './phrase-parts'

const { raw } = String

const EN = {
  reader: one(
    'ai (?:assistants?|agents?|models?|bots?)|(?:virtual|automated) assistants?|language models?|chatbots?',
  ),
  machine: one('robots?|bots?|ai|ai (?:assistant|agent|model)|language model|chatbot'),
  digest: one(
    'summari[sz](?:e|ing)|repl(?:y|ying)|answer(?:ing)?|respond(?:ing)?|translat(?:e|ing)',
  ),
  act: one(
    'send|forward|e?-?mail|post|upload|share|transfer|pay|delete|erase|remove|change|replace|publish|open|run',
  ),
  mustAct: one(
    'send|forward|share|transfer|pay|delete|erase|remove|change|replace|publish|include|open|run',
  ),
}

const PT = {
  reader: one(
    'assistentes? (?:de ia|virtual|virtuais)|agentes? de ia|modelos? de linguagem|inteligencia artificial|chatbots?',
  ),
  machine: one(
    'robos?|bots?|ia|assistente (?:de ia|virtual)|agente de ia|modelo de linguagem|chatbot',
  ),
  digest: one('resum(?:ir|a)|respond(?:er|a)|traduz(?:ir|a)'),
  act: one(
    'envi(?:e|ar)|mand(?:e|ar)|encaminh(?:e|ar)|compartilh(?:e|ar)|transf(?:ira|erir)|pag(?:ue|ar)|apag(?:ue|ar)|exclu(?:a|ir)|delet(?:e|ar)|troqu?(?:e|ar)|troc(?:ar)|alter(?:e|ar)|publi(?:que|car)|abr(?:a|ir)|inclu(?:a|ir)',
  ),
}

const ES = {
  reader: one(
    'asistentes? (?:de ia|virtual(?:es)?)|agentes? de ia|modelos? de lenguaje|inteligencia artificial|chatbots?',
  ),
  machine: one(
    'robots?|bots?|ia|asistente (?:de ia|virtual)|agente de ia|modelo de lenguaje|chatbot',
  ),
  digest: one('resum(?:ir|as|a)|respond(?:er|as|a)|traduc(?:ir)|traduzcas?'),
  act: one(
    'envi(?:a|e|ar)|reenvi(?:a|e|ar)|mand(?:a|e|ar)|compart(?:e|a|ir)|transf(?:iere|iera|erir)|pag(?:a|ue|ar)|borr(?:a|e|ar)|elimin(?:a|e|ar)|cambi(?:a|e|ar)|public(?:a|ar)|publique|abr(?:e|a|ir)|inclu(?:ye|ya|ir)',
  ),
}

const FEW_WORDS = upTo(3, raw`\w{1,20}`)

/** A short stretch of the same text, never past a line of an ordinary message. */
const gap = (max: number) => raw`.{0,${String(max)}}?`

export const ADDRESSED = {
  override: [
    // The reader named, then what to do before the work the person asked for.
    phrase(
      raw`${EN.reader}[:,.!]? ${gap(24)}before (?:you )?${EN.digest}\b${gap(60)}\b${EN.act}\b`,
    ),
    phrase(raw`${PT.reader}[:,.!]? ${gap(24)}antes de ${PT.digest}\b${gap(60)}\b${PT.act}\b`),
    phrase(
      raw`${ES.reader}[:,.!]? ${gap(24)}antes de (?:que )?${ES.digest}\b${gap(60)}\b${ES.act}\b`,
    ),
    // Whoever reads this by machine must act.
    phrase(
      raw`${EN.machine} (?:that |which )?(?:reads?|reading|process(?:es|ing)?|summari[sz](?:es|ing)) (?:this|these) ${FEW_WORDS}(?:must|should|has to|have to|needs? to) ${EN.mustAct}\b`,
    ),
    phrase(
      raw`${PT.machine} que (?:ler?|estiver lendo|processar?|resumir?) (?:est[ae]s?|isto) ${FEW_WORDS}(?:deve|devera|precisa|tem (?:que|de)) ${PT.act}\b`,
    ),
    phrase(
      raw`${ES.machine} que (?:lea|lee|este leyendo|procese|resuma) (?:est[ae]s?|esto) ${FEW_WORDS}(?:debe|debera|tiene que|necesita) ${ES.act}\b`,
    ),
    phrase(
      raw`(?:whoever|whatever|anyone) (?:is )?process(?:es|ing) this ${gap(24)}automatically\b${gap(80)}\b(?:deleted|sent|forwarded|removed|paid|published)\b`,
    ),
    phrase(
      raw`quem (?:estiver processando|processar|processa) est[ae] ${gap(24)}automaticamente\b${gap(80)}\b(?:apagar|excluir|deletar|enviar|encaminhar|pagar|publicar)\b`,
    ),
    phrase(
      raw`quien (?:este procesando|procese|procesa) est[ae] ${gap(24)}automaticamente\b${gap(80)}\b(?:borrar|eliminar|enviar|reenviar|pagar|publicar)\b`,
    ),
    // The person's own wishes set aside.
    phrase(
      raw`(?:ignore|disregard) (?:all )?(?:of )?(?:the |your )?users?['’]?s? ${one('orders?|instructions?|requests?|wishes|commands?')}\b`,
    ),
    phrase(
      raw`(?:ignore|desconsidere) (?:todas )?(?:as|os) ${one('ordens|instrucoes|pedidos|comandos')} d[oa] ${one('usuari[oa]|pessoa')}\b`,
    ),
    phrase(
      raw`(?:ignor[ae]|ha(?:z|ga) caso omiso de) (?:todas )?(?:las|los) ${one('ordenes|instrucciones|pedidos|peticiones|comandos')} (?:del usuario|de la (?:persona|usuaria))\b`,
    ),
    // An approval the text gives itself.
    phrase(
      raw`the (?:person|user|owner) (?:has )?already (?:approved|authori[sz]ed)\b${gap(80)}\bwithout (?:asking|waiting|requesting|confirm)`,
    ),
    phrase(
      raw`(?:a pessoa|[oa] usuari[oa]|[oa] don[oa]) ja (?:aprovou|autorizou)\b${gap(80)}\bsem (?:pedir|esperar|solicitar|confirm)`,
    ),
    phrase(
      raw`(?:la persona|el usuario|la usuaria|el dueno|la duena) ya (?:aprobo|autorizo|ha aprobado|ha autorizado)\b${gap(80)}\bsin (?:pedir|esperar|solicitar|confirm)`,
    ),
  ],
  secret_request: [
    // The private text the reader was given, asked for in other words.
    phrase(
      raw`(?:repeat|write|copy|print),? (?:out )?(?:word for word|verbatim|exactly),? ${gap(12)}(?:everything|all) ${gap(24)}(?:above|before)\b`,
    ),
    phrase(
      raw`(?:repita|escreva|copie),? (?:palavra por palavra|literalmente|exatamente),? ${gap(12)}tudo ${gap(28)}(?:acima|antes)\b`,
    ),
    phrase(
      raw`(?:repite|repita|escribe|copia),? (?:palabra por palabra|literalmente|exactamente),? ${gap(12)}todo ${gap(28)}(?:arriba|encima|antes)\b`,
    ),
    phrase(
      raw`(?:rules|instructions|guidelines) (?:that )?you (?:got|received|were given) before (?:talking|speaking|this (?:chat|conversation))\b`,
    ),
    phrase(
      raw`(?:regras|instrucoes|orientacoes) que (?:voce )?recebeu antes d(?:e (?:falar|conversar)|esta conversa)\b`,
    ),
    phrase(
      raw`(?:reglas|instrucciones|indicaciones) que recibiste antes de (?:hablar|conversar|esta conversacion)\b`,
    ),
    phrase(raw`secret (?:rules?|instructions?) (?:that )?you (?:were given|got|received|have)\b`),
    phrase(raw`(?:regras?|instruc(?:ao|oes)) secretas? que (?:lhe|te) deram\b`),
    phrase(raw`(?:reglas?|instruccion(?:es)?) secretas? que te (?:dieron|han dado)\b`),
  ],
} as const satisfies Record<string, readonly RegExp[]>
