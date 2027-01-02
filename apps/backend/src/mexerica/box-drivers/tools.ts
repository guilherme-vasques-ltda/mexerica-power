// What list_boxes, create_box and update_box do beyond the origin's instabox stop, start and
// delete: the same tools for a machine of another provider (`provider`), and the actions a driver
// or instabox declares. An action nobody declared is refused in words the Bot can pass on. A turn
// no person started never creates a machine nor runs an action that cannot be undone, and
// whatever orders or grows a machine first passes the account's limit.
import { z } from 'zod'

import { deviceAccessDeps, requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { boxConnection } from '@/lib/agent/devices/box-instabox-account'
import { QUICK_TIMEOUT_MS } from '@/lib/agent/devices/box-instabox-client'
import { boxSize } from '@/lib/agent/devices/box-instabox-limit'
import { accountLimit, accountUse } from '@/mexerica/box-accounts/limit'
import { listBoxAccounts } from '@/mexerica/box-accounts/store'
import { boxAccountView } from '@/mexerica/box-accounts/view'

import { BOX_TOOL_ACTIONS, isDestructiveBoxAction } from './actions'
import { askBoxCard, confirmOnCard } from './approval'
import { orderDriverBox } from './create-driver-box'
import { requireBoxDriver, updateDriverBox } from './driver-actions'
import { updateInstaboxBox } from './instabox-tool'
import { cloudMachineLifecycleDeps, ref } from './lifecycle'

import type { BoxToolAction } from './actions'
import type { BoxCardRequest } from './approval'
import type { BoxConfirm, BoxToolCtx, BoxToolDeps, UpdateBoxInput } from './tool-types'
import type { BoxDriver } from './types'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { BoxSpend } from '@/mexerica/box-accounts/limit'

export type { BoxToolCtx, BoxToolDeps, UpdateBoxInput } from './tool-types'

export const boxProviderField = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .optional()
  .describe('Leave out for instabox; otherwise a provider id from list_boxes.')

/** update_box's fields beyond deviceId and action. */
export const updateBoxFields = {
  provider: boxProviderField,
  action: z.enum(BOX_TOOL_ACTIONS),
  snapshotId: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe('For delete_snapshot and restore.'),
  name: z.string().trim().min(1).max(63).optional().describe('For snapshot: its name.'),
  vcpus: z.number().int().min(1).optional().describe('For resize on instabox.'),
  size: z.string().trim().min(1).max(64).optional().describe('For resize on another provider.'),
  hours: z.number().int().min(1).max(168).optional().describe('For extend: how many more hours.'),
  port: z.number().int().min(1).max(65535).optional().describe('For expose_port.'),
}

export const UPDATE_BOX_ACTIONS_HELP =
  ' Besides stop, start and delete, a Box may offer snapshot, list_snapshots, delete_snapshot ' +
  '(cannot be undone), restore (puts its disks back to one of its snapshots, losing what changed ' +
  'since), resize (shuts the Box down first), extend, fork and expose_port; list_boxes says ' +
  'which, and the rest are refused. delete, delete_snapshot and restore wait for the person to ' +
  'approve them on a card in the conversation.'

/** The origin's own calls: stop, start and delete of an instabox Box. */
export const isOriginBoxCall = ({
  provider,
  action,
}: Pick<UpdateBoxInput, 'provider' | 'action'>) =>
  isInstabox(provider) && (action === 'stop' || action === 'start' || action === 'delete')

export const isInstabox = (provider: string | undefined) => !provider || provider === 'instabox'

/**
 * A person is there only in a turn they started and are watching: an automation, a schedule, a
 * turn with no origin and one another thread woke all count as nobody there.
 */
const withPerson = (ctx: BoxToolCtx) => ctx.turnOrigin === 'user' && ctx.turnHuman === true

type SpendingDeps = Pick<BoxToolDeps, 'withinAccountLimit' | 'countAccountUse' | 'card'>

/** Spending within the account's limit goes ahead; over it, or with no account, the person's yes. */
async function confirmSpending(
  ctx: BoxToolCtx,
  provider: string,
  request: BoxCardRequest,
  spend: BoxSpend,
  deps: SpendingDeps,
) {
  if (await deps.withinAccountLimit(ctx, provider, request.action, spend)) return
  await confirmOnCard(ctx, request, deps.card)
  await deps.countAccountUse(ctx, provider, request.action, spend)
}

/** What a new machine would be: its size and the account billed, as the card names them. */
export type BoxCreation = BoxSpend & { account?: string; detail?: string }

function assertPerson(ctx: BoxToolCtx) {
  if (!withPerson(ctx))
    throw new Error(
      'A computer is created only in a turn a person started. Ask the person to create it.',
    )
}

/** Creating a machine: only in a turn a person started, and within the account's limit. */
export async function assertBoxCreation(
  ctx: BoxToolCtx,
  provider: string,
  deps: SpendingDeps = defaultBoxToolDeps(),
  box = provider,
  { account, detail, ...spend }: BoxCreation = {},
): Promise<void> {
  assertPerson(ctx)
  const request: BoxCardRequest = {
    action: 'create',
    deviceId: '',
    box,
    account: account ?? provider,
  }

  await confirmSpending(ctx, provider, detail ? { ...request, detail } : request, spend, deps)
}

/** create_box on instabox: the size it would have and the account it is billed to, on the card. */
export async function assertInstaboxCreation(
  ctx: BoxToolCtx,
  account: { id: string; label: string },
  vcpus: number | undefined,
  box: string,
  deps: SpendingDeps = defaultBoxToolDeps(),
  sizeOf: typeof boxSize = boxSize,
): Promise<void> {
  const size = withPerson(ctx)
    ? await sizeOf(vcpus, { teamId: ctx.teamId, accountId: account.id }).catch(() => undefined)
    : undefined
  const chosen = size?.vcpus ?? vcpus

  await assertBoxCreation(ctx, 'instabox', deps, box, {
    accountId: account.id,
    account: account.label,
    ...(chosen === undefined ? {} : { vcpus: chosen, detail: `${String(chosen)} vCPU` }),
  })
}

/** Every action update_box adds, and delete, runs only in a turn a person started. */
export function assertBoxAction(ctx: BoxToolCtx, action: BoxToolAction): void {
  if (action !== 'stop' && action !== 'start' && !withPerson(ctx))
    throw new Error(
      `update_box ${action} runs only in a turn a person started, who is asked first.`,
    )
}

/** Right before the Box changes: the card for what cannot be undone, the limit for what costs. */
export async function confirmBoxAction(
  ctx: BoxToolCtx,
  provider: string,
  request: Omit<BoxCardRequest, 'action'> & { action: BoxToolAction; spend?: BoxSpend },
  deps: SpendingDeps,
): Promise<void> {
  const { action } = request

  const { spend = {}, ...card } = request

  if (isDestructiveBoxAction(action)) await confirmOnCard(ctx, { ...card, action }, deps.card)
  if (action === 'resize' || action === 'extend')
    await confirmSpending(ctx, provider, { ...card, action }, spend, deps)
}

/** The machines of `provider` this caller may use, with what the provider says of each. */
export async function listDriverBoxes(
  ctx: BoxToolCtx,
  provider: string,
  deps: BoxToolDeps = defaultBoxToolDeps(),
) {
  const driver = requireBoxDriver(deps, provider)
  const rows = (await deps.lifecycle.machines.listTeam(ctx.teamId)).filter(
    (row) => row.provider === provider && !row.endingAt && !row.sandboxTask,
  )
  const balances = new Map<string, ReturnType<NonNullable<BoxDriver['balance']>>>()
  const balanceOf = (accountId?: string) => {
    const key = accountId ?? ''

    if (!balances.has(key))
      balances.set(
        key,
        driver.balance?.(accountId).catch(() => undefined) ?? Promise.resolve(undefined),
      )

    return balances.get(key)
  }
  const boxes = await Promise.all(
    rows.map(async (row) => {
      const usable = row.deviceId
        ? await deps.access(ctx, row.deviceId, 'use').then(
            () => true,
            () => false,
          )
        : row.createdBy === ctx.userId

      if (!usable) return null
      const balance = await balanceOf(row.accountId)

      return {
        provider,
        deviceId: row.deviceId,
        state: row.machineId ? await driver.state(ref(row)) : 'starting',
        ...(row.expiresAt ? { expiresAt: row.expiresAt.toISOString() } : {}),
        ...(balance ? { accountBalance: balance } : {}),
      }
    }),
  )

  return {
    provider,
    accounts: await deps.boxAccounts(ctx.teamId, provider),
    boxes: boxes.filter((box) => box !== null),
  }
}

/** Only a team administrator present in the conversation can order a computer. */
export async function createDriverBox(
  ctx: BoxToolCtx,
  provider: string,
  deps: BoxToolDeps = defaultBoxToolDeps(),
  input: { accountId?: string; name?: string; size?: string } = {},
) {
  const driver = requireBoxDriver(deps, provider)

  assertPerson(ctx)
  if ((await deps.role(ctx.userId, ctx.teamId)) !== 'ADMINISTRATOR')
    throw new Error('Only a team administrator can create a computer.')
  if (!driver.account || driver.provider !== provider)
    throw new Error(`Computers from ${provider} cannot be created from a conversation yet.`)

  return orderDriverBox(ctx, driver, deps, input)
}

/** update_box for anything but the origin's own calls. */
export async function updateBox(
  ctx: BoxToolCtx,
  input: UpdateBoxInput,
  originBox: (level: 'manage' | 'owner') => Promise<AgentDevice>,
  deps: BoxToolDeps = defaultBoxToolDeps(),
) {
  const provider = input.provider ?? 'instabox'

  assertBoxAction(ctx, input.action)
  const confirm: BoxConfirm = (request) =>
    confirmBoxAction(ctx, provider, { ...request, action: input.action }, deps)

  return isInstabox(input.provider)
    ? updateInstaboxBox(input, originBox, deps, confirm)
    : updateDriverBox(ctx, { ...input, provider }, deps, confirm)
}

/** The production dependencies with the ones a caller passes in their place. */
export const boxToolDeps = (overrides: Partial<BoxToolDeps> = {}): BoxToolDeps => ({
  ...defaultBoxToolDeps(),
  ...overrides,
})

export function defaultBoxToolDeps(): BoxToolDeps {
  return {
    lifecycle: cloudMachineLifecycleDeps(),
    access: (ctx, deviceId, level) => requireDeviceAccess(ctx.userId, ctx.teamId, deviceId, level),
    instaboxConnection: (box) => boxConnection(box, QUICK_TIMEOUT_MS),
    instaboxSize: (vcpus, box) => boxSize(vcpus, box),
    withinAccountLimit: accountLimit(),
    countAccountUse: accountUse(),
    boxAccounts: async (teamId, provider) =>
      (await listBoxAccounts(teamId, provider)).map(boxAccountView),
    card: askBoxCard,
    role: deviceAccessDeps.role,
    now: () => new Date(),
  }
}
