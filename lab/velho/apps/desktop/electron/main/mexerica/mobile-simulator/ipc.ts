// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import os from 'node:os'

import { onPageGone } from '../../../page-owner.ts'
import { owner } from '../../local-ipc-owner.ts'
import { ipcContext } from '../../project-workspace-ipc.ts'

import { MobileSimulatorFailure } from './errors.ts'
import { ownerIdPattern } from './validate.ts'

import type {
  MobileSimulatorChannel,
  MobileSimulatorRequests,
  MobileSimulatorResult,
} from '../../../../shared/mexerica/mobile-simulator.ts'
import type { MobileSimulatorContext, MobileSimulatorService } from './service.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

type Logger = (error: MobileSimulatorFailure) => void

export type MobileSimulatorHandlers = {
  [K in MobileSimulatorChannel]: (
    event: IpcMainInvokeEvent,
    teamId: string,
    input: MobileSimulatorRequests[K]['input'],
  ) => Promise<MobileSimulatorResult<MobileSimulatorRequests[K]['result']>>
}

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

export function accountKey(account: {
  api: string
  userId: string | null
  epoch?: number
}): string {
  return `${account.api}|${account.userId ?? ''}|${String(account.epoch ?? 0)}`
}

function ownerIdFromInput(input: unknown): string | null {
  if (typeof input !== 'object' || input === null) return null
  const value = (input as { ownerId?: unknown }).ownerId

  if (typeof value !== 'string' || value.startsWith('-') || !ownerIdPattern.test(value)) return null

  return value
}

function request<K extends MobileSimulatorChannel>(
  service: MobileSimulatorService,
  channel: K,
  run: (
    service: MobileSimulatorService,
    input: MobileSimulatorRequests[K]['input'],
    context: MobileSimulatorContext,
  ) => Promise<MobileSimulatorRequests[K]['result']>,
  log: Logger,
  watchedAccounts: WeakSet<AbortSignal>,
  pageOwners: WeakMap<WebContents, Map<string, () => void>>,
): MobileSimulatorHandlers[K] {
  return (async (event: IpcMainInvokeEvent, teamId: string, input: unknown) => {
    const contents = owner(event)
    let gone = false
    const release = onPageGone(contents, () => {
      gone = true
    })

    try {
      const { account, guard } = await ipcContext(event, teamId, () => gone)
      const accountId = accountKey(account)
      const context: MobileSimulatorContext = { teamId, account: accountId }

      if (!watchedAccounts.has(account.signal)) {
        watchedAccounts.add(account.signal)
        const forget = () => {
          void service.releaseAccount(accountId).catch(() => {})
        }

        if (account.signal.aborted) forget()
        else account.signal.addEventListener('abort', forget, { once: true })
      }

      const ownerId = ownerIdFromInput(input)
      const tracksOwner =
        (channel === 'mobile-simulator:boot' || channel === 'mobile-simulator:release') &&
        ownerId !== null
      const pageKey = tracksOwner ? `${teamId}|${accountId}|${ownerId}` : null

      if (pageKey && ownerId) {
        let owners = pageOwners.get(contents)

        if (!owners) {
          owners = new Map()
          pageOwners.set(contents, owners)
        }
        if (!owners.has(pageKey)) {
          const unregister = onPageGone(contents, () => {
            const current = pageOwners.get(contents)

            current?.delete(pageKey)
            void service.release({ ownerId }, context).catch(() => {})
          })

          owners.set(pageKey, unregister)
        }
      }

      try {
        const value = await run(service, input as MobileSimulatorRequests[K]['input'], context)

        if (channel === 'mobile-simulator:release' && pageKey) {
          const unregister = pageOwners.get(contents)?.get(pageKey)

          pageOwners.get(contents)?.delete(pageKey)
          unregister?.()
        }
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
  const watchedAccounts = new WeakSet<AbortSignal>()
  const pageOwners = new WeakMap<WebContents, Map<string, () => void>>()
  const handle = <K extends MobileSimulatorChannel>(
    channel: K,
    run: (
      current: MobileSimulatorService,
      input: MobileSimulatorRequests[K]['input'],
      context: MobileSimulatorContext,
    ) => Promise<MobileSimulatorRequests[K]['result']>,
  ) => request(service, channel, run, log, watchedAccounts, pageOwners)

  return {
    'mobile-simulator:diagnose': handle('mobile-simulator:diagnose', (current) =>
      current.diagnose(),
    ),
    'mobile-simulator:list': handle('mobile-simulator:list', (current) => current.list()),
    'mobile-simulator:boot': handle('mobile-simulator:boot', (current, input, context) =>
      current.boot(input, context),
    ),
    'mobile-simulator:shutdown': handle('mobile-simulator:shutdown', (current, input, context) =>
      current.shutdown(input, context),
    ),
    'mobile-simulator:screenshot': handle('mobile-simulator:screenshot', (current, input) =>
      current.screenshot(input),
    ),
    'mobile-simulator:appearance': handle('mobile-simulator:appearance', (current, input) =>
      current.appearance(input),
    ),
    'mobile-simulator:input': handle('mobile-simulator:input', (current, input) =>
      current.input(input),
    ),
    'mobile-simulator:open-simulator': handle('mobile-simulator:open-simulator', (current, input) =>
      current.openSimulator(input),
    ),
    'mobile-simulator:release': handle('mobile-simulator:release', (current, input, context) =>
      current.release(input, context),
    ),
  }
}
