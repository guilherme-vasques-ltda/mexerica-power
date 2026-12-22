// The app's own routes for the E-mail plugin. Only a person signed in to an app reaches them.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { requirePerson } from '../plugins/routes'

import { mailSealingReady } from './accounts'
import { MAIL_VERSION, connectBody, updateAccountBody } from './contract'
import { activateMail, deactivateMail, mailActive, mailEnabled } from './plugin'
import { createMailService } from './service'

import type { MailState } from './contract'
import type { MailScope } from './plugin'
import type { MailService } from './service'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

type Env = { Variables: AuthVariables }

const scopeOf = (c: Context<Env>): MailScope => ({
  teamId: c.req.param('teamId')!.toLowerCase(),
  userId: c.get('userId'),
})
const stateView = (active: boolean): MailState => ({
  mail: { version: MAIL_VERSION, providers: mailSealingReady() ? ['imap'] : [] },
  active,
})

export function createMailRoutes(
  service: MailService = createMailService(),
  enabled: () => boolean = mailEnabled,
) {
  const app = new Hono<Env>()

  // With the flag off the server answers like one that never had this, before any sign-in check.
  app.use('/v1/:teamId/*', async (_c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.use('/v1/:teamId/*', requireAuth, requireTeamMember() as MiddlewareHandler)
  app.use('/v1/:teamId/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    requirePerson(c.var)
    await next()
  })

  app.get('/v1/:teamId/state', async (c) => c.json(stateView(await mailActive(scopeOf(c)))))
  app.post('/v1/:teamId/activate', async (c) => c.json(stateView(await activateMail(scopeOf(c)))))
  app.post('/v1/:teamId/deactivate', async (c) => {
    await deactivateMail(scopeOf(c))

    return c.json(stateView(false))
  })

  app.get('/v1/:teamId/accounts', async (c) =>
    c.json({ accounts: await service.accounts(scopeOf(c)) }),
  )
  app.post('/v1/:teamId/accounts', zv('json', connectBody), async (c) =>
    c.json({ account: await service.connect(scopeOf(c), c.req.valid('json')) }),
  )
  app.patch('/v1/:teamId/accounts/:id', zv('json', updateAccountBody), async (c) =>
    c.json({
      account: await service.update(scopeOf(c), c.req.param('id'), c.req.valid('json')),
    }),
  )
  app.delete('/v1/:teamId/accounts/:id', async (c) => {
    await service.remove(scopeOf(c), c.req.param('id'))

    return c.body(null, 204)
  })

  return app
}
