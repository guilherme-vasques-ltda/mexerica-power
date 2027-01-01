// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { directReply, observeReply } from '@/mexerica/push-read/trial'
import type { Trial } from '@/mexerica/push-read/trial'
import { logError } from '@/lib/observability'

import { createPushAdmitter } from './admit'
import type { sendFcmBadge } from './fcm'
import { reachableDevices, sendAndroidAlert, sendAndroidBadge } from './badge'
import { botDestination } from './bot-destination'
import { sendIos } from './ios'
import { apsSound, splitByCard } from './live-activity-quiet'
import { notificationIdentity } from './notification-identity'
import { approvalToolName, classifyTurn, conversationTitle, outcomeBody } from './turn-outcome'

import type { ApnsCredentials, ApnsRequest, ApnsResponse } from './apns'
import type { PushDevice, PushDeviceStore } from './devices'
import type { FcmRequest, FcmResponse } from './fcm'
import type { Alert } from './alert'
import type { NotifiableRun } from './notifiable-run'
import type { PushConversation } from './notification-identity'
import type { TurnOutcome } from './turn-outcome'
import type { MayRing, NoticeKind } from '@/mexerica/silence/ring'

export type { NotifiableRun } from './notifiable-run'

export type TurnNotifierDeps = {
  fcmProject?: () => string | null
  sendFcm?: (projectId: string, request: FcmRequest) => Promise<FcmResponse>
  sendFcmBadge?: typeof sendFcmBadge
  credentials: () => ApnsCredentials | null
  devices: PushDeviceStore
  send: (credentials: ApnsCredentials, request: ApnsRequest) => Promise<ApnsResponse>
  conversation: (sessionId: string) => Promise<PushConversation | null>
  proposedPlanNumber: (
    sessionId: string,
    scope: { teamId?: string; userId: string },
    since: Date,
  ) => Promise<number | null>
  unreadCount: (userId: string) => Promise<number>
  canRead: (conversation: PushConversation, userId: string) => Promise<boolean>
  /** The account's saved language for push copy (MEP-402); absent means English. */
  language?: (userId: string) => Promise<string | null>
  schedule: (work: () => void, delayMs: number) => void
  now: () => number
  onCard?: (userId: string, sessionId: string) => Promise<ReadonlySet<string>>
  /** Whether the person's silence lets this kind ring (MEP-1773); absent means always. */
  mayRing?: MayRing
  trial?: Trial
}

export const BADGE_DEBOUNCE_MS = 5_000

export type { Alert } from './alert'

type Content = { text: string; kind: NoticeKind; quiet?: boolean; completion?: boolean } | null // quiet: see splitByCard
type Delivery = {
  run: NotifiableRun
  body: (
    conversation: PushConversation | null,
    language: string | null,
  ) => Promise<Content> | Content
}

export function createTurnNotifier(deps: TurnNotifierDeps) {
  const alerts = createPushAdmitter(deps.now)
  const mentions = createPushAdmitter(deps.now)
  const { admit } = alerts
  const badgePending = new Set<string>()

  const send = (devices: PushDevice[], payload: Record<string, unknown>, collapseId: string) =>
    sendIos(deps, devices, payload, collapseId)

  const reachable = (userId: string) => reachableDevices(deps, userId)

  /** One alert; without a conversation it opens the app, and Android, which needs one, is skipped. */
  async function alertUser(
    userId: string,
    devices: PushDevice[],
    push: Alert,
    conversation?: PushConversation | null,
    collapseId?: string,
  ): Promise<void> {
    const { sessionId, teamId, aps, speaker, invite: _invite, ...alert } = push
    const projectId = deps.fcmProject?.()
    const badge = await deps.unreadCount(userId)
    const botId =
      sessionId && conversation
        ? await botDestination(sessionId, conversation, deps.conversation)
        : null
    const agentIdentity = conversation ? (speaker ?? notificationIdentity(conversation)) : undefined

    if (sessionId && teamId && deps.sendFcm && projectId)
      await sendAndroidAlert(
        devices,
        projectId,
        { userId, teamId, sessionId, ...alert, badge, collapseId, agentIdentity },
        deps.sendFcm,
        (token) => deps.devices.removeToken(token),
      )
    await send(
      devices,
      {
        aps: {
          alert,
          badge,
          ...apsSound(aps),
          ...(sessionId ? { 'thread-id': sessionId } : {}),
          ...aps,
        },
        accountId: userId,
        ...(agentIdentity ? { agentIdentity } : {}),
        ...(sessionId ? { sessionId } : {}),
        // A Bot's notification opens the Bot's chat, not the Task it started.
        ...(botId ? { botId } : {}),
        ...(teamId ? { teamId } : {}),
      },
      collapseId ?? sessionId ?? `nudge:${userId}`,
    )
  }

  async function deliver({ run, run: { sessionId }, body }: Delivery): Promise<void> {
    if (!deps.credentials() && !deps.fcmProject?.()) return
    const conversation = await deps.conversation(run.sessionId)
    const teamId = run.trace?.teamId ?? conversation?.teamId
    const texts = new Map<string, Promise<Content>>()

    await Promise.all(
      (conversation?.watcherIds ?? []).map(async (userId) => {
        if (!(await deps.canRead(conversation!, userId))) return
        const devices = await reachable(userId)

        if (devices.length === 0) return
        const language = (await deps.language?.(userId)) ?? null
        const key = language ?? ''
        let text = texts.get(key)

        if (!text) {
          text = Promise.resolve(body(conversation, language))
          texts.set(key, text)
        }
        const content = await text

        if (content === null) return
        const rings = (await deps.mayRing?.(userId, content.kind)) ?? true
        const wanting = content.completion
          ? devices.filter((device) => device.notifyOnCompletion !== false)
          : devices
        const eligible = rings ? wanting : []

        if (!admit(userId, run.sessionId)) return
        const reply = await run.activityRecorded
        const excluded = devices.filter((device) => !eligible.includes(device))

        if (eligible.length > 0) {
          const push = { title: conversationTitle(conversation), body: content.text, teamId }
          const showing = content.quiet ? deps.onCard : undefined

          for (const [targets, aps] of await splitByCard(showing, userId, sessionId, eligible)) {
            if (
              deps.trial &&
              content.kind === 'finished' &&
              'sound' in aps &&
              directReply(reply, conversation, userId, teamId, sessionId)
            )
              void observeReply(deps, deps.trial, reply, targets, reachable).catch(() => {})
            await alertUser(userId, targets, { ...push, sessionId, aps }, conversation)
          }
        }
        if (excluded.length > 0) await pushBadge(userId, excluded)
      }),
    )
  }

  async function pushBadge(userId: string, devices: PushDevice[]): Promise<void> {
    if (devices.length === 0) return
    const badge = await deps.unreadCount(userId)
    const project = deps.fcmProject?.()

    if (project && deps.sendFcmBadge)
      await sendAndroidBadge(devices, project, userId, badge, deps.sendFcmBadge, (token) =>
        deps.devices.removeToken(token),
      )
    await send(devices, { accountId: userId, aps: { badge } }, 'badge')
  }

  async function refreshBadge(userId: string): Promise<void> {
    badgePending.delete(userId)
    await pushBadge(userId, await deps.devices.listForUser(userId))
  }

  async function planNumber(run: NotifiableRun, conversation: PushConversation | null) {
    return deps.proposedPlanNumber(
      run.sessionId,
      {
        teamId: run.trace?.teamId ?? conversation?.teamId,
        userId: run.trace?.userId ?? run.userId,
      },
      new Date(run.createdAt),
    )
  }

  return {
    trackedKeys: () => alerts.trackedKeys() + mentions.trackedKeys(),
    async runEnded(run: NotifiableRun): Promise<void> {
      const outcome: TurnOutcome | null = classifyTurn({
        frames: run.frames,
        aborted: run.abortController.signal.aborted,
        awaitingAuthorization: run.awaitingAuthorization,
        awaitingDecision: run.awaitingDecision,
      })

      if (!outcome || (outcome.kind === 'approval' && run.approvalPushed)) return
      // Woken by a channel, it speaks there (channel_post); its last words are its own note.
      if ((run.channelWoken || run.noNews) && outcome.kind === 'finished') return
      await deliver({
        run,
        body: async (conversation, language) => {
          const plan = outcome.kind === 'failed' ? null : await planNumber(run, conversation)

          // Silence never hides approvals, errors, or plans discovered outside MCP.
          if (outcome.kind === 'finished' && !outcome.text.trim() && plan === null) return null

          const asked =
            run.awaitingAuthorization ||
            (run.awaitingDecision && run.awaitingDecision !== 'client-tool')
          const waiting = plan !== null || outcome.kind === 'approval' || Boolean(asked)
          const done = outcome.kind === 'failed' ? 'failed' : 'finished'

          return {
            text: outcomeBody(outcome, plan, language),
            kind: waiting ? 'needs_you' : done,
            quiet: outcome.kind === 'finished' && !plan,
            completion: outcome.kind === 'finished' && plan === null,
          }
        },
      })
    },
    async approvalRequested(run: NotifiableRun): Promise<void> {
      if (run.approvalPushed) return
      run.approvalPushed = true
      const toolName = approvalToolName(run.frames)

      await deliver({
        run,
        body: (_conversation, language) => ({
          kind: 'needs_you',
          text: outcomeBody(
            { kind: 'approval', ...(toolName ? { toolName } : {}) },
            null,
            language,
          ),
        }),
      })
    },
    /** Asks someone to act on a conversation; it opens there only for someone who can read it. */
    async nudge(
      userId: string,
      { kind, ...push }: Alert & { sessionId: string; kind: NoticeKind },
    ): Promise<void> {
      if (!deps.credentials() && !deps.fcmProject?.()) return
      const devices = await reachable(userId)

      if (devices.length === 0) return
      if ((await deps.mayRing?.(userId, kind)) === false) {
        await pushBadge(userId, devices)

        return
      }
      const mention = kind === 'mention'
      const allowed = mention
        ? mentions.admit(userId, push.sessionId)
        : admit(userId, `${push.invite ? 'invite' : 'nudge'}:${push.sessionId}`)

      if (!allowed) return
      const conversation = await deps.conversation(push.sessionId)
      const readable = conversation !== null && (await deps.canRead(conversation, userId))

      if ((mention || push.invite) && !readable) return
      await alertUser(
        userId,
        devices,
        readable ? push : { ...push, sessionId: undefined },
        readable ? conversation : null,
        mention ? `mention:${push.sessionId}` : undefined,
      )
    },
    /** Reading on one device clears the badge on the others. Debounced per user. */
    badgeChanged(userId: string): void {
      if ((!deps.credentials() && !deps.fcmProject?.()) || badgePending.has(userId)) return
      badgePending.add(userId)
      deps.schedule(() => {
        void refreshBadge(userId).catch((error: unknown) => {
          logError('push.badge_failed', error)
        })
      }, BADGE_DEBOUNCE_MS)
    },
  }
}
