// The team's cloud machine accounts (E0b), mirroring the instabox accounts' routes: any member
// reads them, only an administrator connects, changes or removes one, and connecting or changing
// one asks for a recent sign-in (step-up.ts). The key is checked with a read that costs nothing and
// never comes back: not in a response, a log or an error.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { mongoCloudMachineStore } from '../box-drivers/machines'
import { BOX_DRIVERS } from '../box-drivers/registry'
import { requireTeamAdmin } from '../skill-packs/scope-gates'

import {
  canSealBoxKeys,
  findBoxAccount,
  insertBoxAccount,
  listBoxAccounts,
  removeBoxAccount,
  replaceBoxAccountKey,
  updateBoxAccount,
} from './store'
import {
  BOX_ACCOUNTS_VERSION,
  accountDriver,
  accountProviders,
  boxAccountView,
  limitsSchema,
} from './view'

import type { BoxAccount, BoxAccountLimits } from './store'
import type { BoxDriverRegistry } from '../box-drivers/registry'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const apiKey = z.string().trim().min(8).max(4096)
const label = z.string().trim().min(1).max(100)
const bindSchema = z
  .object({ provider: z.string().trim().min(1).max(64), label, apiKey, limits: limitsSchema })
  .strict()
const changeSchema = z
  .object({ label: label.optional(), limits: limitsSchema.optional(), apiKey: apiKey.optional() })
  .strict()
const idParam = z.object({ accountId: z.guid() })

type Drivers = Pick<BoxDriverRegistry, 'boxDriver' | 'boxProviders'>

export type BoxAccountRouteDeps = {
  drivers?: Drivers
  /** The account's machines, also the ones still ending: until gone they may bill and need the key. */
  machinesOn?: (teamId: string, accountId: string) => Promise<string[]>
}

export const machinesOnAccount = async (teamId: string, accountId: string) =>
  (await mongoCloudMachineStore().listTeam(teamId))
    .filter((row) => row.accountId === accountId)
    .map((row) => row.deviceId ?? row.machineId)

function supported(provider: string, drivers: Drivers) {
  const driver = accountDriver(provider, drivers)

  if (!driver)
    throw new AppError(400, 'box_provider_unknown', 'This server has no such cloud provider.')

  return driver
}

function checkLimits(limits: BoxAccountLimits, usdCap: boolean) {
  if (limits.usdPerDay !== undefined && !usdCap)
    throw new AppError(400, 'box_usd_cap_unsupported', 'This provider does not report spending.')
}

/** The provider's verdict on a key, worded by us so nothing it said (or the key) gets out. */
async function verify(provider: string, key: string, drivers: Drivers) {
  try {
    await supported(provider, drivers).account.verifyKey(key)
  } catch (error) {
    if (error instanceof AppError && error.status === 400)
      throw new AppError(400, 'box_account_key_rejected', 'The provider did not accept this key.')
    throw new AppError(503, 'box_provider_unavailable', 'Could not reach the provider. Try again.')
  }
}

export function createBoxAccountRoutes(deps: BoxAccountRouteDeps = {}) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()
  const drivers = () => deps.drivers ?? BOX_DRIVERS
  const machinesOn = deps.machinesOn ?? machinesOnAccount

  async function requireAccount(teamId: string, accountId: string): Promise<BoxAccount> {
    const account = await findBoxAccount(teamId, accountId)

    if (!account) throw new AppError(404, 'box_account_not_found', 'No such account in this team.')

    return account
  }

  routes.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  routes.get('/', async (c) =>
    c.json({
      version: BOX_ACCOUNTS_VERSION,
      providers: accountProviders(drivers()),
      accounts: (await listBoxAccounts(c.get('teamId'))).map(boxAccountView),
    }),
  )

  routes.post('/', requireTeamAdmin, zv('json', bindSchema), async (c) => {
    const body = c.req.valid('json')
    const driver = supported(body.provider, drivers())

    checkLimits(body.limits, Boolean(driver.account.spentTodayUsd))
    if (!canSealBoxKeys())
      throw new AppError(503, 'box_accounts_unavailable', 'This server cannot keep keys yet.')
    await verify(body.provider, body.apiKey, drivers())
    const at = new Date()
    const account: BoxAccount = {
      _id: randomUUID(),
      teamId: c.get('teamId'),
      provider: body.provider,
      label: body.label,
      limits: body.limits,
      createdBy: c.get('userId'),
      createdAt: at,
      updatedAt: at,
    }

    await insertBoxAccount(account, body.apiKey)

    return c.json(boxAccountView(account), 201)
  })

  routes.patch(
    '/:accountId',
    requireTeamAdmin,
    zv('param', idParam),
    zv('json', changeSchema),
    async (c) => {
      const account = await requireAccount(c.get('teamId'), c.req.valid('param').accountId)
      const { apiKey: key, ...changes } = c.req.valid('json')

      if (changes.limits)
        checkLimits(
          changes.limits,
          accountProviders(drivers()).some((p) => p.id === account.provider && p.usdCap),
        )
      if (key) {
        if ((await machinesOn(account.teamId, account._id)).length)
          throw new AppError(
            409,
            'box_account_in_use',
            'Delete its computers before replacing credentials.',
          )
        await verify(account.provider, key, drivers())
        await replaceBoxAccountKey(account, key, new Date())
      }
      if (changes.label || changes.limits) await updateBoxAccount(account, changes, new Date())

      return c.json(boxAccountView((await findBoxAccount(account.teamId, account._id)) ?? account))
    },
  )

  // The machines on the account are never ended implicitly: without its key nothing could end them.
  routes.delete('/:accountId', requireTeamAdmin, zv('param', idParam), async (c) => {
    const account = await requireAccount(c.get('teamId'), c.req.valid('param').accountId)
    const machines = await machinesOn(account.teamId, account._id)

    if (machines.length > 0)
      throw new AppError(409, 'box_account_in_use', 'Delete its computers first.', {
        machines: machines.length,
      })
    await removeBoxAccount(account)

    return c.body(null, 204)
  })

  return routes
}

export const boxAccountRoutes = createBoxAccountRoutes()
