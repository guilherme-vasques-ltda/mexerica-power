// The words of BERGA's routing receipts and refusals, in Portuguese or English.
import { AppError } from '@/lib/errors'

export type RouteLocale = 'pt' | 'en'

export const routeLocale = (locale?: string): RouteLocale =>
  !locale || /^pt/iu.test(locale) ? 'pt' : 'en'

export type RouteRefusalCode =
  | 'not_own_bot'
  | 'not_a_bot'
  | 'bot_archived'
  | 'runtime_missing'
  | 'runtime_not_allowed'
  | 'runtime_unavailable'
  | 'usage_limit'
  | 'model_not_allowed'
  | 'run_ceiling'
  | 'spend_ceiling'
  | 'spend_unmeasured'
  | 'spend_unread'

export function refuse(code: RouteRefusalCode, message: string): AppError {
  return new AppError(code === 'not_own_bot' ? 403 : 409, 'berga_route_refused', message, {
    reason: code,
  })
}

/** `lead` and `value` together, or nothing without a value. */
const suffix = (lead: string, value?: string) => (value ? lead + value : '')

const PT = {
  not_own_bot: () => 'Só os seus próprios Bots deste time executam trabalho do Berga.',
  not_a_bot: () => 'Esta conversa não é um Bot especialista.',
  bot_archived: (bot: string) => `${bot} está arquivado. Restaure-o antes de delegar.`,
  runtime_missing: (bot: string) =>
    `${bot} não tem uma máquina para rodar. Escolha uma máquina para ele antes de delegar.`,
  runtime_not_allowed: (bot: string, target: string) =>
    `A regra de ${bot} não permite rodar em ${target}. Peça ao dono para incluir essa máquina na regra.`,
  runtime_unavailable: (target: string, why: string) => `${target} não pode rodar agora: ${why}`,
  usage_limit: (target: string, at?: string) =>
    `${target} atingiu o limite de uso${suffix(' até ', at)}. Nenhuma outra máquina equivalente está autorizada.`,
  model_not_allowed: (bot: string, model: string, allowed: string) =>
    `A regra de ${bot} não permite o modelo ${model}. Permitidos: ${allowed}.`,
  run_ceiling: (bot: string, max: number) =>
    `${bot} já usou as ${String(max)} execuções do mês permitidas pela regra.`,
  spend_ceiling: (bot: string, used: string, max: string) =>
    `${bot} já gastou ${used} de ${max} permitidos no mês.`,
  spend_unmeasured: (bot: string, turns: number) =>
    `O teto de gasto de ${bot} não pode ser conferido: ${String(turns)} ${turns === 1 ? 'trabalho deste mês não informou' : 'trabalhos deste mês não informaram'} o custo. Use um teto de execuções.`,
  spend_unread: (bot: string) =>
    `O teto de gasto de ${bot} não pôde ser conferido agora, então nada começou. Tente de novo ou use um teto de execuções.`,
  usageRead: (percent: number) => `${String(percent)}% do limite usado`,
  usageUnread: 'uso atual não informado',
  overCeiling: 'começou acima do teto porque você pediu',
  sharedWith: (list: string) => `limite dividido com ${list}`,
  alternatives: (list: string) => ` Alternativas que exigem sua confirmação: ${list}.`,
  runsOn: (bot: string, target: string) => `${bot} roda em ${target}`,
  byStep: 'pedido explícito',
  byRule: 'regra do bot',
  byOwn: 'máquina do próprio bot',
  fallback: (first: string, why: string) =>
    `reserva autorizada pela regra (${first} indisponível: ${why})`,
  model: (model: string, why: string) => `modelo ${model} (${why})`,
  botModel: (model?: string) => (model ? `modelo atual do bot (${model})` : 'modelo atual do bot'),
  agentModel: 'modelo padrão do agente',
  effort: (effort: string) => `esforço ${effort}`,
  runs: (used: number, max: number) => `execução ${String(used)} de ${String(max)} no mês`,
  spend: (used: string, max: string) => `gasto medido ${used} de ${max}`,
  usageLimit: 'limite de uso atingido',
  notListed: 'não está entre as suas máquinas neste time.',
  blockedOffline: 'o computador está desligado ou desconectado. Dá para retomar quando ele voltar.',
  blockedSignedOut: 'o agente está sem login nesse computador.',
  blockedRefused: 'o provedor recusou o login do agente no último turno.',
  specialist: 'Bot especialista',
}

const EN: typeof PT = {
  not_own_bot: () => "Only your own Bots in this team run Berga's work.",
  not_a_bot: () => 'This conversation is not a specialist Bot.',
  bot_archived: (bot) => `${bot} is archived. Restore it before delegating.`,
  runtime_missing: (bot) => `${bot} has no machine to run on. Pick one for it before delegating.`,
  runtime_not_allowed: (bot, target) =>
    `${bot}'s rule does not allow running on ${target}. Ask its owner to add that machine to the rule.`,
  runtime_unavailable: (target, why) => `${target} cannot run now: ${why}`,
  usage_limit: (target, at) =>
    `${target} reached its usage limit${suffix(' until ', at)}. No equivalent machine is allowed.`,
  model_not_allowed: (bot, model, allowed) =>
    `${bot}'s rule does not allow the model ${model}. Allowed: ${allowed}.`,
  run_ceiling: (bot, max) =>
    `${bot} already used the ${String(max)} runs its rule allows this month.`,
  spend_ceiling: (bot, used, max) =>
    `${bot} already spent ${used} of the ${max} allowed this month.`,
  spend_unmeasured: (bot, turns) =>
    `${bot}'s spend ceiling cannot be checked: ${String(turns)} ${turns === 1 ? 'run' : 'runs'} this month reported no cost. Use a run ceiling.`,
  spend_unread: (bot) =>
    `${bot}'s spend ceiling could not be checked now, so nothing started. Try again or use a run ceiling.`,
  usageRead: (percent) => `${String(percent)}% of the limit used`,
  usageUnread: 'current usage not reported',
  overCeiling: 'started over the ceiling because you asked',
  sharedWith: (list) => `limit shared with ${list}`,
  alternatives: (list) => ` Alternatives that need your confirmation: ${list}.`,
  runsOn: (bot, target) => `${bot} runs on ${target}`,
  byStep: 'explicit request',
  byRule: "Bot's rule",
  byOwn: "the Bot's own machine",
  fallback: (first, why) => `fallback allowed by the rule (${first} unavailable: ${why})`,
  model: (model, why) => `model ${model} (${why})`,
  botModel: (model) => (model ? `the Bot's current model (${model})` : "the Bot's current model"),
  agentModel: "the agent's default model",
  effort: (effort) => `effort ${effort}`,
  runs: (used, max) => `run ${String(used)} of ${String(max)} this month`,
  spend: (used, max) => `measured spend ${used} of ${max}`,
  usageLimit: 'usage limit reached',
  notListed: 'it is not one of your machines in this team.',
  blockedOffline: 'the computer is off or disconnected. It can resume once it is back.',
  blockedSignedOut: 'the agent is signed out on that computer.',
  blockedRefused: "the provider refused the agent's sign-in on its last turn.",
  specialist: 'Specialist Bot',
}

export const routeText = (locale: RouteLocale) => (locale === 'pt' ? PT : EN)

export const usd = (value: number) => `US$ ${value.toFixed(2)}`

type RuleFields = {
  runtimeIds?: string[]
  models?: string[]
  model?: string
  effort?: string
  maxRunsPerMonth?: number
  maxCostUsdPerMonth?: number
}

const RULE_WORDS = {
  pt: {
    none: 'Sem regra: usa a máquina e o modelo do próprio Bot.',
    own: 'Máquina do próprio Bot',
    only: 'Só em',
    or: ' ou ',
    models: 'modelos',
    model: 'modelo padrão',
    effort: 'esforço',
    upTo: 'até',
    runs: 'execuções/mês',
    spend: '/mês medidos',
  },
  en: {
    none: "No rule: uses the Bot's own machine and model.",
    own: "The Bot's own machine",
    only: 'Only on',
    or: ' or ',
    models: 'models',
    model: 'default model',
    effort: 'effort',
    upTo: 'up to',
    runs: 'runs/month',
    spend: '/month measured',
  },
} as const

/** The rule in one line, as the person and BERGA read it. */
export function ruleText(
  policy: RuleFields | null | undefined,
  labelOf: (runtimeId: string) => string,
  locale: RouteLocale,
): string {
  const w = RULE_WORDS[locale]

  if (!policy) return w.none
  const machines = (policy.runtimeIds ?? []).map(labelOf)
  const parts = [machines.length ? `${w.only} ${machines.join(w.or)}` : w.own]

  if (policy.models?.length) parts.push(`${w.models} ${policy.models.join(', ')}`)
  if (policy.model) parts.push(`${w.model} ${policy.model}`)
  if (policy.effort) parts.push(`${w.effort} ${policy.effort}`)
  if (policy.maxRunsPerMonth !== undefined)
    parts.push(`${w.upTo} ${String(policy.maxRunsPerMonth)} ${w.runs}`)
  if (policy.maxCostUsdPerMonth !== undefined)
    parts.push(`${w.upTo} ${usd(policy.maxCostUsdPerMonth)}${w.spend}`)

  return `${parts.join(' · ')}.`
}
