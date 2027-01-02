// A team account pays for this computer. Approval names the exact account, and is never
// an override for a rejected key, a lost role or an exhausted account limit.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { config } from '@/config'
import { CLI_INSTALL_COMMAND } from '@/lib/agent/devices/box-instabox-client'
import { hashDeviceSecret, issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'

import { confirmOnCard } from './approval'
import { hostStartFor } from './host-start'
import { endCloudMachine } from './lifecycle'

import type { CloudMachine } from './machines'
import type { BoxToolCtx, BoxToolDeps } from './tool-types'
import type { BoxDriver } from './types'

async function issueToken(userId: string, cloudMachineId: string, label: string) {
  return (await issueDeviceJoinToken(userId, { cloudMachineId, label, expiresInSec: 600 })).token
}

async function waitForDevice(deps: BoxToolDeps, id: string, machineId: string) {
  for (let poll = 0; poll < 240; poll++) {
    const row = await deps.lifecycle.machines.find(id)

    if (
      !row ||
      row.endingAt ||
      row.machineId !== machineId ||
      !row.expiresAt ||
      row.expiresAt <= deps.now()
    )
      break
    if (row.deviceId) return row.deviceId
    await (deps.waitForJoinPoll?.() ?? sleep(1000))
  }
  throw new Error('The computer did not join.')
}

export async function orderDriverBox(
  ctx: BoxToolCtx,
  driver: BoxDriver,
  deps: BoxToolDeps,
  { accountId, name, size }: { accountId?: string; name?: string; size?: string },
) {
  if (!config.mexericaSandboxRouting) throw new Error('Sandbox creation is disabled.')
  const { teamId, userId } = ctx
  const { provider } = driver
  const label = name ?? 'Agent Box'

  if (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== userId)
    throw new Error('Only the conversation owner may create a computer here.')
  const select = async (id?: string) => {
    const available = (await deps.boxAccounts(teamId, provider)).filter(
      (a) => a.provider === provider && (id === undefined || a.id === id),
    )
    const account = available[0]

    if (available.length !== 1 || !account?.id || account.keyRejectedAt)
      throw new Error('Choose a valid accountId from list_boxes for this provider and team.')

    return account
  }
  const hostEnv = deps.lifecycle.hostEnv()

  if (!hostEnv.MEXERICA_CLI_INSTALL_URL || !hostEnv.NUPHOS_API_URL)
    throw new Error('No computer installer or public server URL is configured.')
  const setup = { command: CLI_INSTALL_COMMAND, envs: hostEnv }
  const account = await select(accountId)
  const hours = account.limits.autoStopHours

  await confirmOnCard(
    ctx,
    {
      action: 'create',
      deviceId: '',
      box: label,
      account: account.label,
      detail: [provider, size, `${String(hours)} h`].filter(Boolean).join(' · '),
    },
    deps.card,
  )
  if (
    (await deps.role(userId, teamId)) !== 'ADMINISTRATOR' ||
    JSON.stringify(await select(account.id)) !== JSON.stringify(account)
  )
    throw new Error('The account or administrator changed. Review the order again.')

  if (!(await deps.withinAccountLimit(ctx, provider, 'create', { accountId: account.id, size })))
    throw new Error('The account limit does not allow this computer.')
  const createdAt = deps.now()
  const stopAfterSeconds = hours * 3600
  const expiresAt = new Date(createdAt.getTime() + stopAfterSeconds * 1000)
  const row: CloudMachine = {
    _id: randomUUID(),
    teamId,
    provider,
    accountId: account.id,
    userId,
    createdBy: userId,
    createdAt,
    expiresAt,
    ephemeral: driver.ephemeral,
    ...(size ? { size } : {}),
  }
  const { machines } = deps.lifecycle

  await machines.insert(row)
  try {
    const token = await (deps.issueDriverToken ?? issueToken)(userId, row._id, label)
    const ref = hashDeviceSecret(token)

    try {
      if (!(await machines.setJoinToken(row._id, ref))) throw new Error('Order cancelled.')
    } catch (error) {
      await deps.lifecycle.revokeJoinToken(ref)
      throw error
    }
    const machine = await driver.create({
      teamId,
      accountId: account.id,
      label,
      requestId: row._id,
      stopAfterSeconds,
      ...(size ? { size } : {}),
      setup,
      host: hostStartFor(driver, { ...hostEnv, NUPHOS_JOIN_TOKEN: token }),
      ordered: async (machineId) => {
        if (!machineId || !(await machines.setMachine(row._id, machineId)))
          throw new Error('Order cancelled.')
      },
    })
    const deviceId = await waitForDevice(deps, row._id, machine.machineId)

    return { deviceId, label, provider, accountId: account.id, expiresAt: expiresAt.toISOString() }
  } catch {
    // Driver errors can contain the setup command or the credential passed to the host.
    await endCloudMachine(deps.lifecycle, row).catch(() => {
      throw new Error('Creation failed. Cleanup is pending and billing may continue.')
    })
    throw new Error('The computer could not join. The order was cleaned up.')
  }
}
