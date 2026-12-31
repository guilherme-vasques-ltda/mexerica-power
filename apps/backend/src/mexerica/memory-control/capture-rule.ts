// Only complete statements. Never mine a fragment of a longer request.
import { emailsOf, phonesOf } from '../personal-areas-tools/same-person'

export const AUTO_TAG = 'Auto adicionado'

export type Capture =
  | { area: 'memory'; text: string }
  | { area: 'notes'; title: string; text: string }
  | { area: 'people'; name: string; contact: string; text: string }

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const preferences = [
  /^prefiro respostas (?:curtas|diretas|detalhadas|em topicos|em portugues|em ingles)$/u,
  /^prefiro (?:receber )?(?:resumos|relatorios) (?:semanais|mensais|por e-mail|em pdf)$/u,
  /^prefiro (?:o )?modo (?:claro|escuro)$/u,
  /^i prefer (?:short answers|concise replies|detailed answers|bullet points|weekly summaries|monthly reports|dark mode|light mode|replies in (?:english|portuguese))$/u,
  /^nao gosto de (?:respostas (?:longas|curtas|prolixas)|e-mails promocionais|notificacoes|mensagens de audio|emojis)$/u,
  /^nao gosto de (?:reunioes (?:cedo|pela manha|a tarde)|(?:o )?modo (?:escuro|claro))$/u,
]
const habit =
  /^(?:faco|tenho|reviso|envio|preparo|leio|organizo|planejo) (?:a |o |as |os )?(?:reuniao de equipe|reunioes|relatorios|resumos|planejamento|revisao semanal|agenda|e-mails|tarefas)$/u
const week =
  / (?:tod[ao]s? |as |nas )(?:[ao]s? )?(?:segunda|terca|quarta|quinta|sexta)s?(?:-feiras?)?$/u
const hour = / as (?:[01]?\d|2[0-3])h(?:[0-5]\d)?$/u

function routine(text: string) {
  const value = text.replace(/^(?:costumo |sempre )/u, '').replace(hour, '')
  const action = value.replace(week, '').replace(/ (?:todos os dias|diariamente)$/u, '')

  return value !== action && (habit.test(action) || action === 'corro' || action === 'treino')
}

// The only open fields are a short proper name and one verified contact.
const rejected = [
  'ignor exclu apagu lembre esque salv guard registr memori instr nunca nao token password senh chave secret segredo',
  'temporari teste talvez amanha depois hoje agora apenas jamais provavelmente possivelmente acesso auth privad',
  'unico unica rascunho chuto hipotese saude medic relig sexual politic doenc diagnostic cpf bancari identidade',
  'segundo parece disse falou contou pode acho creio informou citou suponho diz enviou exemplo corrij ajust atualiz',
  'conforme possivel acredito imagino hipotetic caso condic anonimo remova probabilidade',
].flatMap((line) => line.split(' '))

function suspect(text: string) {
  const value = fold(text)

  return (
    /^(?:se|sera|era|eu|nos|ele|ela|por|para|antes|depois|provavel|acho) /u.test(value) ||
    rejected.some((word) => value.includes(word))
  )
}
const teamChoice = /^(?:decidimos|decidi|ficou decidido que vamos) (?:usar|adotar) (?:o |a )?(.+)$/u
const purpose =
  / para (?:o |a )?(?:design|planejamento|desenvolvimento|pagamentos|gestao|documentacao|relatorios)$/u
const delivery =
  /^ficou decidido que a entrega do projeto (\p{Lu}\p{L}{1,24}) sera na (?:segunda|terca|quarta|quinta|sexta)(?:-feira)?$/iu
const product =
  /^(?:figma|notion|slack|typescript|github|kanban|scrum|linear|pix|pdf|postgresql|mongodb)$/iu
const proper = /^\p{Lu}\p{L}{1,30}(?: \p{Lu}\p{L}{1,20})?$/u

function decision(text: string) {
  const value = fold(text).replace(hour, '')

  if (suspect(value)) return false
  if (delivery.test(value)) return true
  const tool = teamChoice.exec(value)?.[1]

  if (!tool) return false
  if (product.test(tool)) return true
  const purposeAt = tool.search(purpose)
  const project = tool.indexOf(' no projeto ')

  if (purposeAt < 0 && project < 0) return false
  if (project >= 0 && !proper.test(text.slice(value.indexOf(' no projeto ') + 12))) return false
  const start = value.length - tool.length

  return proper.test(text.slice(start, start + (project >= 0 ? project : purposeAt)))
}

const facts = [
  /^e (?:minha |meu |a |o )?(?:cliente|fornecedora?|colega|soci[oa]|designer|gerente|parceir[oa])$/u,
  /^e (?:minha |meu |a |o )?(?:engenheir[ao]|arquitet[ao]|contador[ao]?|advogad[ao])$/u,

  /^prefere (?:contato por |receber )?(?:e-mail|email|whatsapp|telefone|ligacoes|mensagens|relatorios (?:em pdf|semanais))$/u,
]
const business =
  /^(?:compras|vendas|marketing|pagamentos|contratos|financeiro|design|operações|relatórios|artes)$/iu
const oversees = /^(?:cuida d[ao]s?|é responsável pel[ao]s?|aprova(?: [ao]s?)?) (.+)$/iu

function validFact(text: string) {
  const object = oversees.exec(text)?.[1]

  return object ? business.test(object) : facts.some((pattern) => pattern.test(fold(text)))
}
const namePattern = /^\p{Lu}\p{Ll}{1,29}(?: (?:d[aeo]s? )?\p{Lu}\p{Ll}{1,29}){0,4}$/u
const wrapped = /^(.{2,90}) (?:\(([^()]{5,120})\)|<([^<>]{5,120})>) (.+)$/u
const plain = /^(.{2,90}?),? ([\w.+-]+@[\w.-]{3,90}|\+?\d{10,15}),? (.+)$/u
const connector = /,? (?:com (?:o )?(?:e-mail|email|telefone|celular) |cujo e-mail é )/u

function person(text: string): Capture | undefined {
  if (suspect(text)) return
  const direct = /^(?:[Oo] contato |[Aa] pessoa )?([\w.+-]+@[\w.-]+) (.+)$/u.exec(text)

  if (direct && emailsOf(direct[1])[0] && direct[2] && validFact(direct[2]))
    return { area: 'people', name: '', contact: String(direct[1]).toLowerCase(), text: direct[2] }
  const normalized = text.replace(/^[aAoO] /u, '')
  const given = wrapped.exec(normalized)
  const natural = plain.exec(normalized.replace(connector, ' '))
  const name = given?.[1] ?? natural?.[1]
  const address = given?.[2] ?? given?.[3] ?? natural?.[2]
  const detail = given?.[4] ?? natural?.[3]

  if (
    name &&
    /^(?:Corrijo|Corrija|Se|Segundo|Suponho|Imagine|Provavelmente|Dizem|Parece|Pela|Conforme) /iu.test(
      name,
    )
  )
    return
  if (!name || !namePattern.test(name) || !address || !detail || !validFact(detail)) return
  const email = emailsOf(address)[0]
  const phone = phonesOf(address)[0]

  if (
    !(email && email === address.toLowerCase()) &&
    !(phone && phone.length >= 10 && /^\+?[1-9]\d{9,14}$/u.test(address))
  )
    return

  return { area: 'people', name, contact: email ?? address, text: detail }
}

export function classifyCapture(raw: string): Capture | undefined {
  if (raw.length > 260 || raw !== raw.normalize('NFKC') || /[\p{C}\p{Zl}\p{Zp}]/u.test(raw)) return
  const text = raw.trim().replace(/\.$/u, '')

  if (!text) return
  const value = fold(text).replace(/^eu /u, '')

  if (preferences.some((pattern) => pattern.test(value)) || routine(value))
    return { area: 'memory', text: raw.trim() }
  if (decision(text)) return { area: 'notes', title: text, text }

  return person(text)
}
