// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { runCommand } from '@mexerica/sandbox'
import { AppError } from '@/lib/errors'
import { clientCall, nestedAllowed } from '@/mexerica/sandbox-nested/command'
import type { NestedCall } from '@/mexerica/sandbox-nested/command'
import { sandboxBinding } from '@/mexerica/sandbox/binding'
import { deviceAccessDeps } from './box-access'
import type { DeviceAccessDeps } from './box-access'
import { z } from 'zod'

import { tunnelBus } from './local-runtime/bus'
import { runtimePresenceStore } from './local-runtime/presence'
import { DeviceRuntimeSocket, UNSUPPORTED_CLOSE_CODE } from './local-runtime/socket'
import { requireShellAccess } from './manage-access'

import type { DeviceRuntimeSocketDeps } from './local-runtime/socket'

export const LOCAL_EXEC_DISPATCH_TIMEOUT_MS = 40_000
const resultSchema = z.object({
  stdout: z.string().max(1024 * 1024),
  stderr: z.string().max(1024 * 1024),
  exitCode: z.number().int(),
})

export type LocalExecDispatchOutcome =
  | { status: 'ok'; result: z.infer<typeof resultSchema> }
  | { status: 'timeout' }
  | { status: 'device_disconnected' }
  | { status: 'unsupported' }

type DispatchOptions = {
  teamId: string
  timeoutMs?: number
  expectedComputer?: { owner: string; binding: string | null }
  deps?: DeviceRuntimeSocketDeps
  access?: DeviceAccessDeps
  purpose?: 'exec' | 'terminal'
}

/** A host shell always requires allowLocalExec, even on a container-enabled device. */
export function dispatchLocalExec(
  userId: string,
  deviceId: string,
  command: string,
  options: DispatchOptions,
): Promise<LocalExecDispatchOutcome> {
  return dispatch(userId, deviceId, command, options)
}

/** The isolated route cannot submit a host shell command or request a terminal. */
export async function dispatchNestedExec(
  userId: string,
  deviceId: string,
  call: NestedCall,
  options: Pick<DispatchOptions, 'teamId' | 'deps' | 'access'> & { expectedStockBinding: string },
): Promise<LocalExecDispatchOutcome> {
  const rendered = clientCall(call)

  if (!rendered || !options.expectedStockBinding) return { status: 'unsupported' }

  return dispatch(
    userId,
    deviceId,
    rendered.command,
    {
      teamId: options.teamId,
      access: options.access,
      deps: options.deps,
      timeoutMs: rendered.timeoutMs,
    },
    options.expectedStockBinding,
  )
}

/** One command and result on the existing device tunnel; no second presence
 * connection, result POST, Redis result key, or polling loop. */
async function dispatch(
  userId: string,
  deviceId: string,
  command: string,
  options: DispatchOptions,
  nestedBinding?: string,
): Promise<LocalExecDispatchOutcome> {
  const access = options.access ?? deviceAccessDeps

  if (!(await access.role(userId, options.teamId)))
    throw new AppError(404, 'device_not_found', 'Device is not available')
  const purpose = options.purpose ?? 'exec'
  const device = await requireShellAccess(userId, options.teamId, deviceId, purpose, access)

  if (nestedBinding ? !nestedAllowed(device) : !device.allowLocalExec)
    throw new AppError(404, 'device_not_found', 'Device is not available')
  const binding = purpose === 'exec' ? await sandboxBinding(device, options.teamId) : null
  const expected = options.expectedComputer

  if (
    (nestedBinding !== undefined &&
      (binding?.provider !== 'stock' || binding.id !== nestedBinding)) ||
    (expected && (device.userId !== expected.owner || (binding?.id ?? null) !== expected.binding))
  )
    throw new AppError(404, 'device_not_found', 'Device is not available')
  const timeoutMs = options.timeoutMs ?? LOCAL_EXEC_DISPATCH_TIMEOUT_MS
  const execute = (text: string, signal?: AbortSignal) => {
    const socket = new DeviceRuntimeSocket(
      {
        userId: device.userId,
        actorId: userId,
        deviceId,
        teamId: options.teamId,
        purpose,
      },
      options.deps ?? { bus: tunnelBus(), presence: runtimePresenceStore() },
    )

    return new Promise<LocalExecDispatchOutcome>((resolve, reject) => {
      let settled = false
      const finish = (outcome: LocalExecDispatchOutcome) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        socket.close()
        resolve(outcome)
      }
      const abort = () => finish({ status: 'timeout' })
      const timer = setTimeout(abort, timeoutMs)

      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) return abort()

      socket.addEventListener('open', () => {
        if (!settled) socket.send(text)
      })
      socket.addEventListener('close', (event) => {
        finish({
          status: event.code === UNSUPPORTED_CLOSE_CODE ? 'unsupported' : 'device_disconnected',
        })
      })
      socket.addEventListener('message', (event) => {
        if (settled) return
        try {
          const result = resultSchema.parse(JSON.parse(String(event.data)))

          finish({ status: 'ok', result })
        } catch (error) {
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', abort)
          socket.close()
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      })
      void socket.connect()
    })
  }

  return binding ? runCommand(binding, command, timeoutMs, execute) : execute(command)
}
