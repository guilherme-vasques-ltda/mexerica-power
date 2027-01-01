// Mexerica (MEP-2769): the one way a conversation moves, whoever asked for it: the message box's
// menu, the list of AIs, the pressure notice or the Agent's details.
import { api } from '../../api'
import { isRouteNotFound, parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'

import { destinationRefusal } from './destination'
import { fileMoveFailure } from './files'
import { errorCode, moveFailureReason } from './moveFailure'
import { movePlan } from './movePlan'
import { accessSnapshot, movePreviewChanged } from './movePreview'
import { moveKey, readMove, writeMove, inState } from './moveStore'
import { answeredInTime } from './services'

import type { MoveDestinationCheck } from './destination'
import type { MovePlan, MoveRequest } from './moveStore'

export const MOVE_RETRY_MS = 3_000

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const sending = new Set<string>()
/** Asked to stop the response while a retry was already on its way. */
const stopNext = new Set<string>()

const moveTitle = (bot: boolean) =>
  bot ? t('Could not move this Bot') : t('Could not move this task')

function stopRetrying(key: string) {
  clearTimeout(timers.get(key))
  timers.delete(key)
}

function fail(
  key: string,
  request: MoveRequest,
  reason: string,
  again?: MovePlan | 'check',
  cause?: unknown,
) {
  stopRetrying(key)
  if (request.surface === 'composer') {
    writeMove(key, { step: 'failed', request, reason, again })

    return
  }
  writeMove(key, undefined)
  const files = cause
    ? fileMoveFailure(cause, { label: request.from.name }, { label: request.to.name })
    : undefined

  if (cause && !files && errorCode(cause)) toast.apiError(moveTitle(request.bot), cause)
  else toast.error(moveTitle(request.bot), files ?? reason)
}

async function check(request: MoveRequest) {
  try {
    return await api.agentCheckConversationMove(
      request.sessionId,
      request.teamId,
      request.to.runtimeId,
    )
  } catch (cause) {
    // Only an explicit missing route proves this backend predates the optional preview.
    if (isRouteNotFound(parseAtlasError(cause))) return null
    throw cause
  }
}

export async function startMove(request: MoveRequest) {
  const key = moveKey(request.teamId, request.sessionId)
  const current = readMove(key)?.step

  if (current === 'checking' || current === 'waiting' || current === 'moving') return
  writeMove(key, { step: 'checking', request })
  let answer: MoveDestinationCheck | null

  try {
    answer = await answeredInTime(check(request))
  } catch {
    fail(key, request, t('Check your connection and try again.'), 'check')

    return
  }
  const refusal = destinationRefusal({ label: request.to.name }, answer)

  if (refusal) {
    fail(key, request, refusal, 'check')

    return
  }
  const { ask, plan, ...asking } = movePlan(request, answer)

  if (ask)
    writeMove(key, { step: 'asking', request, plan, ...asking, access: accessSnapshot(answer) })
  else await send(key, request, plan)
}

/** `stop`: no waiting for the response. `quiet`: a retry, which keeps the waiting notice. */
async function send(
  key: string,
  request: MoveRequest,
  plan: MovePlan,
  { stop = false, quiet = false } = {},
) {
  if (sending.has(key)) return
  sending.add(key)
  stopRetrying(key)
  if (!quiet) {
    writeMove(key, { step: 'moving', request, plan })
    request.setMoving(true)
  }
  const whenIdle = plan.waits && !stop
  const options = {
    ...(whenIdle ? { whenIdle: true as const } : {}),
    ...(plan.undo ? { undo: true as const } : {}),
  }

  try {
    const result = await api.agentMoveConversationRuntime(
      request.sessionId,
      request.teamId,
      request.to.runtimeId,
      plan.grant || undefined,
      plan.carryFiles || undefined,
      plan.projectChanges.length ? plan.projectChanges : undefined,
      ...(plan.waits || plan.undo ? ([options] as const) : ([] as const)),
    )

    await request.moved(result)
    if (request.surface === 'composer')
      writeMove(key, {
        step: 'moved',
        request,
        canUndo: plan.waits && !plan.undo,
        ...(result.projectPackage ? { projectPackage: result.projectPackage } : {}),
      })
    else writeMove(key, undefined)
  } catch (cause) {
    request.setMoving(false)
    console.warn('[agent] conversation move failed', cause)
    const cancelled = quiet && readMove(key)?.step !== 'waiting'

    if (cancelled) return
    if (whenIdle && errorCode(cause) === 'conversation_busy') {
      writeMove(key, { step: 'waiting', request, plan })
      timers.set(
        key,
        setTimeout(
          () => (stopNext.delete(key) ? stopAndMove(key) : retryWaiting(key)),
          stopNext.has(key) ? 0 : MOVE_RETRY_MS,
        ),
      )

      return
    }
    const again = errorCode(cause) === 'runtime_undo_unavailable' ? undefined : plan

    fail(key, request, moveFailureReason(cause, request.to.name), again, cause)
  } finally {
    sending.delete(key)
  }
}

/** A waiting move tries again, on its timer or once the response ends. */
export function retryWaiting(key: string) {
  const state = inState(key, 'waiting')

  if (state) void send(key, state.request, state.plan, { quiet: true })
}

export function stopAndMove(key: string) {
  const state = inState(key, 'waiting')

  if (!state) return
  if (sending.has(key)) stopNext.add(key)
  else void send(key, state.request, state.plan, { stop: true })
}

export async function confirmMove(key: string, stillHere: () => boolean = () => true) {
  const state = inState(key, 'asking')

  if (!state || state.confirming) return
  const { request, plan } = state

  // Re-read every part of the preview, not only service access: files and computer grants can
  // change while the person is looking at the confirmation.
  const pending = { ...state, confirming: true, error: undefined }

  writeMove(key, pending)
  let latest: MoveDestinationCheck | null

  try {
    latest = await answeredInTime(check(request))
  } catch (cause) {
    const held = inState(key, 'asking')

    if (held !== pending) return
    if (!stillHere()) {
      writeMove(key, { ...held, confirming: false })

      return
    }
    writeMove(key, {
      ...held,
      confirming: false,
      error: t('Check your connection and try again.'),
    })
    if (request.surface === 'details')
      toast.apiError(moveTitle(request.bot), cause, {
        fallback: t('Check your connection and try again.'),
      })

    return
  }
  const held = inState(key, 'asking')

  // Cancelled, or the person went elsewhere meanwhile: nothing moves behind them.
  if (held !== pending) return
  if (!stillHere()) {
    writeMove(key, { ...held, confirming: false })

    return
  }
  if (!latest && held.access === null) return send(key, request, plan)
  if (!latest) {
    writeMove(key, { ...held, confirming: false, error: t('Check your connection and try again.') })

    return
  }
  const refusal = destinationRefusal({ label: request.to.name }, latest)

  if (refusal) {
    fail(key, request, refusal, 'check')

    return
  }
  const refreshed = movePlan(request, latest, plan.projectChanges)

  if (movePreviewChanged(held, refreshed, accessSnapshot(latest))) {
    writeMove(key, {
      ...held,
      ...refreshed,
      plan: { ...refreshed.plan, projectChanges: [] },
      services: refreshed.services,
      access: accessSnapshot(latest),
      confirming: false,
      changed: true,
    })

    return
  }
  await send(key, request, plan)
}

export { selectProjectChange } from './moveStore'

export function cancelMove(key: string) {
  stopRetrying(key)
  stopNext.delete(key)
  writeMove(key, undefined)
}

export function retryMove(key: string) {
  const state = inState(key, 'failed')

  if (!state?.again) return
  writeMove(key, undefined)
  if (state.again === 'check') void startMove(state.request)
  else void send(key, state.request, state.again)
}

export function undoMove(key: string) {
  const state = inState(key, 'moved')
  const back = state?.request.from.runtimeId

  if (!state?.canUndo || !back) return
  const { request } = state

  void send(
    key,
    {
      ...request,
      from: { runtimeId: request.to.runtimeId, name: request.to.name },
      to: { runtimeId: back, name: request.from.name },
    },
    { waits: true, grant: false, carryFiles: false, projectChanges: [], undo: true },
  )
}

/** The next message the person sends leaves the last move behind. */
export function moveNoticeSeen(key: string) {
  const step = readMove(key)?.step

  if (step === 'moved' || step === 'failed') writeMove(key, undefined)
}
