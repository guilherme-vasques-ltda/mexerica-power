// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const words = (value: string) => new Set(value.split(' '))

const deny = words("sem nao without don't")
const lookup = words(
  'usar usa use using consulte consultar busque buscar procurar pesquisar pesquise consulting search searching',
)
const articles = words('a as o os minha minhas meu my any the nenhuma')
const excluded = words(
  'memoria memorias memory memories fontes sources ferramentas tools historico history',
)
const exclusive = words('so apenas somente exclusivamente only')
const prepositions = words('em no na nos nas a as o os in from the my meu minhas meus')
const areas = words(
  'nota notas note notes wiki crm contato contatos pessoa pessoas people tarefa tarefas task tasks agenda diretorio caderno',
)
const shared = words('time equipe grupo bot empresa projeto')

const sourceVerb = /^(?:use|consulte|leia|veja|pesquise|busque) /u

const documents = words(
  'agenda agendas planilha planilhas foto fotos imagem imagens pdf pdfs documento documentos arquivo arquivos contrato contratos relatorio relatorios recibo recibos comprovante comprovantes',
)

function attachedItem(target: string) {
  const noun = target.split(' ', 1)[0]

  if (!noun || !documents.has(noun)) return
  const qualifier = /^ (?:que anexei|anexad[oa]s?|em anexo)\b/u.exec(target.slice(noun.length))

  return qualifier ? noun + qualifier[0] : undefined
}

// Match the instruction, document and end of the restriction separately.
// "Use apenas o anexo e minhas preferências" still needs personal context.
export function documentOnly(request: string) {
  // A question may be followed by an explicit source instruction. Avoid
  // treating a quote or a separate step as a restriction on the whole turn.
  const mark = request.indexOf('?')
  const prompt = request.slice(0, mark)
  const suffix = request.slice(mark + 1)

  if (
    mark > 0 &&
    suffix.startsWith(' ') &&
    suffix.trim() &&
    !/[.!;"“”]/u.test(prompt) &&
    !/\b(?:consulte|use|busque|depois|tambem|then|also)\b/u.test(prompt)
  )
    request = suffix.trimStart()
  if (
    /^(?:please )?use only (?:the )?(?:attached (?:file|pdf|spreadsheet|document)|attachment)\b/u.test(
      request,
    )
  )
    return !/\b(?:and|or|then|also|plus|alongside)\b/u.test(request)

  const verb = sourceVerb.exec(request)?.[0] ?? /^(?:baseie-se|considerando) /u.exec(request)?.[0]

  if (!verb) return false
  const prefix = /^(?:apenas|somente|so|exclusivamente) n?[oa]s? /u.exec(
    request.slice(verb.length),
  )?.[0]

  if (!prefix) return false
  const target = request.slice(verb.length + prefix.length)
  const item =
    /^(?:anexos?|mensage(?:m|ns) anterior(?:es)?)\b/u.exec(target)?.[0] ??
    attachedItem(target) ??
    /^arquivos?\b/u.exec(target)?.[0]

  if (!item) return false
  const rest = target.slice(item.length)

  // Do not treat a list or a subsequent instruction as exclusive.
  if (
    /\b(?:depois (?:consulte|use|busque)|tambem (?:na|no|use|consulte)|e (?:consulte|busque|use))\b/u.test(
      rest,
    )
  )
    return false
  const next = /^[,;] (?:(?:as?|os?|minhas?) )?([a-z]+)/u.exec(rest)?.[1]

  if (next && (areas.has(next) || next === 'memoria' || next === 'memorias')) return false

  return /^(?:[.,:!?]| para | e (?:diga|responda|mostre|informe) |$)/u.test(rest)
}

function ignoreHistory(request: string) {
  const verb = /^(?:ignore|desconsidere) /u.exec(request)?.[0]

  if (!verb) return false
  const object = request.slice(verb.length)

  if (/^tudo (?:o )?que (?:salvou|guardou|armazenou) sobre (?:mim|meus? |minhas? )/u.test(object))
    return true
  const clause = object.split(/[.,:!]/u, 1)[0] ?? ''
  const [first, second, more] = clause.replace(/^(?:[ao]s?|minhas?|meu) /u, '').split(' e ', 3)

  if (more !== undefined) return false
  if (second !== undefined && !/^(?:as |o )?(?:memorias?|historico)(?: salvas?)?$/u.test(second))
    return false

  return /^(?:historico|memorias?)(?: salvas?| pessoais?| de conversas?| anterior)?$/u.test(
    first ?? '',
  )
}

// Only a direct instruction can restrict a source. A mention of an attachment,
// a quoted instruction, or a request not to ignore a memory is not enough.
function sourceDirective(request: string) {
  return (
    documentOnly(request) ||
    ignoreHistory(request) ||
    /^n[ao]s? (?:wiki|notas?|crm|caderno|agenda|anexos?) e (?:so|somente|apenas) nel[ae]s?\b/u.test(
      request,
    ) ||
    /^sem (?:usar|consultar) (?:os )?dados (?:salvos|armazenados) sobre mim/u.test(request)
  )
}

export function limitedSource(q: string) {
  const request = q.replace(/^por favor,? /u, '')

  if (sourceDirective(request)) return true
  const tokens = q.split(/[^a-z']+/u)

  return tokens.some((word, i) => {
    let pos = i + 1

    if (deny.has(word) || (word === 'not' && tokens[i - 1] === 'do')) {
      if (lookup.has(tokens[pos] ?? '')) pos++
      if (articles.has(tokens[pos] ?? '')) pos++
      if (articles.has(tokens[pos] ?? '')) pos++

      return excluded.has(tokens[pos] ?? '')
    }
    if (!exclusive.has(word)) return false
    for (let j = 0; j < 3 && prepositions.has(tokens[pos] ?? ''); j++) pos++
    const area = tokens[pos]

    if (areas.has(area ?? '')) return true
    if (
      (area === 'memoria' || (area === 'memorias' && sourceVerb.test(request))) &&
      ['do', 'da'].includes(tokens[pos + 1] ?? '') &&
      shared.has(tokens[pos + 2] ?? '')
    )
      return true
    if (word === 'only' && areas.has(tokens[i - 1] ?? '')) return true

    return (
      areas.has(tokens[i - 1] ?? '') &&
      ['na', 'no', 'nas', 'nos'].includes(tokens[i - 2] ?? '') &&
      /\b(?:apenas|somente)(?:[.,?!]|$)/u.test(q)
    )
  })
}
