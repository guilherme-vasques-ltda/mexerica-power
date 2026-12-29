import { Hono } from 'hono'
import { z } from 'zod'

import { consumeEmailOtp, requestEmailOtp } from '@/lib/email-otp'
import { clientIp, signInSource } from '@/lib/request-origin'
import { zv } from '@/lib/validate'

import { activePersonalOwner } from '../automation-permissions/personal-context'
import { fillTemplate, pushTemplate } from '../push-copy'
import { agentCallerOf } from '../trigger-guard'

import { routineEmailAvailable } from './availability'
import {
  ownRoutine,
  privateRoutineDestination,
  routineMissing,
  setRoutineEmail,
  currentRoutineAddress,
} from './preference'
import { routineNotices } from './store'

import type { PermissionScope } from '../automation-permissions/store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const routineParam = z.object({ triggerId: z.string().regex(/^[a-f0-9]{24}$/u) })
const destinationKey = z.string().regex(/^[a-f0-9]{64}$/u)
const routineChange = z.union([
  z.object({ destinationKey: z.null() }).strict(),
  z.object({ destinationKey, code: z.string().regex(/^\d{6}$/u) }).strict(),
])
const codeRequest = z.object({ destinationKey }).strict()
const otpScope = (
  owner: PermissionScope,
  session: string,
  key: string,
  trigger: { completionEmailEpoch?: string; targetSessionId?: string; updatedAt: Date },
) =>
  `routine-notice:${owner.userId}:${owner.teamId}:${owner.triggerId}:${session}:${key}:${trigger.targetSessionId}:${trigger.updatedAt.getTime()}:${trigger.completionEmailEpoch ?? 'first'}`

export function createRoutineNoticeRoutes() {
  const app = new Hono<{
    Variables: TeamAuthVariables & { noticeOwner: Omit<PermissionScope, 'triggerId'> }
  }>()

  app.use('*', async (c, next) => {
    const owner = { teamId: c.get('teamId'), userId: c.get('userId') }

    if (
      !c.get('sessionId') ||
      c.get('cliToken') ||
      c.get('reservedObserver') !== undefined ||
      agentCallerOf(c as never).agentCaller ||
      !(await activePersonalOwner(owner))
    )
      throw routineMissing()
    c.set('noticeOwner', owner)
    c.header('Cache-Control', 'private, no-store')
    await next()
  })

  app.get('/:triggerId', zv('param', routineParam), async (c) => {
    const owner = { ...c.get('noticeOwner'), triggerId: c.req.valid('param').triggerId }
    const trigger = await ownRoutine(owner)
    const consent = trigger.completionEmail
    const [address, sessionId, latest] = await Promise.all([
      currentRoutineAddress(owner.userId),
      privateRoutineDestination(owner, trigger),
      consent
        ? routineNotices().findOne(
            { ...owner, revision: consent.revision },
            { sort: { createdAt: -1 }, projection: { state: 1 } },
          )
        : null,
    ])
    const eligible = Boolean(sessionId) && routineEmailAvailable()
    const active =
      consent !== undefined &&
      eligible &&
      sessionId === consent.sessionId &&
      address?.key === consent.destinationKey

    return c.json({
      configured: Boolean(consent),
      active,
      destination: eligible && address ? { label: address.email, key: address.key } : null,
      latest: latest?.state ?? null,
    })
  })

  app.post('/:triggerId/code', zv('param', routineParam), zv('json', codeRequest), async (c) => {
    const owner = { ...c.get('noticeOwner'), triggerId: c.req.valid('param').triggerId }
    const trigger = await ownRoutine(owner)
    const [address, sessionId] = await Promise.all([
      currentRoutineAddress(owner.userId),
      privateRoutineDestination(owner, trigger),
    ])

    if (
      !sessionId ||
      !address ||
      address.key !== c.req.valid('json').destinationKey ||
      !routineEmailAvailable()
    )
      throw routineMissing()
    await requestEmailOtp(address.email, clientIp(c), signInSource(c), {
      id: otpScope(owner, c.get('sessionId')!, address.key, trigger),
      expiresAt: new Date(Date.now() + 600_000),
      message: (code) => ({
        subject: pushTemplate(address.language, 'routineCodeTitle'),
        text: fillTemplate(pushTemplate(address.language, 'routineCodeBody'), { code }),
      }),
    })

    return c.json({ ok: true })
  })

  app.put('/:triggerId', zv('param', routineParam), zv('json', routineChange), async (c) => {
    const owner = { ...c.get('noticeOwner'), triggerId: c.req.valid('param').triggerId }
    const trigger = await ownRoutine(owner)

    const input = c.req.valid('json')

    if ('code' in input) {
      const address = await currentRoutineAddress(owner.userId)

      if (!address || address.key !== input.destinationKey || !routineEmailAvailable())
        throw routineMissing()
      await consumeEmailOtp(
        address.email,
        input.code,
        otpScope(owner, c.get('sessionId')!, address.key, trigger),
      )
    }
    await setRoutineEmail(owner, trigger, input.destinationKey)

    return c.json({ ok: true })
  })

  return app
}
