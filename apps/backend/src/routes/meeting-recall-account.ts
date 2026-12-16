// Workspace BYOK Recall.ai account routes (MEP-831): admin + human key-owner only for mutations/tests.
import { Hono } from 'hono'
import { z } from 'zod'

import { RECALL_REGIONS, RECALL_STT_PROVIDERS } from '@/config/meetings'
import { AppError } from '@/lib/errors'
import {
  clearTeamRecallByokRejected,
  decryptTeamRecallCredentials,
  deleteTeamRecallByok,
  findTeamRecallByok,
  markTeamRecallByokRejected,
  publicRecallByokView,
  upsertTeamRecallByok,
} from '@/lib/meetings/byok-store'
import { testRecallCredentials } from '@/lib/meetings/recall'
import { zv } from '@/lib/validate'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamAuthVariables } from '@/middleware/auth'

export const meetingRecallAccountRoutes = new Hono<{ Variables: TeamAuthVariables }>()

const saveSchema = z
  .object({
    apiKey: z.string().trim().min(4).max(400),
    region: z.enum(RECALL_REGIONS),
    sttProvider: z.enum(RECALL_STT_PROVIDERS).optional(),
    transcriptProvider: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict()

const testSchema = z
  .object({
    apiKey: z.string().trim().min(4).max(400).optional(),
    region: z.enum(RECALL_REGIONS).optional(),
  })
  .strict()
  .optional()

meetingRecallAccountRoutes.get('/', async (c) => {
  const record = await findTeamRecallByok(c.get('teamId'))
  const isAdmin = c.get('teamRole') === 'ADMINISTRATOR'

  return c.json(publicRecallByokView(record, isAdmin))
})

meetingRecallAccountRoutes.put(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  requireKeyOwner,
  zv('json', saveSchema),
  async (c) => {
    const body = c.req.valid('json')

    await testRecallCredentials({ apiKey: body.apiKey, region: body.region })
    const saved = await upsertTeamRecallByok({
      teamId: c.get('teamId'),
      userId: c.get('userId'),
      apiKey: body.apiKey,
      region: body.region,
      ...(body.sttProvider ? { sttProvider: body.sttProvider } : {}),
      ...(body.transcriptProvider !== undefined
        ? { transcriptProvider: body.transcriptProvider }
        : {}),
    })

    return c.json(publicRecallByokView(saved, true))
  },
)

meetingRecallAccountRoutes.post(
  '/test',
  requireTeamRole('ADMINISTRATOR'),
  requireKeyOwner,
  async (c) => {
    const raw = await c.req.text()
    let parsedInput: z.infer<typeof testSchema>

    if (raw.trim()) {
      let json: unknown

      try {
        json = JSON.parse(raw)
      } catch {
        throw new AppError(400, 'invalid_json', 'Request body must be valid JSON')
      }
      const checked = testSchema.safeParse(json)

      if (!checked.success) {
        throw new AppError(
          400,
          'invalid_recall_input',
          checked.error.issues[0]?.message ?? 'Invalid input',
        )
      }
      parsedInput = checked.data
    }

    const existing = await findTeamRecallByok(c.get('teamId'))

    if (parsedInput?.apiKey) {
      if (!parsedInput.region) {
        throw new AppError(
          400,
          'invalid_recall_region',
          'Region is required when testing a new key',
        )
      }
      await testRecallCredentials({ apiKey: parsedInput.apiKey, region: parsedInput.region })

      return c.json({ ok: true })
    }

    if (!existing) {
      throw new AppError(
        404,
        'recall_account_not_bound',
        'No Recall.ai BYOK account configured for this workspace',
      )
    }

    try {
      await testRecallCredentials(decryptTeamRecallCredentials(existing))
      if (existing.keyRejectedAt) await clearTeamRecallByokRejected(existing._id)

      return c.json({ ok: true })
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === 'recall_key_invalid' || error.code === 'recall_account_out_of_credit')
      ) {
        await markTeamRecallByokRejected(existing._id, error.message).catch(() => undefined)
      }
      throw error
    }
  },
)

meetingRecallAccountRoutes.delete(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  requireKeyOwner,
  async (c) => {
    await deleteTeamRecallByok(c.get('teamId'))

    return c.body(null, 204)
  },
)
