// MEP-2398: "Vou conferir as vendas." promises an answer. It is not one.

const LEAD = String.raw`(?:(?:ok|okay|certo|claro|beleza|perfeito|entendi|pode deixar|(?:só )?um (?:momento|instante)|sure|got it|alright|of course|certainly|one moment|vale|listo|perfecto|entendido|un momento)[,.!…]*\s+)*`

const START = [
  // Portuguese
  String.raw`(?:eu )?(?:já )?(?:vou|irei|deix[ae](?:-me| eu| que eu)?|vamos) (?:(?:já|só|agora|aqui|então|primeiro|rapidamente) )*(?:confer(?:ir|i-l[oa]s?)|verific(?:ar|á-l[oa]s?)|checar|consultar|pesquisar|procurar|buscar|analisar|olhar|ver|dar uma (?:olhada|conferida|verificada))`,
  String.raw`(?:já )?(?:estou|tô) (?:conferindo|verificando|checando|consultando|pesquisando|procurando|buscando|analisando|olhando|vendo)`,
  // English
  String.raw`(?:i['’]ll|i will|i['’]m going to|let me|let['’]s) (?:(?:just|quickly|now|first|go|and) )*(?:check|verify|look|search|review|see|find out|take a (?:quick |closer )?look)`,
  String.raw`i['’]m (?:checking|verifying|looking|searching|reviewing)`,
  // Spanish
  String.raw`(?:ya )?(?:voy a|vamos a|d[eé]jame|d[eé]jeme|perm[ií]teme) (?:(?:ahora|primero|r[aá]pidamente) )*(?:revisar|comprobar|verificar|consultar|buscar|mirar|ver|echar un vistazo)`,
  String.raw`(?:ya )?estoy (?:revisando|comprobando|verificando|consultando|buscando|mirando)`,
].join('|')

const PROMISE = new RegExp(String.raw`^${LEAD}(?:${START})(?!\p{L})(?<rest>.*)$`, 'iu')
/** "na sexta", "à tarde", "in ten minutes": when the agent will do it. "As vendas de sexta" is what it looks up. */
const LATER = [
  String.raw`de novo|novamente|(?:n[ao]|nest[ae]|ness[ae]|est[ae]|ess[ae]|até(?: [ao])?|próxim[ao]) (?:segunda|terça|quarta|quinta|sexta|sábado|domingo|semana|mês)(?!\s+(?:aba|coluna|linha|página|parte|planilha|opção|etapa|versão))|(?<!d[aeo] )(?:segunda|terça|quarta|quinta|sexta)-feira|(?:semana|mês) que vem|(?<!do )dia \d|daqui a|(?:à|esta|nesta|pela|de) (?:tarde|noite|manhã|madrugada)|n?o (?:fim|final) d[eoa] (?:dia|tarde|semana|mês|expediente)|em (?:\p{L}+ |\d+ ){1,2}(?:minutos?|horas?|dias?|semanas?|meses)`,
  String.raw`again|(?:on |by |this )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?!['’]|\s+\p{L})|(?:this|in the|over the) (?:week|weekend|morning|afternoon|evening)(?!['’])|at noon|in (?:\p{L}+ |\d+ ){1,3}(?:minutes?|hours?|days?|weeks?|months?)`,
  String.raw`de nuevo|otra vez|nuevamente|(?:el|este|hasta el|próximo) (?:lunes|martes|miércoles|jueves|viernes|sábado|domingo|día \d|fin de semana)|(?:la )?(?:próxima semana|semana que viene)|(?:esta|por la|de) (?:tarde|noche|mañana)|al final del? (?:día|mes|semana)|(?:en|dentro de) (?:\p{L}+ |\d+ ){1,2}(?:minutos?|horas?|días?|semanas?|meses)`,
].join('|')

/** A set time, a condition, a caveat or a second thought: the sentence may be the whole answer. */
const SAYS_MORE = new RegExp(
  String.raw`[.!?…:;]\s+\S|\?|\n|\d(?:h|:\d)|(?<!\p{L})(?:às|a las|at) \d|(?<!\p{L})(?:${[
    LATER,
    'amanhã|depois|mais tarde|hoje|quando|assim que|após|enquanto|se precisar|todos?|todas?|cada|sempre|diariamente|mas|porque|pois|com (?:ele|ela|eles|elas|você)',
    'tomorrow|later|today|tonight|when|once|after|until|next|every|daily|always|but|because|with (?:you|them|him|her)',
    'mañana|después|luego|más tarde|hoy|cuando|cada|siempre|pero|porque',
  ].join('|')})(?!\p{L})`,
  'iu',
)
/** What may follow the comma of a plain promise: the wait, never a finding. */
const WAIT =
  /,\s*(?:(?:só )?um (?:momento|instante|minuto)|já volto|one (?:moment|sec(?:ond)?)|un momento)[.!…]*$/iu
const MAX_CHARS = 160

/** Whether the text only says the agent is about to look something up. */
export function onlyPromises(text: string): boolean {
  const sentence = text.trim().replace(WAIT, '')
  const rest = sentence.length <= MAX_CHARS ? PROMISE.exec(sentence)?.groups?.rest : undefined

  return rest !== undefined && !rest.includes(',') && !SAYS_MORE.test(rest)
}
