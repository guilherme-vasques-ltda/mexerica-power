import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { enforceConfiguredConnectionPolicy } from '../connection-policy-store'
import { readCappedBody } from '../strict-json'

import { availableProvider, privateMediaEnabled } from './availability'
import { ownBots } from './connections'
import { stillMember } from './membership'
import { officialMcpConnections } from './store'
import { mediaLimit, transferMedia } from './titanos-upload'
import { accessTokenFor } from './tokens'

import type { Selection } from './titanos-upload'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const params = z.object({
  connection: z.string().regex(/^[a-f0-9]{24}$/u),
  botId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u),
  selection: z.string().uuid(),
  step: z.union([z.literal('prepare'), z.string().uuid()]),
})
const denied = () => new AppError(403, 'forbidden', 'This transfer is not available')

export async function mediaAccess(choice: Selection) {
  availableProvider('titanos')
  const proof = config.mexericaOfficialMcp.titanosProof

  if (!proof || !privateMediaEnabled()) throw denied()
  const { userId, teamId, connection, botId } = choice
  const filter = {
    _id: new ObjectId(connection),
    userId,
    teamId,
    provider: 'titanos' as const,
    status: 'active' as const,
    botIds: botId,
    scopes: 'media:library:upload',
  }
  const row = await officialMcpConnections().findOne(filter)

  if (!row || !(await stillMember(row)) || !(await ownBots(choice, [botId]))) throw denied()
  const bearer = await accessTokenFor(row._id)
  const active = await officialMcpConnections().findOne(filter)

  if (!active || !(await stillMember(active)) || !(await ownBots(choice, [botId]))) throw denied()
  await enforceConfiguredConnectionPolicy(
    { teamId, botId, connection: 'official-mcp:titanos' },
    { effects: ['create'], verified: true },
  )

  return { bearer, proof }
}

export async function privateMediaRoute(c: Context<{ Variables: TeamAuthVariables }>) {
  const parsed = params.safeParse(c.req.param())

  if (
    !parsed.success ||
    !privateMediaEnabled() ||
    c.req.header('content-type') !== 'application/octet-stream'
  )
    throw denied()
  const { step, ...selected } = parsed.data
  const choice = { ...selected, userId: c.get('userId'), teamId: c.get('teamId') }
  const audit = {
    teamId: choice.teamId,
    botId: choice.botId,
    connection: choice.connection,
    selection: choice.selection,
    operation: step === 'prepare' ? 'prepare' : 'transfer',
  }

  logEvent('info', 'titanos.media.request', audit)
  try {
    const bytes = await readCappedBody(c.req.raw, mediaLimit)

    if (!bytes) throw denied()
    const result = await transferMedia(choice, step, bytes, () => mediaAccess(choice))

    logEvent('info', 'titanos.media.result', { ...audit, status: result.status })

    return c.json(result)
  } catch {
    logEvent('warn', 'titanos.media.result', { ...audit, status: 'refused' })
    throw denied()
  }
}
