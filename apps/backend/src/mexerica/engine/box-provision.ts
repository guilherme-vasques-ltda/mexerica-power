import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { createEngineHostCredential } from './box-host-auth'
import { HOST_UNIT, proveBoxIsolation, provisionBoxIsolation, WORK_UNIT } from './box-isolation'
import { IMAGE } from './box-isolation-policy'

import type { IsolatedBoxImage } from '@/config/box'
import type { AgentDeviceBox } from '@/lib/agent/devices/store'
import type { BoxIsolationExecutor } from './box-isolation'

type Target = { userId: string; deviceId: string; teamId: string; apiUrl: string }
type Services = {
  execute: (command: string, stdin?: string) => Promise<{ exitCode: number; stdout?: string }>
  issue: () => Promise<string>
  bind: (record: NonNullable<AgentDeviceBox['engineHost']>) => Promise<void>
  joined: () => Promise<void>
  activate: (id: string, publicKey?: string) => Promise<void>
  deactivate: (id: string) => Promise<void>
}

const start = `systemctl daemon-reload && systemctl start ${HOST_UNIT} ${WORK_UNIT}`
const unavailable = () => new AppError(503, 'box_unavailable', 'Isolated computer unavailable')

async function startServices(execute: Services['execute']) {
  if ((await execute(start)).exitCode !== 0) throw unavailable()
}

async function activate(
  deps: Pick<Services, 'activate' | 'deactivate' | 'execute'>,
  installationId: string,
  publicKey?: string,
) {
  await deps.activate(installationId, publicKey)
  try {
    if ((await deps.execute(`${IMAGE}/engine-host activate`)).exitCode !== 0) throw unavailable()
  } catch {
    await deps.deactivate(installationId)
    throw unavailable()
  }
}

export async function enrollIsolatedBox(image: IsolatedBoxImage, target: Target, deps: Services) {
  await provisionBoxIsolation(deps.execute, { fresh: true, artifacts: image.artifacts })
  await startServices(deps.execute)
  await proveBoxIsolation(deps.execute, 'enrollment', image.artifacts)
  const join = await deps.issue()
  const installationId = randomUUID()
  const { credential, credentialHash } = createEngineHostCredential()

  await deps.bind({ ownerId: target.userId, credentialHash, installationId, active: false })
  const packet = JSON.stringify({ ...target, credential, installationId, join })
  const result = await deps.execute(`${IMAGE}/engine-host enroll`, packet).catch(() => {
    throw unavailable()
  })

  const publicKey = result.stdout?.trim()

  if (result.exitCode !== 0 || !publicKey || !/^[A-Za-z0-9+/]{43}=$/u.test(publicKey))
    throw unavailable()
  await deps.joined()
  await proveBoxIsolation(deps.execute, 'enrollment', image.artifacts)
  await activate(deps, installationId, publicKey)
}

export async function resumeIsolatedBox(
  image: IsolatedBoxImage,
  installationId: string,
  deps: Pick<Services, 'execute' | 'activate' | 'deactivate'>,
) {
  await startServices(deps.execute)
  await proveBoxIsolation(deps.execute, 'resume', image.artifacts)
  await activate(deps, installationId)
}
