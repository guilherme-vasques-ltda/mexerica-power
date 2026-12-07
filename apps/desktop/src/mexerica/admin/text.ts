import { locale } from '../../i18n/index.ts'

/**
 * The management panel is an internal tool: its words exist in English and Portuguese only, kept
 * here instead of the app's nine locale files. Any other language reads the English.
 */
const EN = {
  nav: 'Management',
  title: 'Management',
  description:
    'Figures for this server, visible only to its admins. Counts and sums only: no conversation content.',
  timezone: 'Windows are counted in UTC; times are shown in America/Sao_Paulo.',
  tabOverview: 'Overview',
  tabUsage: 'Usage',
  tabPeople: 'People',
  tabAudit: 'Audit',
  loadFailed: 'Could not load these figures',
  retry: 'Retry',
  notOnServer: 'This server does not offer these figures yet.',
  activePeople: 'Active people',
  activeHint: 'People whose message ran a bot turn',
  day: 'Today (24h)',
  week: '7 days',
  month: '30 days',
  stickiness: 'DAU / MAU',
  signups: 'Sign-ups',
  total: 'Total',
  newToday: 'New today',
  new7d: 'New in 7 days',
  new30d: 'New in 30 days',
  activation: 'First bot use (30 days)',
  teams: 'Teams',
  activeTeams24h: 'Active in 24h',
  activeTeams7d: 'Active in 7 days',
  activeTeams30d: 'Active in 30 days',
  bots: 'Bots',
  botsTotal: 'Bots',
  botsPublic: 'Shared with the team',
  botsActive7d: 'Active in 7 days',
  botsActive30d: 'Active in 30 days',
  botsCreated30d: 'Created in 30 days',
  month_: 'Month',
  mexericaAi: 'Mexerica AI',
  requests: 'Requests',
  failed: 'Failed',
  tokensIn: 'Tokens in',
  tokensOut: 'Tokens out',
  estimatedCost: 'Estimated cost',
  people: 'People',
  byPlan: 'By plan',
  plan: 'Plan',
  planNone: 'none',
  transcription: 'Transcription and translation',
  minutes: 'Minutes',
  chars: 'Translated characters',
  models: 'Bot models (Claude Code, Codex and others)',
  range: 'Period',
  range7d: 'Last 7 days',
  range30d: 'Last 30 days',
  rangeLastMonth: 'Last month',
  tokens: 'Tokens',
  provider: 'Provider',
  team: 'Team',
  unpriced: 'Some models have no price on this server, so the cost is a floor.',
  costNote: 'Estimated from list prices; nothing here is billed.',
  topPeople: 'Who used the most this month',
  topHint: 'By internal id. The e-mail shows only when you open a record.',
  noTeam: 'No team',
  noUse: 'No use recorded this month.',
  openRecord: 'Open record',
  closeRecord: 'Close',
  record: 'Record',
  name: 'Name',
  email: 'E-mail',
  since: 'Account since',
  aiThisMonth: 'Mexerica AI this month',
  auditTitle: 'Who opened what',
  auditHint: 'Every admin route opened, kept for 13 months. Searches are not kept.',
  when: 'When',
  admin: 'Admin',
  route: 'Route',
  status: 'Status',
  loadMore: 'Load more',
  noAudit: 'Nothing recorded yet.',
}

type AdminTextKey = keyof typeof EN

const PT_BR: Record<AdminTextKey, string> = {
  nav: 'Gestão',
  title: 'Gestão',
  description:
    'Números deste servidor, visíveis só para os admins dele. Só contagens e somas: nenhum conteúdo de conversa.',
  timezone: 'As janelas são contadas em UTC; os horários aparecem em America/Sao_Paulo.',
  tabOverview: 'Visão geral',
  tabUsage: 'Consumo',
  tabPeople: 'Pessoas',
  tabAudit: 'Auditoria',
  loadFailed: 'Não foi possível carregar estes números',
  retry: 'Tentar de novo',
  notOnServer: 'Este servidor ainda não oferece estes números.',
  activePeople: 'Pessoas ativas',
  activeHint: 'Pessoas cuja mensagem rodou um turno de bot',
  day: 'Hoje (24h)',
  week: '7 dias',
  month: '30 dias',
  stickiness: 'DAU / MAU',
  signups: 'Cadastros',
  total: 'Total',
  newToday: 'Novos hoje',
  new7d: 'Novos em 7 dias',
  new30d: 'Novos em 30 dias',
  activation: 'Primeiro uso de bot (30 dias)',
  teams: 'Equipes',
  activeTeams24h: 'Ativas em 24h',
  activeTeams7d: 'Ativas em 7 dias',
  activeTeams30d: 'Ativas em 30 dias',
  bots: 'Bots',
  botsTotal: 'Bots',
  botsPublic: 'Compartilhados com a equipe',
  botsActive7d: 'Ativos em 7 dias',
  botsActive30d: 'Ativos em 30 dias',
  botsCreated30d: 'Criados em 30 dias',
  month_: 'Mês',
  mexericaAi: 'Mexerica AI',
  requests: 'Pedidos',
  failed: 'Com falha',
  tokensIn: 'Tokens de entrada',
  tokensOut: 'Tokens de saída',
  estimatedCost: 'Custo estimado',
  people: 'Pessoas',
  byPlan: 'Por plano',
  plan: 'Plano',
  planNone: 'nenhum',
  transcription: 'Transcrição e tradução',
  minutes: 'Minutos',
  chars: 'Caracteres traduzidos',
  models: 'Modelos dos bots (Claude Code, Codex e outros)',
  range: 'Período',
  range7d: 'Últimos 7 dias',
  range30d: 'Últimos 30 dias',
  rangeLastMonth: 'Mês passado',
  tokens: 'Tokens',
  provider: 'Provedor',
  team: 'Equipe',
  unpriced: 'Alguns modelos não têm preço neste servidor; o custo é um piso.',
  costNote: 'Estimado pelo preço de tabela; nada aqui é cobrado.',
  topPeople: 'Quem mais usou neste mês',
  topHint: 'Pelo id interno. O e-mail só aparece ao abrir a ficha.',
  noTeam: 'Sem equipe',
  noUse: 'Nenhum uso registrado neste mês.',
  openRecord: 'Abrir ficha',
  closeRecord: 'Fechar',
  record: 'Ficha',
  name: 'Nome',
  email: 'E-mail',
  since: 'Conta desde',
  aiThisMonth: 'Mexerica AI neste mês',
  auditTitle: 'Quem viu o quê',
  auditHint: 'Cada rota de admin aberta, guardada por 13 meses. Buscas não são guardadas.',
  when: 'Quando',
  admin: 'Admin',
  route: 'Rota',
  status: 'Status',
  loadMore: 'Carregar mais',
  noAudit: 'Nada registrado ainda.',
}

export function adminText(key: AdminTextKey, language: string = locale): string {
  return (language === 'pt-BR' ? PT_BR : EN)[key]
}

export const ADMIN_TEXT_KEYS = Object.keys(EN) as AdminTextKey[]
export const ADMIN_TEXT_PT_BR = PT_BR

/** Numbers and money in the app's language. */
export function adminNumber(value: number, language: string = locale): string {
  return new Intl.NumberFormat(language).format(value)
}

export function adminUsd(value: number, language: string = locale): string {
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value > 0 && value < 1 ? 4 : 2,
  }).format(value)
}

export function adminTime(iso: string, language: string = locale): string {
  const at = new Date(iso)

  return Number.isNaN(at.getTime())
    ? ''
    : at.toLocaleString(language, {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'short',
      })
}

/** An internal id, cut to its last six characters for lists. */
export const shortId = (id: string) => (id.length > 6 ? `…${id.slice(-6)}` : id)

/** The plan a request ran under; "none" until plans exist on this server. */
export const planLabel = (plan: string) => (plan === 'none' ? adminText('planNone') : plan)
