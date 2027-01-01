// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { limitedSource } from './automatic-context-sources'
import { grandparent } from './memory-attributes'
import { fieldEvidence } from './memory-evidence'
import { skipAutomaticRecall } from './memory-guidance'
import { calculation, quantity } from './memory-quantity'
import { personalQuestion } from './memory-question'
import { groupScore, journey, possiblePlaces, restrictedAnswer } from './memory-question-terms'
import { normalize, terms } from './notebooks/terms'

const trimPunctuation = (q: string) => q.replace(/[.!?]{1,6}$/u, '')

// Only suppress unsolicited context. A later, permitted explicit lookup still
// has its own path. Never use this intent check as an access control.
export function skipPersonalContext(input: string) {
  if (skipAutomaticRecall(input)) return true
  const normalized = normalize(input).trim()
  const request = normalized.split(/[:\n]/u, 1)[0]!.replace(/\s+/gu, ' ')
  const q = normalized.replace(/\s+/gu, ' ')

  if (
    limitedSource(q) ||
    /\b(?:sem pesquisar|sem buscar|sem pesquisa|no lookup|no tools)\b/u.test(request)
  )
    return true
  if (/\bnao (?:busque|procure|consulte|pesquise) nada\b/u.test(q)) return true
  if (/\b(?:do not|don't) (?:search|look up) anything\b/u.test(q)) return true
  if (
    /\b(?:so|apenas|somente) (?:com )?(?:o que (?:esta|foi dito) )?(?:ness[ae]|nest[ae]|dest[ae]) (?:conversa|mensagem|texto|chat|frase)\b/u.test(
      q,
    )
  )
    return true
  if (
    /(?:^|[.!?] )(?:so|apenas|somente) (?:corrija|revise|ajuste) (?:a |o )?(?:pontuacao|ortografia|gramatica|acentuacao|texto|formatacao)(?:[.!:]|$)/u.test(
      q,
    )
  )
    return true
  if (
    /\b(?:estilo|habitual|costumo|preferencias?|memoria|como sempre|style|usual|preferences?|memory)\b/u.test(
      request,
    )
  )
    return false
  const quoted = /[“"][^“”"\n]+[”"]/u.test(normalized)

  if (
    !/\b(?:conforme|segundo|basead[ao]|com base|usando|meus?|minhas?)\b/u.test(
      request.split('.', 1)[0] ?? '',
    ) &&
    !q.includes('?')
  ) {
    if (/^resuma [oa] (?:trecho|texto|frase) (?:abaixo|a seguir) [^.]*\. .+/u.test(q)) return true
    if (
      /^liste em ordem alfabetica (?:os nomes |as palavras )?[a-z]+, [a-z]+(?:, [a-z]+)* e [a-z]+[.!]?$/u.test(
        q,
      )
    )
      return true
  }
  if (
    quoted &&
    !q.includes('?') &&
    (/^(?:repita exatamente|conte quantas (?:letras|palavras)|extraia .+ dest[ae] (?:texto|frase) e nada mais|em ordem alfabetica,? liste)\b/u.test(
      q,
    ) ||
      (/^(?:passe|coloque|ordene|organize|converta|transforme|arrume|liste) /u.test(q) &&
        /\b(?:plural|singular|ordem alfabetica|maiusculas|minusculas|ao passado|ao futuro|em pergunta|em titulo|ortografia)\b/u.test(
          q,
        ))) &&
    !/\b(?:conforme|segundo|basead[ao]|com base|usando)\b/u.test(q)
  )
    return true
  if (
    /^(?:por favor,? |please )?(?:traduza|reescreva|reformule|resuma|corrija|revise|translate|rewrite|summarize|proofread)\b/u.test(
      request,
    ) &&
    (quoted || /[:\n]/u.test(normalized)) &&
    !/\b(?:conforme|basead[ao]|usando|com base|segundo|according|based on)\b/u.test(request)
  )
    return true
  if (
    /^(?:so|apenas) (?:neste|ness[ae]|nesta) (?:recado|mensagem|resposta|frase)\b/u.test(q) &&
    !q.includes('?')
  )
    return true
  if (/\b(?:acabei de (?:mencionar|dizer|escrever)|i just (?:said|mentioned))\b/u.test(q))
    return true

  return (
    calculation(trimPunctuation(q)) ||
    /^(?:obrigad[oa] (?:pela ajuda|por tudo)|thanks for (?:your help|that)|valeu mesmo|bom trabalho)[.! ]*$/u.test(
      q,
    )
  )
}

// A shared name or high cosine alone is weak evidence. Only constrain the
// optional, topic-based slots for a short question, never the pinned profile.
// A requested colour, deadline or role may be implicit in the value.
export function relevantToQuestion(
  query: string,
  scoped = false,
  groups = personalQuestion(query).groups,
) {
  if (!groups.length) {
    // A negative literal can share its verb with a different subject.
    const subject = /^(?:quando|onde) [oa] ([a-z]+) nao /u.exec(normalize(query))?.[1]

    const action = /^quem nao pode ([a-z]+) /u.exec(normalize(query))?.[1]

    return (record: string) =>
      (!subject || terms(record).includes(subject)) &&
      (!action || terms(record).some((word) => word.startsWith(action.slice(0, -1))))
  }
  const clean = trimPunctuation(normalize(query).trim())
  const location = /\b(?:na|no) ([a-z]+)$/u.exec(clean)?.[1]
  const topic =
    /^qual (?:e )?[ao] (?:cor|valor|preco|custo|orcamento|prazo|telefone) d[aoe] ([a-z]+)$/u.exec(
      clean,
    )?.[1]
  const relative = grandparent(query)
  const family = relative
    ? undefined
    : /\b(?:meu|minha) (pai|mae|irma|irmao|avo|tio|tia|primo|prima|filho|filha|esposo|esposa|sobrinho|sobrinha|madrinha|padrinho)\b/u.exec(
        clean,
      )?.[1]
  const service = /^quanto custa [oa] ([a-z]+)(?: |$)/u.exec(clean)?.[1]
  const counted = /^quant[oa]s ([a-z]+)/u.exec(clean)?.[1]
  const self = /\b(?:minha|minhas|meu|meus|eu)\b/u.test(clean)
  const active = /\b(?:atual|atualmente|agora)\b/u.test(clean)
  const object = /^onde (?:fica|ficam|esta|estao) (?:o|a|os|as) ([a-z]+) (?:d[ao]|n[ao]) /u.exec(
    clean,
  )?.[1]
  const names = query
    .trim()
    .split(/\s+/u)
    .slice(1)
    .filter(
      (word) =>
        /^\p{Lu}\p{Ll}{2,}[?!.]?$/u.test(word) &&
        !/^(?:Com|Por|Como|Qual|Onde|Quem|Que|Quando)$/u.test(word),
    )
  const travel = journey(clean)
  const places = location && possiblePlaces(location, travel)
  const restricted = restrictedAnswer(query, groups)
  const required = terms([...names, topic ?? '', family ?? ''].join(' '))
  const evidence = fieldEvidence(clean, groups)
  const needsCount = /^quant[oa]s /u.test(clean)
  const needsPhone =
    /^(?:qual|quais) (?:e |sao )?(?:o |os )?(?:numero (?:de|do) )?(?:telefone|celular|whatsapp)s? d[aeo] /u.test(
      clean,
    )
  const needsPrice =
    /^(?:qual (?:e )?o (?:orcamento|preco|valor|custo)|quanto (?:custa|custou|custam|gasto|gastamos|pago|pagamos))\b/u.test(
      clean,
    )

  const preference = /\b(?:favorit[oa]|preferid[oa])\b/u.test(clean)
  const subjects = preference
    ? terms(clean).filter(
        (word) =>
          word.length >= 3 &&
          !/^(?:qual|meus?|minha|favorit[oa]|preferid[oa]|para|por|das|dos|com)$/u.test(word),
      )
    : []

  return (record: string) => {
    const body = normalize(record)
    const tokens = terms(body)
    const wordSet = new Set(tokens)
    const overlap = groupScore(groups, wordSet)

    if (restricted && !restricted(record)) return false
    if (places && !places.some((word) => wordSet.has(word))) return false
    if (travel && !groups[0]?.some((option) => option.every((word) => wordSet.has(word))))
      return false
    if (relative && grandparent(record) !== relative) return false
    if (required.length || preference) {
      if (required.some((word) => !wordSet.has(word))) return false
      if (
        preference &&
        subjects.length &&
        !subjects.some((word) => wordSet.has(word)) &&
        !(
          subjects.length === 1 &&
          /\b(?:gosto mais de|o que mais gosto|a que mais gosto)\b/u.test(body)
        )
      )
        return false
    }
    if (!scoped && !evidence(body, tokens, overlap)) return false
    if (
      overlap < 2 &&
      self &&
      !family &&
      /\b(?:cidade|residencia|municipio)\b/u.test(clean) &&
      !/\b(?:moro|resido|vivo|morava|vivia|residia|minha cidade|meu domicilio|nasci|vim|mudei)\b/u.test(
        body,
      )
    )
      return false
    if (
      overlap < 2 &&
      object &&
      !tokens.includes(object) &&
      !/\b(?:sede|filial|localizad|situad|fica|esta em|endereco)\b/u.test(body)
    )
      return false
    if (
      active &&
      /^(?:antes|antigamente|anteriormente) /u.test(body) &&
      !/\b(?:agora|atual|hoje)\b/u.test(body)
    )
      return false
    if (
      service &&
      overlap < 2 &&
      !terms(service).some((word) => wordSet.has(word) || wordSet.has(`${word}s`))
    )
      return false
    if (needsPhone && !/(?:\d[ .()-]?){7}|\b(?:telefone|celular|whatsapp|fone|ramal)\b/u.test(body))
      return false
    if (
      needsPrice &&
      !/\b(?:gratuit|gratis|sem cobranca|cortesia|por conta|pag[oa]|cust|cobr[ao]|gasto|teto|zero)|[$€£]/u.test(
        body,
      ) &&
      !/\b(?:orcamento|preco|reais|real|dolar|euro|custo)\b/u.test(body)
    )
      return false
    if (
      counted &&
      !/\b(?:pessoas|itens|unidades|integrantes)\b/u.test(counted) &&
      !tokens.some((word) => word === counted || word === counted.slice(0, -1))
    )
      return false

    if (
      needsCount &&
      !quantity(body.replace(/,\s*\d+\b/gu, '')) &&
      !/\b(?:dupla|trio|quarteto|quinteto)\b/u.test(body)
    )
      return false

    return true
  }
}
