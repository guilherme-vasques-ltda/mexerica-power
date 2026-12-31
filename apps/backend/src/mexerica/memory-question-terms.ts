import { recallAlternatives } from './memory-guidance'
import { normalize, terms } from './notebooks/terms'

// Each group is required. Alternatives inside it can be single words or whole phrases.
const weekday = 'segunda terca quarta quinta sexta sabado domingo'.split(' ')
const vocabulary = [
  ...weekday.map((day) => [day, `${day}s`]),
  ['on call', 'plantão', 'oncall'],
  ['backup', 'cópia de segurança', 'cópias de segurança'],
  ['nf', 'nota fiscal'],
  ['read', 'leitura'],
  ['quer', 'pede'],
  ['deploy', 'implantação', 'publicar'],
  ['app', 'aplicativo'],
  ['rollback', 'reverter', 'reversão'],
  ['agora', 'atual'],
  ['em atraso', 'atrasado', 'atrasada', 'atrasados', 'atrasadas'],
  ['devolver', 'devolução'],
  ['expediente noturno', 'turno da noite', 'turno noturno'],
  ['checagem', 'conferência', 'verificação'],
  ['grava', 'gravar'],
  ['reunião', 'reuniões', 'meeting', 'call'],
  ['anexo', 'anexos'],
  ['envio', 'enviar', 'enviada', 'enviado'],
  ['impressão', 'imprimir'],
  ['limite de gastos', 'teto de gastos', 'limite de despesas', 'teto de despesas'],
  ['inscrever', 'me inscrever', 'se inscrever', 'inscrição', 'inscrições'],
  ['dados originais', 'arquivos originais', 'dados brutos', 'arquivos brutos', 'dados primários'],
  ['entrega', 'entregas'],
  ['comentar', 'comentário', 'comentários'],
  ['fuso', 'fuso horário', 'zona de tempo', 'time zone'],
]

export const synonyms = new Map(
  vocabulary.flatMap((group) => group.map((word) => [normalize(word), group] as const)),
)

export function possiblePlaces(location: string, travel?: Map<string, string[]>) {
  if (weekday.includes(location)) return [location, `${location}s`]

  return travel?.get(location) ?? terms(location)
}

export function choices(word: string, body: string) {
  // A collection question can refer to overdue amounts without spelling out
  // the invoice. Keep ordinary uses of the verb and late deliveries separate.
  if (
    /^(?:cobra|cobrar|cobranca)$/u.test(word) &&
    /\b(?:cobra|cobrar|cobranca) (?:d?[oa]s? )?atrasad[oa]s\b/u.test(body)
  )
    return ['cobra', 'cobrar', 'cobrança', 'recebíveis', 'pagamentos', 'faturas', 'parcelas'].map(
      terms,
    )
  const options = synonyms.get(word) ?? [word]

  return [...new Set([...options, ...recallAlternatives(word)])].map(terms)
}

// A negative question never goes to the encoder. Only retry a narrow lexical
// form when we can require the restriction AND every other content group.
export function constrainedQuestion(clean: string) {
  const privacy = /\bsem (?:(?:me |se )?identificar|identificacao)\b/u

  if (/^(?:posso|consigo|como|da para|podemos) /u.test(clean) && privacy.test(clean))
    return {
      body: clean.replace(privacy, '').replace(/^(?:consigo|da para) /u, ''),
      required: [
        'sem identificar',
        'sem identificação',
        'anônimo',
        'anônima',
        'anônimos',
        'anônimas',
        'anonimamente',
        'anonimato',
      ],
    }
  const time = /^(?:quando|em (?:que|qual) dias?(?: da semana)?) /u

  if (time.test(clean) && /\bnao /u.test(clean)) {
    const preference = /\bnao (?:quero|queremos) /u
    const body = clean.replace(time, '')

    return preference.test(body)
      ? {
          body: body.replace(preference, ''),
          required: ['não quero', 'não queremos', 'evito', 'evitamos'],
        }
      : {
          body: body.replace(/\bnao /u, ''),
          required: ['não', 'nunca', 'exceto', 'salvo', 'exceção'],
        }
  }

  return { body: clean }
}

// Only a mode of travel can turn a vehicle name into an action. A bicycle
// colour or a car price must remain literal in other questions.
const modes = [
  ['bicicleta', 'bike', 'pedalo', 'pedalando', 'pedalar'],
  ['carro', 'automovel', 'dirijo', 'dirigindo', 'dirigir'],
  ['pe', 'caminho', 'caminhando', 'caminhar'],
  ['onibus', 'autocarro'],
  ['moto', 'motocicleta'],
]

// In a question about a trip or a seat, distinguish the requested attribute
// from its destination. A different location must still match by name.
export function journey(query: string) {
  const trip = /^como (?:eu )?(vou|viajo|chego) /u.exec(query)
  const verb = trip?.[1] ?? /^onde (?:eu )?(sento|sentar) /u.exec(query)?.[1]
  const destination = /^(?:(?:de [a-z]+|a pe) )?(?:ao|a|ate|para|pra|pro|na|no) /u

  if (!verb || (trip && !destination.test(query.slice(trip[0].length)))) return
  const alternatives = new Map<string, string[]>()
  const mode = trip && /\b(?:de ([a-z]+)|a (pe))\b/u.exec(query)
  const vehicle = mode && (mode[1] ?? mode[2])
  const forms = vehicle && modes.find((group) => group.includes(vehicle))

  if (vehicle && forms) alternatives.set(vehicle, forms)

  alternatives.set(
    verb,
    trip
      ? 'vou chego viajo ir chegar trajeto transporte deslocamento conducao dirijo caminho pedalo pedalando pedalar dirigindo dirigir caminhando caminhar pego'.split(
          ' ',
        )
      : ['sento', 'sentar', 'assento', 'cadeira', 'mesa'],
  )
  const workplace = ['trabalho', 'escritorio', 'firma', 'empresa', 'emprego']

  for (const word of workplace) alternatives.set(word, workplace)

  return alternatives
}

// A destination alone cannot tell us how a person gets there. Common
// verbs like "vou" and "pego" also occur in unrelated activities.
function movement(text: string) {
  return (
    /\b(?:trajeto|transporte|deslocamento|conducao|pedalo|pedalando|pedalar)\b/u.test(text) ||
    /\b(?:vou|viajo|chego|ir|chegar|dirijo|caminho|dirigindo|dirigir|caminhando|caminhar) (?:ao|a|ate|para|pra|pro|na|no|de)\b/u.test(
      text,
    ) ||
    /\bpego (?:o |a |um |uma )?(?:metro|trem|onibus|taxi|carona|barco|bonde)\b/u.test(text)
  )
}

// A matching exclusion from an unrelated sentence is not evidence. Keep
// this check shared by the notebook, search tool and opt-in recall.
export function restrictedAnswer(query: string, groups: string[][][]) {
  if (groups.length < 2) return
  const clean = normalize(query)
  const trip = clean.startsWith('como ') && journey(clean)

  if (!trip && !/\b(?:nao|sem)\b/u.test(clean)) return

  return (text: string) =>
    text.split(/[.!?;]\s+/u).some((sentence) => {
      const words = new Set(terms(sentence))

      return groupScore(groups, words) === groups.length && (!trip || movement(normalize(sentence)))
    })
}

export function groupScore(groups: string[][][], words: Set<string>) {
  return groups.filter((group) => group.some((option) => option.every((word) => words.has(word))))
    .length
}
