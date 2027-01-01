// A number or a colour in a different sentence of a long note may be about a
// different person or item. Check the requested field near the strongest topic.
import { groupScore } from './memory-question-terms'
import { normalize, terms } from './notebooks/terms'

const generic = new Set(
  'o a um uma os as e de da do dos das em no na ao aos nos nas para por com que qual quais quanto quantos quantas como quando onde quem meu meus minha minhas eu seu sua ele ela tem foi sao era esta ser costumo preciso vou uso fica hora horas horario tempo duracao frequencia dia semana valor preco custo custa custam custou cor formato arquivo fonte telefone numero nome'.split(
    ' ',
  ),
)

// Preserve the branch of a family relationship. "Mãe do meu pai" and
// "mãe da minha mãe" are different people even if both match "avó".
export function grandparent(query: string) {
  const clean = normalize(query)
  const chain = /\b(pai|mae) d[aoe] (?:minha |meu )?(pai|mae)\b/u.exec(clean)
  const direct = /\bavo (?:por parte de (pai|mae)|([pm])atern([oa]))\b/u.exec(clean)

  if (!chain && !direct) return
  const paternal = chain ? chain[2] === 'pai' : direct?.[1] === 'pai' || direct?.[2] === 'p'
  const ending = chain
    ? chain[1] === 'pai'
      ? 'o'
      : 'a'
    : (direct?.[3] ??
      (/\bavo\u0302 /iu.test(query.normalize('NFD'))
        ? 'o'
        : /\bavo\u0301 /iu.test(query.normalize('NFD'))
          ? 'a'
          : undefined))

  if (!ending) return

  return (paternal ? 'patern' : 'matern') + ending
}

export function localAnswers(query: string, groups: string[][][]) {
  const lexical = (word: string) =>
    word.length > 3 ? word.replace(/[aeo]s$/u, (s) => s.slice(0, 1)) : word
  const focus = terms(query)
    .filter((word) => word.length > 2 && !generic.has(word))
    .map(lexical)

  // Reuse the question's aliases when the subject has another spelling in
  // the note. A time in another sentence still can't qualify that subject.
  const aliases = groups
    .filter(
      (group) => group.length > 1 && group.flat().some((word) => focus.includes(lexical(word))),
    )
    .map((group) => group.map((option) => option.map(lexical)))

  if (/\b(?:mercado de trabalho|inicio (?:da|de) carreira)\b/u.test(query))
    focus.push('emprego', 'carreira', 'cargo', 'profissao')

  return (body: string) => {
    if (!focus.length || !/[.!?]\s/u.test(body)) return body
    const parts = body.split(/(?<!\bav|\bsr|\bsra|\bdr|\bdra)[.!?]\s+/u)
    const ranked = parts.map((s, i) => {
      const words = new Set(terms(s).map(lexical))
      const score = focus.filter((word) => words.has(word)).length + groupScore(aliases, words)

      // Keep an immediate continuation when it names no new subject.
      const next = parts[i + 1] ?? ''
      const follow =
        /^(?:o )?(?:valor|custo|preco)(?: mensal| anual| unitario)? (?:e |fica |sera |de )/u.test(
          next,
        ) || /^(?:ele|ela|isso|seu|sua|fica|comeca|custa|ocorre|acontece|e |sao |\d)\b/u.test(next)

      return { score, text: follow ? s + '. ' + next : s }
    })
    const best = Math.max(...ranked.map(({ score }) => score))

    if (!best) return ''

    return ranked
      .filter(({ score }) => score === best)
      .map(({ text }) => text)
      .join('. ')
  }
}

function anySignal(...signals: RegExp[]) {
  return { test: (text: string) => signals.some((signal) => signal.test(text)) }
}

const tone = anySignal(
  /\b(?:cor\b|cores\b|tom de|tonalidade|azul|verde|vermelh|amarel|rox|branc|pret|marrom|cinza)/u,
  /\b(?:rosa\b|laranja|lilas|bege|pratead|dourad|colorid|creme\b|marfim|violeta|anil\b|mostarda)/u,
  /\b(?:turquesa|magenta|ciano|purpura|escarlate|salmao|caramelo|vinho\b|grafite|bordo\b|ocre\b|coral\b|prata\b|cobre\b|terracota)/u,
)
const monetary = anySignal(
  /\b(?:custa|custou|custo|paguei|pago|cobr[ao]|gastei|preco|reais|real|dolar|euro)|[$€£]/u,
  /\b(?:gratis|gratuit|sem cobranca|cortesia|por conta da casa|zero|tarifa|valor)/u,
)
const format = anySignal(
  /\b(?:formato|arquivo|extensao|pdf|od[tsp]|docx?|xlsx?|pptx?|csv|txt|md|word|excel)\b/u,
  /\b(?:html?|xml|json|jpe?g|png|svg|zip|mp[34])\b/u,
)
const detail: [RegExp, { test(text: string): boolean }][] = [
  [/^(?:qual (?:e |era )?(?:a )?cor|de que cor)\b/u, tone],
  [
    /^(?:qual (?:e )?o (?:preco|custo)|quanto (?:custa|custou|custam|gasto|gastei|pago|pagamos))\b/u,
    monetary,
  ],
  [/\b(?:e[- ]?mail|endereco eletronico)\b/u, /@|\b(?:e[- ]?mail|endereco eletronico)\b/u],
  [/\b(?:formato de arquivo|extensao do arquivo)\b/u, format],
  [
    /^(?:qual (?:e )?a |que )?(?:fonte|tipografia)\b/u,
    /\b(?:fonte|tipo de letra|tipograf|familia tipograf)/u,
  ],
  [
    /\b(?:onde|parte|posicao)\b.*\bassinatura\b/u,
    /\b(?:lugar|local|posicao|rodape|cabecalho|margem|lado|fim|final|inicio|centro|canto|acima|abaixo|junto|antes|depois|pagina|linha|topo)\b/u,
  ],
  [
    /^(?:qual (?:e )?o )?(?:telefone|celular|whatsapp)\b/u,
    /(?:\d[ .()-]?){7}|\b(?:telefone|celular|whatsapp|fone|ramal)\b/u,
  ],
  [
    /^(?:qual (?:e )?o |que )pseudonimo\b/u,
    /\b(?:pseudonimo|apelido|assino como|nome artistico|codinome|nome de autor)\b/u,
  ],
  [
    /^(?:qual (?:e )?o (?:salario|salario mensal)|quanto (?:ganha|recebe))\b/u,
    /\b(?:salario|remuneracao|ganha|recebe|reais|dolar|euro)|[$€£]/u,
  ],
  [/^em (?:que|qual) ano\b/u, /\b(?:ano|19\d\d|20\d\d|seculo|decada)\b/u],
]

export function detailSignals(query: string) {
  return detail.filter(([request]) => request.test(query)).map(([, signal]) => signal)
}

// Keyword searches can omit the question words. If a document type has a
// narrower qualifier, don't let a generic format outrank the specific record.
const unqualified = new Set(
  'formato arquivo extensao tipo envio enviar prefiro preferencia gosto escolher escolhi salvamento salvo sempre uso usar documento documentos final'.split(
    ' ',
  ),
)

const fileFormat =
  /\b(?:formato|extensao|pdf|docx?|xlsx?|csv|ods|odt|pptx?|markdown|png|jpeg|json|txt|html)\b/u

export function preferSpecificFormat<T>(query: string, rows: T[], read: (row: T) => string) {
  if (!fileFormat.test(normalize(query))) return rows
  const words = (s: string) =>
    new Set(
      terms(s)
        .filter(
          (w) => w.length >= 3 && !generic.has(w) && !unqualified.has(w) && !fileFormat.test(w),
        )
        .map((w) => w.replace(/([aeo])s$/u, '$1')),
    )
  const focus = words(query)

  if (focus.size < 2 || rows.length < 2) return rows
  const scored = rows.map((row) => {
    const matches = words(read(row))

    return { row, score: [...focus].filter((w) => matches.has(w)).length }
  })
  const best = Math.max(...scored.map(({ score }) => score))

  if (best < 2) return rows
  const strongest = scored.filter(({ score }) => score === best).map(({ row }) => row)

  // A generic format for a document class says nothing about its subtype.
  // Keep a less specific record when it still names a qualified subtype.
  if (!strongest.some((row) => fileFormat.test(normalize(read(row)))))
    return [
      ...strongest,
      ...scored.filter(({ score }) => score >= 2 && score < best).map(({ row }) => row),
    ]

  return strongest
}
