// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import os from 'node:os'

import { stillCurrent } from '../../../account-request.ts'
import { agentAccount } from '../../../agent/http.ts'
import { onPageGone } from '../../../page-owner.ts'
import { projectScope, verifyTeam } from '../../../project-workspaces/service.ts'
import { owner } from '../../local-ipc-owner.ts'

import { MobileSimulatorFailure } from './errors.ts'

import type {
  MobileSimulatorChannel,
  MobileSimulatorRequests,
  MobileSimulatorResult,
} from '../../../../src/mexerica/mobile-simulator/contract.ts'
import type { MobileSimulatorService } from './service.ts'
import type { IpcMainInvokeEvent } from 'electron'

type Logger = (error: MobileSimulatorFailure) => void

export type MobileSimulatorHandlers = {
  [K in MobileSimulatorChannel]: (
    event: IpcMainInvokeEvent,
    teamId: string,
    input: MobileSimulatorRequests[K]['input'],
  ) => Promise<MobileSimulatorResult<MobileSimulatorRequests[K]['result']>>
}

const checkedTeams = new WeakMap<
  AbortSignal,
  Map<string, { until: number; ready: Promise<unknown> }>
>()

export function sanitizeDetail(detail: string, home = os.homedir()): string {
  let text = detail.trim().slice(0, 2000)

  if (home.length > 1) text = text.replaceAll(home, '~')

  return text
}

function defaultLog(error: MobileSimulatorFailure): void {
  const detail = error.detail ? sanitizeDetail(error.detail) : ''

  if (detail) console.error(`[mobile-simulator] ${error.code}: ${detail}`)
  else console.error(`[mobile-simulator] ${error.code}`)
}

async function contextFor(
  event: IpcMainInvokeEvent,
  teamId: string,
  gone: () => boolean,
): Promise<() => void> {
  const contents = owner(event)
  const account = await agentAccount()

  projectScope(account, teamId)
  const guard = () => {
    stillCurrent(account)
    if (gone() || contents.isDestroyed() || contents !== owner(event))
      throw new Error('Mobile simulator window changed')
  }

  guard()
  let teams = checkedTeams.get(account.signal)

  if (!teams) {
    teams = new Map()
    checkedTeams.set(account.signal, teams)
  }
  let membership = teams.get(teamId)

  if (!membership || membership.until <= Date.now()) {
    const ready = verifyTeam(account, teamId).catch((error: unknown) => {
      teams.delete(teamId)
      throw error
    })

    membership = { until: Date.now() + 15_000, ready }
    teams.set(teamId, membership)
  }
  await membership.ready
  guard()

  return guard
}

function request<K extends MobileSimulatorChannel>(
  service: MobileSimulatorService,
  run: (
    service: MobileSimulatorService,
    input: MobileSimulatorRequests[K]['input'],
  ) => Promise<MobileSimulatorRequests[K]['result']>,
  log: Logger,
): MobileSimulatorHandlers[K] {
  return (async (event: IpcMainInvokeEvent, teamId: string, input: unknown) => {
    const contents = owner(event)
    let gone = false
    const release = onPageGone(contents, () => {
      gone = true
    })

    try {
      const guard = await contextFor(event, teamId, () => gone)

      try {
        const value = await run(service, input as MobileSimulatorRequests[K]['input'])

        guard()

        return { ok: true, value }
      } catch (error) {
        if (error instanceof MobileSimulatorFailure) {
          log(error)

          return { ok: false, error: error.code }
        }
        throw error
      }
    } finally {
      release()
    }
  }) as MobileSimulatorHandlers[K]
}

export function createMobileSimulatorHandlers(
  service: MobileSimulatorService,
  log: Logger = defaultLog,
): MobileSimulatorHandlers {
  return {
    'mobile-simulator:diagnose': request<'mobile-simulator:diagnose'>(
      service,
      (current) => current.diagnose(),
      log,
    ),
    'mobile-simulator:list': request<'mobile-simulator:list'>(
      service,
      (current) => current.list(),
      log,
    ),
    'mobile-simulator:boot': request<'mobile-simulator:boot'>(
      service,
      (current, input) => current.boot(input),
      log,
    ),
    'mobile-simulator:shutdown': request<'mobile-simulator:shutdown'>(
      service,
      (current, input) => current.shutdown(input),
      log,
    ),
    'mobile-simulator:screenshot': request<'mobile-simulator:screenshot'>(
      service,
      (current, input) => current.screenshot(input),
      log,
    ),
    'mobile-simulator:appearance': request<'mobile-simulator:appearance'>(
      service,
      (current, input) => current.appearance(input),
      log,
    ),
    'mobile-simulator:input': request<'mobile-simulator:input'>(
      service,
      (current, input) => current.input(input),
      log,
    ),
    'mobile-simulator:open-simulator': request<'mobile-simulator:open-simulator'>(
      service,
      (current, input) => current.openSimulator(input),
      log,
    ),
    'mobile-simulator:release': request<'mobile-simulator:release'>(
      service,
      (current, input) => current.release(input),
      log,
    ),
  }
}
