// Every Bot BERGA may choose from, with what it is for and whether it can run now.
// Never its instructions, messages, account or credential ids, or folder paths.
import { withPresence } from '@/lib/agent/channel-agent-presence'
import { agentConversations } from '@/lib/agent/db/shared'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'
import { currentPick } from '@/lib/agent/thread-runtime'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { meetingJoinAvailability } from '@/lib/meetings/join-availability'

import { NOT_PROJECT_BOT } from '../projects/bot-marker'
import { isPublicBot, publicBotsEnabled } from '../public-bots'

import { NOT_BERGA, isBerga } from './marker'
import { routePolicies } from './routing-policy'
import { routeLocale, routeText, ruleText } from './routing-text'

import type { BergaScope, StoredBergaRoutePolicy } from './routing-policy'
import type { RouteLocale } from './routing-text'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MeetingJoinAvailability } from '@/lib/meetings/join-availability'

export type BergaBot = {
  botId: string
  name: string
  summary: string
  runtimeId?: string
  runtime?: string
  provider?: string
  model?: string
  ready: boolean
  busy: boolean
  capabilities: string[]
  /** Exact tags saved by the owner for delegation, separate from avatar and connector tags. */
  delegationCapabilities?: string[]
  /** `delegate`: one of the person's own Bots. `group`: a teammate's public Bot, reached in a group chat. */
  access: 'delegate' | 'group'
  owned: boolean
  /** Why it cannot run now: a presence reason, `runtime_missing` or `unknown`. */
  unavailable?: string
  resetsAt?: string
  rule?: string
  checkedAt: string
  meetingJoin?: { status: MeetingJoinAvailability; chat?: string }
}

const MAX_BOTS = 200
const MAX_CAPABILITIES = 24

const LIVE_BOT = {
  avatar: { $exists: true },
  kind: { $ne: 'channel' as const },
  archivedAt: { $exists: false },
  external: { $exists: false },
  ...NOT_BERGA,
  ...NOT_PROJECT_BOT,
}

const FIELDS = {
  _id: 0,
  sessionId: 1,
  userId: 1,
  teamId: 1,
  title: 1,
  avatar: 1,
  visualOnlyAvatar: 1,
  kind: 1,
  metadata: 1,
  public: 1,
  external: 1,
  runtimeId: 1,
  runtimeLabel: 1,
  agentRuntime: 1,
  credentialAccess: 1,
  mexericaGmailGrant: 1,
  workspace: 1,
  claudeCodePreview: 1,
  initialSessionConfig: 1,
} as const

const FAMILY_SUFFIX =
  /(RoleIds|ServiceAccountIds|AccountIds|IntegrationIds|InstanceIds|ClientIds|WorkspaceIds|SiteIds|InstallationIds|BindingIds|ClusterIds|Ids)$/u
const NOT_A_CONNECTION = new Set(['deviceIds', 'mcpServerIds', 'personalCredentialIds'])

/** The families one credential field names: never its ids, only what they are for. */
function familiesOf(field: string, value: unknown[]): string[] {
  if (field === 'mcpServerIds') return ['mcp']
  if (field === 'personalCredentialIds' || field === 'teamIdentity')
    return value.filter((provider): provider is string => typeof provider === 'string')
  if (NOT_A_CONNECTION.has(field) || !FAMILY_SUFFIX.test(field)) return []

  return [field.replace(FAMILY_SUFFIX, '').toLowerCase()]
}

/** The services a Bot was given, by family name only (`github`, `aws`…), never which account. */
export function connectionFamilies(bot: Partial<AgentConversation>): string[] {
  const access = bot.credentialAccess as Record<string, unknown> | undefined
  const families = new Set<string>()

  for (const [field, value] of Object.entries(access ?? {}))
    if (Array.isArray(value) && value.length)
      for (const f of familiesOf(field, value)) families.add(f)
  if (access?.allCredentials === true) families.add('team-connections')
  if (bot.mexericaGmailGrant) families.add('gmail')
  if (bot.workspace) families.add('project-folder')

  return [...families].sort((a, b) => a.localeCompare(b))
}

function roleOf(bot: Partial<AgentConversation>, locale: RouteLocale) {
  const role = bot.visualOnlyAvatar ? undefined : mexeriquinhaRole(bot.avatar)

  if (!role) return { summary: routeText(locale).specialist, tags: [] }

  return { summary: locale === 'pt' ? role.pt : role.en, tags: [role.id, role.category] }
}

function capabilitiesOf(
  bot: AgentConversation,
  policy: StoredBergaRoutePolicy | undefined,
  owned: boolean,
  locale: RouteLocale,
) {
  const tags = [
    ...roleOf(bot, locale).tags,
    ...(owned ? connectionFamilies(bot) : []),
    ...(policy?.capabilities ?? []),
  ]

  return [...new Set(tags)].slice(0, MAX_CAPABILITIES)
}

type BotState = { unavailable?: string; busy: boolean; resetsAt?: string }

/** Ready and busy as the conversation list shows them; undefined when presence could not be read. */
async function presenceOf(teamId: string, bots: AgentConversation[]) {
  const listed = await withPresence(
    teamId,
    bots.map((bot) => ({ sessionId: bot.sessionId, ownerId: bot.userId })),
  )

  return listed.map(({ presence }): BotState | undefined => {
    if (!presence) return undefined
    if (presence.state !== 'offline') return { busy: presence.state === 'busy' }

    return {
      unavailable: presence.reason,
      busy: false,
      ...(presence.resetsAt ? { resetsAt: presence.resetsAt } : {}),
    }
  })
}

async function machineLabels(scope: BergaScope) {
  const instances = await listRuntimeInstances(scope.teamId, scope.userId).catch(() => [])
  const labels = new Map(instances.map((instance) => [instance.id, instance.label]))

  return (runtimeId: string) => labels.get(runtimeId) ?? runtimeId
}

/** Teammates' Bots only while public Bots are on: off, a Bot marked public earlier is private. */
async function listBots(scope: BergaScope, forAgent = false) {
  const projection = FIELDS
  // Mexerica (MEP-1574): no other Bot gives a reserved one work, so none is offered it.
  const open = forAgent ? { reservedFromBots: { $ne: true as const } } : {}
  const find = (filter: Record<string, unknown>) =>
    agentConversations()
      .find({ ...LIVE_BOT, ...open, teamId: scope.teamId, ...filter }, { projection })
      .sort({ lastActiveAt: -1 })
      .limit(MAX_BOTS)
      .toArray()
  const [own, shared] = await Promise.all([
    find({ userId: scope.userId }),
    publicBotsEnabled() ? find({ userId: { $ne: scope.userId }, public: true }) : [],
  ])

  return [...own, ...shared.filter(isPublicBot)].filter(
    (bot) => !bot.external && !isBerga(bot),
  ) as AgentConversation[]
}

/** The names of the person's own Bots, the ones BERGA may delegate to. */
export const botNames = async (scope: BergaScope) =>
  (await listBots(scope)).filter((bot) => bot.userId === scope.userId).map((bot) => bot.title)

/**
 * The catalog: the person's own Bots, which BERGA may delegate to, then teammates'
 * public Bots, reached only through a group chat. Presence is the conversation list's
 * own; no hosted agent is asked and no model listed, so nothing is started.
 */
export async function catalogBerga(
  scope: BergaScope,
  opts: { locale?: string; forAgent?: boolean } = {},
): Promise<BergaBot[]> {
  const locale = routeLocale(opts.locale)
  const bots = await listBots(scope, opts.forAgent)
  const [policies, presence, labelOf, meetingJoin] = await Promise.all([
    routePolicies()
      .find({ teamId: scope.teamId, botId: { $in: bots.map((bot) => bot.sessionId) } })
      .toArray(),
    presenceOf(scope.teamId, bots),
    machineLabels(scope),
    bots.some((bot) => bot.userId === scope.userId)
      ? meetingJoinAvailability(scope.teamId)
      : undefined,
  ])
  const policyOf = new Map(policies.map((policy) => [`${policy.userId}:${policy.botId}`, policy]))
  const checkedAt = new Date().toISOString()

  return bots.map((bot, i) =>
    bergaBotOf(bot, {
      owned: bot.userId === scope.userId,
      policy: policyOf.get(`${bot.userId}:${bot.sessionId}`),
      state: presence[i],
      locale,
      labelOf,
      checkedAt,
      meetingJoin,
      teamId: scope.teamId,
      forAgent: opts.forAgent,
    }),
  )
}

type BotFacts = {
  owned: boolean
  policy: StoredBergaRoutePolicy | undefined
  state: BotState | undefined
  locale: RouteLocale
  labelOf: (runtimeId: string) => string
  checkedAt: string
  meetingJoin: MeetingJoinAvailability | undefined
  teamId: string
  forAgent?: boolean
}

/** Where and how an own Bot runs; a teammate's Bot shows none of it. */
function ownFields(bot: AgentConversation, facts: BotFacts) {
  if (!facts.owned) return {}
  const { model } = currentPick(bot)

  return {
    ...(bot.runtimeId ? { runtimeId: bot.runtimeId } : {}),
    ...(bot.runtimeLabel ? { runtime: bot.runtimeLabel } : {}),
    ...(bot.agentRuntime ? { provider: bot.agentRuntime } : {}),
    ...(model ? { model } : {}),
    rule: ruleText(facts.policy, facts.labelOf, facts.locale),
  }
}

function unavailableOf(bot: AgentConversation, facts: BotFacts) {
  if (facts.owned && !bot.runtimeId) return 'runtime_missing'

  return facts.state ? facts.state.unavailable : 'unknown'
}

function bergaBotOf(bot: AgentConversation, facts: BotFacts): BergaBot {
  const unavailable = unavailableOf(bot, facts)
  const { state } = facts

  return {
    botId: bot.sessionId,
    name: bot.title,
    summary: facts.policy?.summary ?? roleOf(bot, facts.locale).summary,
    ...ownFields(bot, facts),
    ready: !unavailable,
    busy: state?.busy ?? false,
    capabilities: capabilitiesOf(bot, facts.policy, facts.owned, facts.locale),
    ...(facts.forAgent && facts.owned && facts.policy?.capabilities?.length
      ? { delegationCapabilities: facts.policy.capabilities }
      : {}),
    access: facts.owned ? 'delegate' : 'group',
    owned: facts.owned,
    ...(unavailable ? { unavailable } : {}),
    ...(state?.resetsAt ? { resetsAt: state.resetsAt } : {}),
    checkedAt: facts.checkedAt,
    ...(facts.owned && facts.meetingJoin
      ? {
          meetingJoin: {
            status: facts.meetingJoin,
            ...(!unavailable && ['team', 'managed'].includes(facts.meetingJoin)
              ? {
                  chat: `/teams/${encodeURIComponent(facts.teamId)}/agent/${encodeURIComponent(bot.sessionId)}`,
                }
              : {}),
          },
        }
      : {}),
  }
}
