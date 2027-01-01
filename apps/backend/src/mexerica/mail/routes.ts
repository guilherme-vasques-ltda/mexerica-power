// The app's own routes for the E-mail plugin. Only a person signed in to an app reaches them.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { config } from '@/config'
import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { appLink } from '../app-link'

import { mailSealingReady } from './accounts'
import {
  LIMITS,
  MAIL_FEATURES,
  MAIL_VERSION,
  SIGN_IN_PROVIDERS,
  actionBody,
  attachQuery,
  completeSignInBody,
  connectBody,
  connectGmailBody,
  createDraftBody,
  messagesQuery,
  reopenBody,
  revisionQuery,
  sendBody,
  startSignInBody,
  updateAccountBody,
  updateDraftBody,
} from './contract'
import { mailErrors } from './errors'
import { followUpBody } from './follow-up-policy'
import { followUpStockEnabled, followUpsEnabled } from './follow-up-guard'
import { gmailOffered } from './gmail-connection'
import { safeType } from './message-view'
import { activateMail, deactivateMail, mailActive, mailEnabled } from './plugin'
import { createMailService } from './service'
import { signInReturned } from './sign-in/flow'
import { SIDES } from './sign-in/providers'

import type { MailState } from './contract'
import type { MailScope } from './plugin'
import type { MailService } from './service'
import type { PlatformAccess } from '../plugins/platform/routes'
import type { Context } from 'hono'

const SIGN_IN_RETURN = appLink('mail-sign-in-callback')

type Env = { Variables: { userId: string } }

const scopeOf = (c: Context<Env>): MailScope => ({
  teamId: c.req.param('teamId')!.toLowerCase(),
  userId: c.get('userId'),
})

export const stateView = (active: boolean): MailState => ({
  mail: {
    version: MAIL_VERSION,
    providers: ['imap', ...(gmailOffered() ? (['gmail'] as const) : [])],
    features: [...MAIL_FEATURES],
    ...(followUpsEnabled()
      ? {
          followUps: true as const,
          managedFollowUps: true as const,
          ...(followUpStockEnabled() ? { followUpStock: true as const } : {}),
          ...(config.projectNotes ? { ownReplyDecisionLinks: true as const } : {}),
        }
      : {}),
    signIn: SIGN_IN_PROVIDERS.filter((provider) => SIDES[provider].offered()),
  },
  active,
})

export function createMailRoutes<V extends { userId: string }>(
  access: PlatformAccess<V>,
  service: MailService = createMailService(),
  // Without the server's credential key no password can be sealed, so there is nothing to offer.
  enabled: () => boolean = () => mailEnabled() && mailSealingReady(),
) {
  const app = new Hono<Env>()

  // With the flag off the server answers like one that never had this, before any sign-in check.
  app.use('/v1/:teamId/*', async (_c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.use('/v1/:teamId/*', ...access.guards)
  app.use('/v1/:teamId/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    access.person(c.var as unknown as V)
    await next()
  })

  // The provider's redirect, in the person's browser: only the app that started can use what it carries.
  for (const provider of SIGN_IN_PROVIDERS)
    app.get(`/oauth/${provider}/callback`, async (c) => {
      if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
      c.header('Cache-Control', 'no-store')
      c.header('Referrer-Policy', 'no-referrer')
      const { code, state, error } = c.req.query()
      const result = await signInReturned(provider, { code, state, error }).catch(() => ({
        error: 'mail_sign_in_refused',
      }))

      return desktopCallbackResponse(c, SIGN_IN_RETURN, result)
    })

  app.get('/v1/:teamId/state', async (c) => c.json(stateView(await mailActive(scopeOf(c)))))
  app.post('/v1/:teamId/activate', async (c) => c.json(stateView(await activateMail(scopeOf(c)))))
  app.post('/v1/:teamId/deactivate', async (c) => {
    await deactivateMail(scopeOf(c))

    return c.json(stateView(false))
  })

  app.post('/v1/:teamId/follow-ups', zv('json', followUpBody), async (c) =>
    c.json(await service.followUps(scopeOf(c), c.req.valid('json'))),
  )
  app.get('/v1/:teamId/accounts', async (c) =>
    c.json({ accounts: await service.accounts(scopeOf(c)) }),
  )
  app.post('/v1/:teamId/accounts', zv('json', connectBody), async (c) =>
    c.json({ account: await service.connect(scopeOf(c), c.req.valid('json')) }),
  )
  app.get('/v1/:teamId/accounts/gmail', async (c) => c.json(await service.gmailChoices(scopeOf(c))))
  app.post('/v1/:teamId/accounts/gmail', zv('json', connectGmailBody), async (c) =>
    c.json({ account: await service.connectGmail(scopeOf(c), c.req.valid('json')) }),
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

  app.post('/v1/:teamId/sign-in', zv('json', startSignInBody), async (c) =>
    c.json(await service.startSignIn(scopeOf(c), c.req.valid('json'))),
  )
  app.post('/v1/:teamId/sign-in/complete', zv('json', completeSignInBody), async (c) =>
    c.json({ account: await service.completeSignIn(scopeOf(c), c.req.valid('json')) }),
  )
  app.delete('/v1/:teamId/accounts/:id/sign-in', async (c) =>
    c.json({ account: await service.leaveSignIn(scopeOf(c), c.req.param('id')) }),
  )

  app.get('/v1/:teamId/accounts/:id/folders', async (c) =>
    c.json({ folders: await service.folders(scopeOf(c), c.req.param('id')) }),
  )
  app.get('/v1/:teamId/accounts/:id/messages', zv('query', messagesQuery), async (c) =>
    c.json(await service.messages(scopeOf(c), c.req.param('id'), c.req.valid('query'))),
  )
  app.get('/v1/:teamId/accounts/:id/messages/:messageId', async (c) => {
    const { id, messageId } = c.req.param()
    const images = c.req.query('images') === '1'

    return c.json({ message: await service.message(scopeOf(c), id, messageId, images) })
  })
  app.get('/v1/:teamId/accounts/:id/messages/:messageId/attachments/:attachmentId', async (c) => {
    const { id, messageId, attachmentId } = c.req.param()
    const { file, bytes } = await service.attachment(scopeOf(c), id, messageId, attachmentId)

    // Whatever the sender called it, it is a file to save and never a page to open.
    return c.body(new Uint8Array(bytes), 200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name.toWellFormed())}`,
      'X-Content-Type-Options': 'nosniff',
    })
  })
  app.post('/v1/:teamId/accounts/:id/actions', zv('json', actionBody), async (c) => {
    await service.act(scopeOf(c), c.req.param('id'), c.req.valid('json'))

    return c.body(null, 204)
  })

  const drafts = '/v1/:teamId/drafts'

  app.get(drafts, async (c) => c.json({ drafts: await service.drafts(scopeOf(c)) }))
  app.post(drafts, zv('json', createDraftBody), async (c) =>
    c.json(await service.createDraft(scopeOf(c), c.req.valid('json'))),
  )
  app.put(`${drafts}/:id`, zv('json', updateDraftBody), async (c) =>
    c.json({
      draft: await service.updateDraft(scopeOf(c), c.req.param('id'), c.req.valid('json')),
    }),
  )
  app.delete(`${drafts}/:id`, async (c) => {
    await service.removeDraft(scopeOf(c), c.req.param('id'))

    return c.body(null, 204)
  })
  app.post(
    `${drafts}/:id/attachments`,
    bodyLimit({
      maxSize: LIMITS.attachmentBytes,
      onError: () => {
        throw mailErrors.tooLarge()
      },
    }),
    zv('query', attachQuery),
    async (c) => {
      const { name, revision } = c.req.valid('query')
      const type = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() ?? ''
      const file = {
        name,
        type: safeType(type),
        bytes: Buffer.from(await c.req.arrayBuffer()),
      }

      return c.json({
        draft: await service.attach(scopeOf(c), c.req.param('id'), revision, file),
      })
    },
  )
  app.delete(`${drafts}/:id/attachments/:fileId`, zv('query', revisionQuery), async (c) => {
    const { id, fileId } = c.req.param()
    const { revision } = c.req.valid('query')

    return c.json({ draft: await service.detach(scopeOf(c), id, revision, fileId) })
  })
  app.post(`${drafts}/:id/reopen`, zv('json', reopenBody), async (c) => {
    const { revision } = c.req.valid('json')

    return c.json({ draft: await service.reopenDraft(scopeOf(c), c.req.param('id'), revision) })
  })
  app.post(`${drafts}/:id/send`, zv('json', sendBody), async (c) =>
    c.json(await service.send(scopeOf(c), c.req.param('id'), c.req.valid('json'))),
  )

  return app
}
