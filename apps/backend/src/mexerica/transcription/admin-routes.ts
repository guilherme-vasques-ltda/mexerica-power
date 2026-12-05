// The operator's admins set a person's monthly managed minutes: the only way, besides the
// commercial server writing the record itself, that a limit other than the free one exists.
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { transcriptionQuotas } from './store'
import { monthUsage } from './usage'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AdminVars } from '@/routes/admin/auth'
import type { Hono } from 'hono'

const quotaBody = z.object({ limitMinutes: z.number().int().min(0).max(10_000_000) }).strict()
const userIdOf = (value: string) => {
  if (!/^[\w-]{1,128}$/.test(value)) throw new AppError(400, 'bad_request', 'Invalid user id')

  return value
}

/** Under `/admin`, behind the admin team check; nothing answers while transcription is off. */
export function registerTranscriptionAdminRoutes(
  admin: Hono<{ Variables: AdminVars }>,
  settings: () => MexericaTranscriptionSettings = () => config.mexericaTranscription,
) {
  const path = '/mexerica-transcription/quotas/:userId'

  admin.use('/mexerica-transcription/*', async (_c, next) => {
    if (!settings().enabled) throw new AppError(404, 'not_found', 'Transcription is not available')
    await next()
  })
  admin.get(path, async (c) => {
    const userId = userIdOf(c.req.param('userId'))
    const quota = await transcriptionQuotas().findOne({ _id: userId })

    return c.json({
      quota: quota ? { limitMinutes: quota.limitMinutes, source: quota.source } : null,
      usage: await monthUsage(userId, settings(), new Date()),
    })
  })
  admin.put(path, zv('json', quotaBody), async (c) => {
    const userId = userIdOf(c.req.param('userId'))
    const { limitMinutes } = c.req.valid('json')

    await transcriptionQuotas().updateOne(
      { _id: userId },
      { $set: { limitMinutes, source: 'admin', updatedAt: new Date() } },
      { upsert: true },
    )

    return c.json({ quota: { limitMinutes, source: 'admin' } })
  })
  admin.delete(path, async (c) => {
    await transcriptionQuotas().deleteOne({ _id: userIdOf(c.req.param('userId')) })

    return c.body(null, 204)
  })
}
