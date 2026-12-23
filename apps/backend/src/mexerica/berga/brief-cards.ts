// The BERGA brief's cards, written from a signal or a count without AI. Each says what its
// source confirmed and what it did not, and offers a next step without taking it.
import { MINUTE, localTime, meetingPhase } from './brief-policy'

import type { PreMeetingPrep } from './brief-meeting-prep'
import type { BriefPreferences, BriefSource } from './brief-policy'
import type { BriefSignal } from './brief-store'
import type {
  BriefSourceState,
  Decisions,
  Draft,
  GitResource,
  TaskCounts,
  TriggerCheck,
} from './brief-types'
import type { PullHealth } from '@/lib/agent/github-pull-health'

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const AGENDA_SUGGESTION =
  'Sugestão: anote uma pauta curta e separe os documentos e pendências antes do início.'

export function meetingDraft(
  signal: BriefSignal,
  check: NonNullable<TriggerCheck>,
  prefs: BriefPreferences,
  now: Date,
  prep?: PreMeetingPrep,
): Draft | null {
  const id = (variant: string) => `s.${String(signal._id)}.${variant}`
  const limit =
    check.status === 'paused'
      ? ['Alterações depois do aviso: o gatilho está pausado ou a conta precisa ser reconectada']
      : []

  if (signal.kind === 'meeting_changed') {
    if (now.getTime() - signal.receivedAt.getTime() > 2 * 60 * MINUTE) return null

    return {
      id: id('changed'),
      title: 'Reunião alterada',
      detail:
        'Uma reunião com aviso mudou depois do aviso. O horário anterior deixou de valer; o novo aviso chega quando o calendário confirmar o início.',
      at: signal.receivedAt.toISOString(),
      source: 'calendar',
      kind: 'meeting_changed',
      critical: false,
      verified: ['O calendário informou uma alteração no evento'],
      unverified: ['O que mudou', 'O novo horário', ...limit],
    }
  }
  if (signal.kind !== 'meeting') return null
  const unverified = ['Título, pauta e participantes', 'Se você aceitou o convite', ...limit]

  if (!signal.startsAt) {
    if (now.getTime() - signal.receivedAt.getTime() > 15 * MINUTE) return null

    return {
      id: id('soon'),
      title: 'Reunião começando em breve',
      detail: `O calendário avisou às ${localTime(signal.receivedAt, prefs.timeZone)} que uma reunião vai começar. Abra o convite no seu calendário para ver o horário e o link.`,
      at: signal.receivedAt.toISOString(),
      source: 'calendar',
      kind: 'meeting',
      critical: false,
      verified: ['O calendário avisou que a reunião vai começar'],
      unverified: ['Horário exato: o gatilho não informa a antecedência', ...unverified],
    }
  }
  const phase = meetingPhase(signal.startsAt, now)

  // Started (or past) meetings make no further noise.
  if (phase === 'started') return null
  const minutes = Math.ceil((signal.startsAt.getTime() - now.getTime()) / MINUTE)
  const time = localTime(signal.startsAt, prefs.timeZone)
  const leads = [...(signal.leads ?? [])].sort((a, b) => b - a).join(' e ')
  const recapBullets = prep?.bullets ?? []
  const formattedBullets = recapBullets.map((bullet) => `• ${bullet}`).join(' ')
  const recapLine =
    recapBullets.length > 0 ? ` Notas recentes de reuniões: ${formattedBullets}` : ''

  return {
    id: id(phase),
    title:
      phase === 'imminent'
        ? `Reunião em ${String(minutes)} ${plural(minutes, 'minuto', 'minutos')}`
        : `Reunião às ${time}`,
    detail:
      phase === 'imminent'
        ? `Começa por volta de ${time}. Se ainda precisar, abra o link pelo convite no seu calendário.${recapLine}`
        : `Começa por volta de ${time}, em ${String(minutes)} minutos. Horário calculado pelo aviso de ${leads} min do seu gatilho. ${AGENDA_SUGGESTION}${recapLine}`,
    at: signal.startsAt.toISOString(),
    source: 'calendar',
    kind: 'meeting',
    critical: phase === 'imminent',
    verified: [
      'O calendário avisou que a reunião vai começar',
      'Nenhum cancelamento ou alteração chegou depois do aviso',
      ...(recapBullets.length > 0
        ? ['As notas recentes vieram da sua categoria Reuniões (máx. 3 trechos)']
        : []),
    ],
    unverified: ['Link da chamada', ...unverified],
    ...(phase === 'soon' ? { suggestion: AGENDA_SUGGESTION } : {}),
  }
}

const CATEGORY_WORD = { invoice: 'fatura', renewal: 'renovação' } as const
const MAIL_SUGGESTION =
  'Sugestão: verifique no site ou app oficial do emissor se há renovação e qual é o prazo.'

export function mailDraft(signal: BriefSignal, check: NonNullable<TriggerCheck>): Draft | null {
  const count = signal.count ?? 0

  if (signal.kind !== 'mail' || count < 1) return null
  // The category holds only while the Trigger keeps the query that guaranteed it.
  const category =
    signal.category && check.configRevision === (signal.configRevision ?? 0)
      ? signal.category
      : undefined
  const arrived =
    check.status === 'paused'
      ? 'Chegaram antes da pausa do gatilho. A conta ou o gatilho precisa ser reativado; não consigo consultar mensagens novas.'
      : 'Chegaram e passaram pelo filtro do seu gatilho. Não li o conteúdo.'

  return {
    id: `s.${String(signal._id)}.n${String(count)}`,
    title: `${String(count)} ${plural(count, 'e-mail novo', 'e-mails novos')} em “${check.name}”`,
    detail: category
      ? `${arrived} O filtro só aceita assuntos com “${CATEGORY_WORD[category]}”. ${MAIL_SUGGESTION}`
      : `${arrived} Abra no e-mail para conferir.`,
    at: signal.receivedAt.toISOString(),
    source: 'email',
    kind: 'mail',
    critical: false,
    verified: [
      'A mensagem chegou na conta conectada',
      'Passou pelo filtro do gatilho',
      ...(category ? [`O assunto contém “${CATEGORY_WORD[category]}”`] : []),
    ],
    unverified: [
      'Remetente e conteúdo',
      'Valor, vencimento e se há algo a pagar ou renovar',
      'Nada foi respondido, pago ou cancelado',
    ],
    ...(category ? { suggestion: MAIL_SUGGESTION } : {}),
  }
}

const HEALTH_COPY: Record<PullHealth, string> = {
  checks_failed: 'A verificação automática (CI) falhou.',
  changes_requested: 'A revisão pediu mudanças.',
  conflict: 'Há conflito com a branch de destino.',
}

const SETTLED_COPY: Partial<Record<string, string>> = {
  merged: 'Foi mesclado.',
  closed: 'Foi fechado.',
}

export function gitDraft(signal: BriefSignal, resource: GitResource): Draft | null {
  const round = String(signal.round ?? 0)
  const base = {
    at: signal.receivedAt.toISOString(),
    source: 'git' as const,
    critical: false,
    unverified: ['Outros bloqueios além do principal', 'O conteúdo das mudanças'],
  }

  if (resource.state === 'open' && resource.health) {
    return {
      ...base,
      id: `s.${String(signal._id)}.${round}-${resource.health}`,
      title: `Bloqueio em ${resource.title}`,
      detail: HEALTH_COPY[resource.health],
      kind: 'git_blocked',
      verified: ['Estado do pull request informado pelo GitHub'],
    }
  }
  if (!signal.blocked) return null
  const settled = SETTLED_COPY[resource.state] ?? 'O bloqueio anterior foi resolvido.'

  return {
    ...base,
    id: `s.${String(signal._id)}.${round}-${resource.state}-ok`,
    title: `${resource.title} sem bloqueio`,
    detail: settled,
    kind: 'git_recovered',
    verified: ['Estado do pull request informado pelo GitHub'],
  }
}

const SOURCE_LABEL: Record<BriefSource, string> = {
  calendar: 'Agenda',
  email: 'E-mail',
  git: 'GitHub',
}

export function sourceDraft(source: BriefSource, state: BriefSourceState, now: Date): Draft | null {
  if (state === 'off' || state === 'watching') return null
  const why = {
    paused: 'o gatilho está pausado ou a conta precisa ser reconectada',
    no_trigger:
      source === 'calendar'
        ? 'não há gatilho “reunião prestes a começar” ativo'
        : 'não há gatilho de e-mail novo ativo',
    no_links: 'nenhuma conversa sua acompanha um pull request',
  }[state]

  return {
    id: `source.${source}.${state}`,
    title: `${SOURCE_LABEL[source]} sem acompanhamento`,
    detail: `Você ligou ${SOURCE_LABEL[source].toLowerCase()}, mas ${why}. Isso não quer dizer que está tudo em dia.`,
    at: now.toISOString(),
    source,
    kind: 'source_limit',
    critical: false,
    verified: [],
    unverified: ['Novidades desta fonte'],
  }
}

export function decisionsDraft(decisions: Decisions): Draft | null {
  if (decisions.count < 1 || !decisions.latest) return null

  return {
    id: `decisions.${String(decisions.count)}-${String(decisions.latest.getTime())}`,
    title: `${String(decisions.count)} ${plural(decisions.count, 'decisão aguarda', 'decisões aguardam')} você`,
    detail: 'Responda na Caixa de entrada ou na conversa que perguntou.',
    ...(decisions.sessionId ? { sessionId: decisions.sessionId } : {}),
    at: decisions.latest.toISOString(),
    source: 'decisions',
    kind: 'decisions',
    critical: false,
    verified: ['Pedidos de decisão abertos nas suas conversas'],
    unverified: [],
  }
}

export function digestDraft(
  day: string,
  counts: TaskCounts,
  now: Date,
  later: readonly Pick<Draft, 'title'>[] = [],
): Draft | null {
  const parts = [
    [counts.blocked, 'bloqueada', 'bloqueadas'],
    [counts.failed, 'com falha', 'com falha'],
    [counts.waiting, 'aguardando', 'aguardando'],
    [counts.ready, 'pronta', 'prontas'],
    [counts.done, 'concluída', 'concluídas'],
  ] as const
  const said = parts
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => `${String(count)} ${plural(count, one, many)}`)

  // An empty sweep says nothing rather than "all clear".
  if (said.length === 0 && later.length === 0) return null
  const tasks = said.length
    ? `${said.join(', ')}. Prontas e concluídas contam as últimas 24 h.`
    : ''
  const kept = later.length
    ? `Guardados para o resumo: ${later.map((c) => c.title).join('; ')}.`
    : ''

  return {
    id: `digest.${day}`,
    title: said.length ? 'Resumo das tarefas' : 'Resumo do dia',
    detail: [tasks, kept].filter(Boolean).join(' '),
    ...(counts.sessionId ? { sessionId: counts.sessionId } : {}),
    at: now.toISOString(),
    source: 'tasks',
    kind: 'digest',
    critical: false,
    verified: ['Relatórios das tarefas que você pode ver'],
    unverified: ['Tarefas sem relatório nos últimos 7 dias'],
  }
}
