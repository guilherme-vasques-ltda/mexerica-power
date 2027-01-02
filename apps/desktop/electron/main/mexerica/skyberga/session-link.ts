// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 331] -- Every request of the server to this computer is checked here. */
import { authSession } from '../../../auth-session.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../../client-version.ts'
import {
  isActionIntent,
  isSkybergaGrant,
  isBrowserStartOrigin,
  isBrowserBinding,
  isPreparedBrowser,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { BrowserBinding, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { createSkybergaRuntime } from './runtime.ts'
import { sameGrant } from './safety-gate.ts'
import { fields } from './settings-wire.ts'
import type { SessionOwner } from './session-controller.ts'
import type { createBotInk } from './bot-ink.ts'
import type { SkybergaStepWork } from './step-work.ts'
import type { ShowResult } from './result-delivery.ts'
import { chromeStep } from './chrome-step.ts'
import { deviceStatus } from './device-status.ts'
import type { OpenDownload } from './open-download.ts'
import type { SkybergaHold } from './hold.ts'
import type { SkybergaSeen } from './seen/wire.ts'
import type { WorkReport } from './step-left.ts'
import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'
import { readWorkSteps } from './work-step.ts'
import { afterHeld, isHeld } from './step-held.ts'
import type { Checks } from './step-held.ts'
import type { WorkStep } from './work-step.ts'
import { matches } from './session-owner.ts'
import type { Binding } from './session-owner.ts'

export { matches } from './session-owner.ts'
export type { Binding } from './session-owner.ts'

/** Shorter than the server waits for one answer. */
const STEPS_WAIT_MS = 15_000
/** Shorter than the server waits for the quickest answers. */
const BACK_MS = 2000
/** The answer to new steps waits for them no longer than this: the server gives up on it sooner. */
const FIRST_WAIT_MS = 6000
const isTurnId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(value)
const isMoment = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value)

type Options = Checks & {
  runtime: ReturnType<typeof createSkybergaRuntime>
  binding: () => Binding | null
  ink?: ReturnType<typeof createBotInk>
  steps?: SkybergaStepWork
  pointer?: boolean
  hold?: Pick<SkybergaHold, 'wait'>
  seen?: Pick<SkybergaSeen, 'serves' | 'picture' | 'offered'>
  openDownload?: OpenDownload
  /** All a turn may send, when it is one that helps a saved request. */
  planned?: (turnId: string, messageId?: string) => readonly WorkStep[] | undefined
  /** The Bot acts outside the list of steps. */
  outside?: () => void
  showResult?: ShowResult
  liveMint?: (grant: unknown, config: unknown, claim: boolean, streamId: unknown) => boolean
  voiceVault?: (
    op: 'live-voice-vault-claim' | 'live-voice-vault-status',
    grant: SkybergaGrant,
    config: unknown,
    streamId: unknown,
    offerId: unknown,
  ) => boolean
  /** False when a lost connection still holds the session after `ms`. */
  returned?: (ms: number) => Promise<boolean>
  cloudConsent: () => boolean
  prepareBrowser?: (grant: SkybergaGrant, origin: string, signal: AbortSignal) => Promise<unknown>
  browserAllowed: (
    grant: SkybergaGrant,
    browser: BrowserBinding,
    signal: AbortSignal,
  ) => boolean | Promise<boolean>
}

export function desktopRequest(options: Options) {
  const { runtime } = options
  const denied = { kind: 'policy_denied', status: 403 } as const

  /** Failing makes the server ask again. A refusal would end the request. */
  async function back(ms: number) {
    if (options.returned && !(await options.returned(Math.max(0, ms))))
      throw new Error('Skyberga is reconnecting')
  }

  /** The picture goes once the list is over, and is kept nowhere else. */
  const withPicture = (report: WorkReport | null) => {
    const over = report && report.status !== 'running' && report.status !== 'paused'
    const picture = over ? options.seen?.picture() : null

    return picture ? { ...report, picture: { id: picture.id, ...picture.image } } : report
  }

  const waited = async (body: Record<string, unknown>, sessionId: string, until: number) =>
    withPicture(
      (await options.steps?.lookup(body, sessionId, until, async (ms) => {
        const end = performance.now() + ms

        await back(ms)

        return afterHeld(runtime.controller, sessionId, end, options)
      })) ?? null,
    )

  return async (body: Record<string, unknown>) => {
    const until = performance.now() + STEPS_WAIT_MS

    if (body.op !== 'steps-stop') await back(body.op === 'steps-wait' ? STEPS_WAIT_MS : BACK_MS)
    const grant = runtime.controller.grant()
    const binding = options.binding()

    if (
      !grant ||
      !binding ||
      body.teamId !== binding.teamId ||
      !matches(grant, binding) ||
      !fields(body.owner, ['conversationId', 'deviceId', 'userId']) ||
      !matches(grant, body.owner as SessionOwner) ||
      (body.op !== 'steps-stop' &&
        !options.current(grant) &&
        !(
          (body.op === 'steps-wait' || body.op === 'status') &&
          isHeld(runtime.controller, grant) &&
          options.usable?.(grant)
        ))
    )
      return null
    if (['run', 'prepareBrowser', 'countdown', 'open-download'].includes(String(body.op)))
      options.outside?.()
    switch (body.op) {
      case 'live-voice-vault-claim':
      case 'live-voice-vault-status':
        return (
          isSkybergaGrant(body.grant) &&
          sameGrant(grant, body.grant) &&
          options.voiceVault?.(body.op, body.grant, body.config, body.streamId, body.offerId) ===
            true
        )
      case 'live-mint':
      case 'live-status':
        return (
          options.liveMint?.(body.grant, body.config, body.op === 'live-mint', body.streamId) ===
          true
        )
      case 'status':
        return deviceStatus(grant, options)
      case 'steps': {
        const steps = readWorkSteps(body.steps)

        if (
          !options.steps ||
          !steps ||
          !isSkybergaGrant(body.grant) ||
          !sameGrant(grant, body.grant) ||
          !isTurnId(body.turnId) ||
          !isTurnId(body.work) ||
          !isMoment(body.asked)
        )
          return null

        const messageId =
          body.stepResult === 1 && isTurnId(body.messageId) ? body.messageId : undefined

        options.seen?.serves(isBarDestination(body.seer) ? body.seer : '')
        const begun = options.steps.start(
          grant,
          body.turnId,
          body.work,
          steps,
          body.asked,
          messageId,
          options.planned?.(body.turnId, messageId),
        )

        if (!begun || body.wait !== 1) return begun
        const over = performance.now() + FIRST_WAIT_MS

        // They did start: whatever goes wrong while waiting, the server asks for them by their id.
        return (await waited(body, grant.sessionId, over).catch(() => null)) ?? begun
      }
      case 'steps-result': {
        const { turnId, messageId, work } = body

        if (
          !options.steps ||
          !options.showResult ||
          !fields(
            body,
            ['method', 'op', 'owner', 'teamId', 'turnId', 'grant', 'messageId', 'work'],
            false,
          ) ||
          !isSkybergaGrant(body.grant) ||
          !sameGrant(grant, body.grant) ||
          !isTurnId(turnId) ||
          !isTurnId(messageId) ||
          !isTurnId(work)
        )
          return null

        return options.showResult({ grant, turnId, messageId, work }, options.steps)
      }
      // The grant changes at each pause, so the work itself is what is asked for.
      case 'steps-wait':
        return waited(body, grant.sessionId, until)
      case 'steps-stop':
        options.steps?.drop({
          ...(isMoment(body.at) && { at: body.at }),
          ...(isTurnId(body.turnId) && { turnId: body.turnId }),
        })

        return true
      case 'countdown':
      case 'open-download':
        return isSkybergaGrant(body.grant) && sameGrant(grant, body.grant)
          ? chromeStep(options, grant, body)
          : null
      case 'ink-frame':
      case 'ink':
        if (
          !isSkybergaGrant(body.grant) ||
          !sameGrant(grant, body.grant) ||
          typeof body.turnId !== 'string' ||
          !/^[a-zA-Z0-9._:-]{1,128}$/.test(body.turnId)
        )
          return null

        return body.op === 'ink-frame'
          ? options.ink?.issue(grant, body.turnId)
          : options.ink?.submit(body.request, grant, body.turnId)
      case 'prepareBrowser': {
        if (
          !isSkybergaGrant(body.grant) ||
          !sameGrant(body.grant, grant) ||
          grant.mode === 'show' ||
          !runtime.controller.acceptsLegacy(grant) ||
          runtime.checkCapture(grant).kind !== 'allowed' ||
          !isBrowserStartOrigin(body.origin) ||
          !options.prepareBrowser
        )
          return null
        const signal = runtime.controller.signalFor(grant)

        if (!signal) return null
        const prepared = await options.prepareBrowser(grant, body.origin, signal)

        return !signal.aborted &&
          options.current(grant) &&
          runtime.controller.acceptsLegacy(grant) &&
          runtime.checkCapture(grant).kind === 'allowed' &&
          isPreparedBrowser(prepared) &&
          prepared.browser.origin === body.origin
          ? prepared
          : null
      }
      case 'browser': {
        const signal = runtime.controller.signalFor(grant)

        return (
          signal !== null &&
          isSkybergaGrant(body.grant) &&
          sameGrant(body.grant, grant) &&
          runtime.checkCapture(grant).kind === 'allowed' &&
          isBrowserBinding(body.browser) &&
          options.browserAllowed(grant, body.browser, signal)
        )
      }
      case 'gate': {
        const req = body.request

        return fields(req, ['route', 'intent', 'grant']) &&
          req.route === 'action' &&
          isSkybergaGrant(req.grant) &&
          sameGrant(grant, req.grant) &&
          isActionIntent(req.intent) &&
          sameGrant(req.intent.grant, grant)
          ? runtime.checkAction(req.intent)
          : denied
      }
      case 'run': {
        const { turnId, intent } = body

        if (
          !isActionIntent(intent) ||
          !sameGrant(grant, intent.grant) ||
          typeof turnId !== 'string' ||
          !/^[a-zA-Z0-9._:-]{1,128}$/.test(turnId)
        )
          return null

        return runtime.submit(intent, turnId)
      }
      default:
        return null
    }
  }
}

export async function cloudRequest(
  b: Binding,
  connected: boolean,
  body?: string,
  signal?: AbortSignal,
  resultFor?: string,
) {
  const auth = authSession.context()

  if (!auth.token || auth.userId !== b.userId || !connected) throw new Error('Offline')
  const query = new URLSearchParams({ conversationId: b.conversationId, deviceId: b.deviceId })

  if (resultFor) query.set('resultFor', resultFor)
  const endpoint = body ? 'decide' : 'status?' + query.toString()
  const url = auth.api + '/teams/' + encodeURIComponent(b.teamId) + '/skyberga/' + endpoint

  return fetch(url, {
    method: body ? 'POST' : 'GET',
    body,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.any([auth.signal, signal ?? AbortSignal.timeout(6000)]),
    headers: {
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      Authorization: `Bearer ${auth.token}`,
      'Content-Type': 'application/json',
    },
  })
}
