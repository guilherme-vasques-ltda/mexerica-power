import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { createEngineHostCredential } from './box-host-auth'
import {
  HOST_UNIT,
  proveBoxIsolation,
  proveBoxUnlocked,
  provisionBoxIsolation,
  WORK_UNIT,
} from './box-isolation'
import { BUS, HOST_BUS, HOST_SOCKET, IMAGE, PI_UNIT, SECRET_SERVICE } from './box-isolation-policy'

import type { IsolatedBoxImage } from '@/config/box'
import type { AgentDeviceBox } from '@/lib/agent/devices/store'

type Target = { userId: string; deviceId: string; teamId: string; apiUrl: string }
type Services = {
  execute: (command: string, stdin?: string) => Promise<{ exitCode: number; stdout?: string }>
  issue: () => Promise<string>
  bind: (record: NonNullable<AgentDeviceBox['engineHost']>) => Promise<void>
  joined: () => Promise<void>
  activate: (id: string, publicKey?: string) => Promise<void>
  deactivate: (id: string) => Promise<void>
}

const start = `systemctl --job-mode=ignore-dependencies start ${HOST_UNIT} && systemctl start ${WORK_UNIT}`
const unavailable = () => new AppError(503, 'box_unavailable', 'Isolated computer unavailable')
const unlockRequired = () =>
  new AppError(
    409,
    'box_unlock_required',
    'Unlock the isolated computer’s keyring before starting it.',
  )

const piUnits = PI_UNIT.replace('@.', '@*.')
const stoppedServices = [
  "/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C /bin/bash --noprofile --norc <<'MEXERICA_BOX_STOP'",
  'set -eu',
  `systemctl --system stop ${HOST_UNIT} ${SECRET_SERVICE} ${BUS}`,
  `for unit in ${HOST_UNIT} ${SECRET_SERVICE} ${BUS}; do`,
  '  state=$(systemctl --system show --value --property=ActiveState "$unit")',
  '  main=$(systemctl --system show --value --property=MainPID "$unit")',
  '  control=$(systemctl --system show --value --property=ControlPID "$unit")',
  '  [[ $state = inactive && $main = 0 && $control = 0 ]] || exit 1',
  'done',
  `running=$(systemctl --system list-units --type=service --state=active,activating,deactivating,reloading --plain --no-legend --no-pager '${piUnits}')`,
  '[[ -z $running ]]',
  'jobs=$(systemctl --system list-jobs --no-legend --no-pager)',
  'while read -r id unit rest; do',
  `  case "$unit" in ${HOST_UNIT}|${SECRET_SERVICE}|${BUS}|${piUnits}) exit 1 ;; esac`,
  'done <<< "$jobs"',
  `[[ ! -e ${HOST_SOCKET} && ! -L ${HOST_SOCKET} && ! -e ${HOST_BUS} && ! -L ${HOST_BUS} ]]`,
  'MEXERICA_BOX_STOP',
].join('\n')

export async function stopIsolatedBox(execute: Services['execute']) {
  if ((await execute(stoppedServices)).exitCode !== 0) throw unavailable()
}

async function startServices(execute: Services['execute']) {
  await proveBoxUnlocked(execute).catch(() => {
    throw unlockRequired()
  })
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
