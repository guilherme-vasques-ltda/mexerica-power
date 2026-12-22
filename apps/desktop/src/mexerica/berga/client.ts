import {
  parseAttention,
  parseAutopilotActivity,
  parseAutopilotDiagnose,
  parseAutopilotProposals,
  parseAutopilotRuleAnswer,
  parseAutopilotRules,
  parseAutopilotRulesSuggest,
  parseAutopilotSend,
  parseAutopilotSettings,
  parseBrief,
  parseRouteView,
  parseTower,
} from './contract.ts'

import type {
  AutonomyDecision,
  AutonomyRule,
  AutopilotReviewDecision,
  AutopilotRule,
  AutopilotRuleDecision,
  AutopilotSettingsPatch,
  BergaOperation,
  BriefPreferences,
  ProposalAnswer,
  RoutePolicy,
} from './contract.ts'

/** A refused request, with the HTTP status the server answered (0 when none). */
export class BergaError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'BergaError'
    this.status = status
    this.code = code
  }
}

/** One BERGA operation through main; a refusal throws its status and code. */
export async function request(teamId: string, op: BergaOperation): Promise<unknown> {
  const response = await window.api.mexericaBerga(teamId, op)

  if (!response.ok) throw new BergaError(response.message, response.status, response.code)

  return response.value
}

export type BergaCapabilities = {
  requestPause: boolean
  berga: boolean
  autopilot: boolean
  autopilotAssisted: boolean
  autopilotSchedule: boolean
  autopilotAuto: boolean
  autopilotRules: boolean
  /** BERGA may use a Bot's Files, Bot tools and Private conversation. */
  botSections: boolean
  /** The Director mode window, and its lessons. */
  director: boolean
  directorLessons: boolean
  /** What was done in the person's name can be listed. */
  history: boolean
  /** What can be undone is done without asking, and the person may turn that off. */
  actAlone: boolean
  /** The guide for choosing an AI when Berga delegates, in Settings › AI for Bots. */
  delegationGuide: boolean
}

/** BERGA capabilities on this server; an old server answers 404 and hides BERGA cleanly. */
export async function bergaCapabilities(teamId: string): Promise<BergaCapabilities> {
  try {
    const value = (await request(teamId, { kind: 'capabilities' })) as Partial<
      Record<keyof BergaCapabilities, unknown>
    > | null
    const berga = value?.berga === 1
    const autopilot = berga && value.autopilot === 1
    const autopilotSchedule = autopilot && value.autopilotSchedule === 1
    const director = berga && value.director === 1

    return {
      berga,
      requestPause: berga && value.requestPause === 1,
      autopilot,
      autopilotAssisted: autopilot && value.autopilotAssisted === 1,
      autopilotSchedule,
      autopilotAuto: autopilotSchedule && value.autopilotAuto === 1,
      autopilotRules: autopilot && value.autopilotRules === 1,
      botSections: berga && value.botSections === 1,
      director,
      directorLessons: director && value.directorLessons === 1,
      history: berga && value.history === 1,
      actAlone: berga && value.actAlone === 1,
      delegationGuide: berga && value.delegationGuide === 1,
    }
  } catch (error) {
    if (error instanceof BergaError && error.status === 404)
      return {
        berga: false,
        requestPause: false,
        autopilot: false,
        autopilotAssisted: false,
        autopilotSchedule: false,
        autopilotAuto: false,
        autopilotRules: false,
        botSections: false,
        director: false,
        directorLessons: false,
        history: false,
        actAlone: false,
        delegationGuide: false,
      }
    throw error
  }
}

/** BERGA on this server; an old one answers 404 and the app shows nothing of it. */
export async function bergaSupported(teamId: string): Promise<boolean> {
  return (await bergaCapabilities(teamId)).berga
}

/** The person's private BERGA conversation; a 409 says no computer can run it yet. */
export async function openBergaChat(teamId: string, locale?: string) {
  const value = (await request(teamId, { kind: 'chat', ...(locale ? { locale } : {}) })) as {
    sessionId?: unknown
  } | null

  if (typeof value?.sessionId !== 'string' || !value.sessionId) throw new Error('No session')

  return value.sessionId
}

export const readTower = async (teamId: string, cursor?: string) =>
  parseTower(await request(teamId, { kind: 'tower', ...(cursor ? { cursor } : {}) }))

/** Failed Tasks and paused routines; a server that does not know them has none to show. */
export async function readAttention(teamId: string) {
  try {
    return parseAttention(await request(teamId, { kind: 'attention' }))
  } catch (error) {
    if (error instanceof BergaError && error.status === 404) return []
    throw error
  }
}

export const stopRequest = (teamId: string, id: string) => request(teamId, { kind: 'stop', id })

export async function changeRequestPause(
  teamId: string,
  id: string,
  kind: 'pause' | 'resume',
  expectedRevision: number,
) {
  const result = await request(teamId, { kind, id, expectedRevision })

  if (
    !result ||
    typeof result !== 'object' ||
    !('id' in result) ||
    result.id !== id ||
    !('state' in result) ||
    typeof result.state !== 'string'
  )
    throw new Error('Invalid request status')

  return result.state
}

export async function answerProposal(
  teamId: string,
  id: string,
  accept: boolean,
): Promise<ProposalAnswer> {
  const value = (await request(teamId, { kind: 'answer', id, accept })) as Record<
    string,
    unknown
  > | null
  const out: ProposalAnswer = {}

  if (typeof value?.sessionId === 'string' && value.sessionId) out.sessionId = value.sessionId
  if (typeof value?.requestId === 'string' && value.requestId) out.requestId = value.requestId

  return out
}

export async function answerAutonomy(
  teamId: string,
  { id, revision }: AutonomyRule,
  decision: AutonomyDecision,
) {
  const value = await request(teamId, { kind: 'autonomy', id, revision, decision })

  if (!value || typeof value !== 'object' || !('ok' in value) || value.ok !== true)
    throw new Error('Invalid autonomy answer')
}

export const readBrief = async (teamId: string) =>
  parseBrief(await request(teamId, { kind: 'brief' }))

export const dismissBrief = async (teamId: string, id: string) =>
  parseBrief(await request(teamId, { kind: 'dismiss', id }))

/** Opening a notice tells the server it was seen: the daily summary's pace restarts. */
export const openedBrief = async (teamId: string, id: string) =>
  parseBrief(await request(teamId, { kind: 'opened', id }))

export const saveBriefPreferences = async (
  teamId: string,
  preferences: Partial<BriefPreferences>,
) => parseBrief(await request(teamId, { kind: 'preferences', preferences }))

export const readRoute = async (teamId: string, botId: string) =>
  parseRouteView(await request(teamId, { kind: 'route', botId }))

export const saveRoute = async (
  teamId: string,
  botId: string,
  revision: number,
  policy: RoutePolicy | null,
) => parseRouteView(await request(teamId, { kind: 'setRoute', botId, revision, policy }))

export async function readAutopilotProposals(teamId: string) {
  try {
    return parseAutopilotProposals(await request(teamId, { kind: 'autopilotProposals' }))
  } catch (error) {
    if (error instanceof BergaError && error.status === 404) return []
    throw error
  }
}

export const runAutopilotDiagnose = async (teamId: string, locale?: string) =>
  parseAutopilotDiagnose(
    await request(teamId, { kind: 'autopilotDiagnose', ...(locale ? { locale } : {}) }),
  )

export async function dismissAutopilotProposal(teamId: string, id: string) {
  const value = await request(teamId, { kind: 'autopilotDismiss', id })

  if (!value || typeof value !== 'object' || !('ok' in value) || value.ok !== true)
    throw new Error('Invalid autopilot dismiss answer')
}

export const sendAutopilotReply = async (
  teamId: string,
  id: string,
  options: { reply?: string; locale?: string } = {},
) =>
  parseAutopilotSend(
    await request(teamId, {
      kind: 'autopilotSend',
      id,
      ...(options.reply !== undefined ? { reply: options.reply } : {}),
      ...(options.locale ? { locale: options.locale } : {}),
    }),
  )

export async function readAutopilotAudit(teamId: string) {
  try {
    return parseAutopilotActivity(await request(teamId, { kind: 'autopilotAudit' }))
  } catch (error) {
    if (error instanceof BergaError && error.status === 404) return { entries: [], events: [] }
    throw error
  }
}

export const readAutopilotSettings = async (teamId: string) =>
  parseAutopilotSettings(await request(teamId, { kind: 'autopilotSettings' }))

export const saveAutopilotSettings = async (teamId: string, settings: AutopilotSettingsPatch) =>
  parseAutopilotSettings(await request(teamId, { kind: 'autopilotSetSettings', settings }))

export async function answerAutopilotReview(
  teamId: string,
  askedAt: string,
  decision: AutopilotReviewDecision,
) {
  await request(teamId, { kind: 'autopilotReview', askedAt, decision })
}

export async function readAutopilotRules(teamId: string) {
  try {
    return parseAutopilotRules(await request(teamId, { kind: 'autopilotRules' }))
  } catch (error) {
    if (error instanceof BergaError && error.status === 404)
      return { rules: [], maxEnabled: 12, memoryPaused: false }
    throw error
  }
}

export const suggestAutopilotRules = async (teamId: string, locale?: string) =>
  parseAutopilotRulesSuggest(
    await request(teamId, { kind: 'autopilotSuggestRules', ...(locale ? { locale } : {}) }),
  )

export const answerAutopilotRule = async (
  teamId: string,
  { id, revision }: Pick<AutopilotRule, 'id' | 'revision'>,
  decision: AutopilotRuleDecision,
) =>
  parseAutopilotRuleAnswer(
    await request(teamId, { kind: 'autopilotAnswerRule', id, revision, decision }),
  )
