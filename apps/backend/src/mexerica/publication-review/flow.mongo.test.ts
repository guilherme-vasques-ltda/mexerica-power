import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { removeAvatar, uploadAvatar, userAvatars } from '@/lib/identity/avatar-upload'
import { hostedAvatarPath } from '@/lib/identity/avatar-url'
import { updateProfile } from '@/lib/identity/profile'
import { users } from '@/lib/identity/shared'
import { signInSocial } from '@/lib/identity/social'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { avatarsRoutes } from '@/routes/avatars'

import { EXPORT_POLICY, withPageHead } from '../../../../../packages/page-export/src/assemble.ts'
import { KEY, OWNER_TOKEN, setup, signedRequest } from '../gestao/app-test-support'
import { gestaoOperators, grantOperator } from '../gestao/operators'
import { setModerationListener } from '../moderation/readiness'
import { createPagesRoutes } from '../pages/routes'
import { prototypes } from '../prototypes/store'

import { ownAvatarReview } from './avatars'

import type { AgentConversation } from '@/lib/agent/db'
import type { NuphosUserDoc } from '@/lib/identity/shared'

const owner = new ObjectId()
const userId = owner.toHexString()
const teamId = new ObjectId().toHexString()
const botId = crypto.randomUUID()
const source = crypto.randomUUID()
const pageId = crypto.randomUUID()
const now = new Date()
const htmlOne = withPageHead(
  '<!doctype html><html lang="pt-BR"><head><title>Amostra</title></head><body><h1>Primeira versão</h1></body></html>',
  `<meta http-equiv="Content-Security-Policy" content="${EXPORT_POLICY}"><title>Amostra</title>`,
)
const htmlTwo = '<!doctype html><h1>Segunda versão</h1>'
const htmlThree = '<!doctype html><h1>Terceira versão</h1>'
const url = '/mexerica-pages/bots/' + botId + '/prototypes/rascunho?teamId=' + teamId
const authProfile = { name: 'João Pinto', username: `fixture_${userId}`, avatarURL: '' }

const fixture = {
  id: pageId,
  source,
  slug: 'fixture',
  title: 'Amostra',
  visibility: 'private',
  version: 0,
  updated: Math.floor(now.getTime() / 1000),
  html: '',
}
const decisions = new Map<string, { id: string; state: string; reason: string | null }>()
let stopAfter: string | undefined

const gateway = (upstream?: string) =>
  Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const path = new URL(request.url).pathname
      const answer = async (response: Response) => {
        if (stopAfter !== path) return response
        stopAfter = undefined
        await response.arrayBuffer()

        return Response.json({ error: 'failed' }, { status: 503 })
      }

      if (upstream) return answer(await fetch(`${upstream}${path}`, request))
      const body = (await request.json()) as {
        owner: string
        before: { title: string; visibility: string }
        version: number
        title: string
        action: string
        value: string
        input: { title: string; html: string; reviewBase?: { reference: string } }
        requestId: string
        reference: string
        refs: string[]
        reason: string
      }

      if (path === '/v1/reviewStatus')
        return Response.json({
          result: body.refs.flatMap((reference) => decisions.get(reference) ?? []),
        })
      if (path === '/v1/preview')
        return Response.json({
          result: {
            url: `https://review.mexerica.page/_review/${crypto.randomUUID()}${crypto.randomUUID()}`,
          },
        })
      if (body.owner !== userId) return Response.json({ error: 'unavailable' }, { status: 404 })
      if (path === '/v1/list')
        return Response.json({
          result: {
            stats: { limit: 10, used: Number(fixture.version > 0) },
            pages: fixture.version ? [fixture] : [],
          },
        })
      if (path === '/v1/inspect')
        return Response.json({
          result: { title: fixture.title, html: fixture.html, visibility: fixture.visibility },
        })
      if (path === '/v1/review') {
        if (decisions.get(body.requestId)?.state === 'approved')
          return answer(Response.json({ result: { id: pageId } }))
        if (
          fixture.visibility !== body.before.visibility ||
          fixture.version !== body.version ||
          fixture.title !== body.before.title
        )
          return Response.json({ error: 'conflict' }, { status: 409 })
        fixture.title = body.title
        fixture.visibility = 'link'
        decisions.set(body.requestId, { id: body.requestId, state: 'approved', reason: null })
      }
      if (path === '/v1/rejectReview') {
        if (decisions.get(body.reference)?.state === 'approved') fixture.visibility = 'private'
        const reason = decisions.get(body.reference)?.reason ?? body.reason

        decisions.set(body.reference, { id: body.reference, state: 'rejected', reason })

        return answer(Response.json({ result: { reason } }))
      }
      if (path === '/v1/change') {
        if (body.action === 'visibility') fixture.visibility = body.value
        if (body.action === 'title') fixture.title = body.value
      }
      if (path === '/v1/publish') {
        fixture.version++
        fixture.title = body.input.title
        fixture.html = body.input.html
        const ref = body.input.reviewBase?.reference

        if (ref) decisions.set(ref, { id: ref, state: 'approved', reason: null })

        return answer(Response.json({ result: { pageId, version: fixture.version } }))
      }

      return answer(Response.json({ result: { id: pageId } }))
    },
  })

const management = setup({ moderationOperator: 'u-owner', publicationReview: true })
const panel = async (action: string, payload: unknown) =>
  management.app.fetch(
    signedRequest(`/v1/publication-review/${action}`, {
      method: 'POST',
      session: OWNER_TOKEN,
      body: JSON.stringify(payload),
    }),
  )
const awaiting = async (kind: 'page' | 'avatar') => {
  const response = await panel('list', {})
  const { items } = (await response.json()) as { items: { kind: string; id: string }[] }

  expect(response.status).toBe(200)
  const found = items.find((item) => item.kind === kind)

  expect(found).toBeDefined()

  return { kind, id: found!.id }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('publication review', () => {
  useAgentDb({
    getReadableConversation: async () =>
      ({ sessionId: botId, userId, teamId, avatar: 'a' }) as AgentConversation,
  })
  const previousFlag = config.mexericaModeration.publicationReview
  const previousOperator = config.mexericaModeration.operator
  const previousPages = config.mexericaPages
  const previousEntry = config.mexericaGestao.entry
  let service: ReturnType<typeof gateway>
  const worker = process.env.TEST_PUBLICATION_WORKER_URL
  const publicPage = async (slug: string, version: number) => {
    if (!worker)
      return fixture.visibility === 'link' && fixture.version === version ? fixture.html : null
    const page = await fetch(`${worker}/test-public/${slug}/${version}`)

    return page.status === 404 ? null : page.text()
  }
  const app = new Hono<{ Variables: { userId: string; sessionId: string } }>()
    .use('*', async (c, next) => {
      c.set('userId', userId)
      c.set('sessionId', 'fixture-session')
      await next()
    })
    .route(
      '/',
      createPagesRoutes(() => config.mexericaPages),
    )
    .onError(errorHandler)

  const publish = (
    html: string,
    version: number,
    replaces?: { id: string; version: number },
    requestId = crypto.randomUUID(),
  ) =>
    app.request(url, {
      method: 'POST',
      body: JSON.stringify({ html, version, requestId, replaces }),
    })

  const change = (id: string, version: number, body: unknown) =>
    app.request(`/mexerica-pages/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ version, ...(body as object) }),
    })

  beforeAll(async () => {
    config.mexericaModeration.publicationReview = true
    config.mexericaModeration.operator = userId
    config.mexericaGestao.entry = { origin: 'https://panel.example.test', channelKeys: [KEY] }
    setModerationListener(true)
    service = gateway(worker)
    config.mexericaPages = {
      url: `http://127.0.0.1:${service.port}`,
      key: 'fixture-key-for-publication-review-tests',
    }
    await connectDb()
    await users().insertOne({
      _id: owner,
      ...authProfile,
      email: 'profile@example.test',
      language: 'pt-BR',
      mfa: { passkeys: [{}] } as NuphosUserDoc['mfa'],
      createdAt: now,
      updatedAt: now,
    })
    await grantOperator({
      userId,
      role: 'owner',
      expiresAt: new Date(Date.now() + 60 * 60_000),
      grantedBy: 'fixture',
    })
    await prototypes().insertOne({
      _id: source,
      teamId,
      userId,
      botId,
      artifactId: 'rascunho',
      title: 'Amostra',
      folder: 'artifacts/Amostra',
      last: 3,
      createdAt: now,
      updatedAt: now,
      versions: [1, 2, 3].map((version) => ({
        version,
        title: 'Amostra',
        fileId: `fixture-${version}`,
        sha256: '',
        createdAt: now,
      })),
    })
  })

  afterAll(async () => {
    config.mexericaModeration.publicationReview = previousFlag
    config.mexericaModeration.operator = previousOperator
    config.mexericaPages = previousPages
    config.mexericaGestao.entry = previousEntry
    setModerationListener(false)
    await Promise.all([
      users().deleteOne({ _id: owner }),
      users().deleteMany({ appleID: `fixture-${userId}` }),
      gestaoOperators().deleteOne({ userId }),
      prototypes().deleteOne({ _id: source }),
      userAvatars().deleteMany({ userId: owner }),
    ])
    await closeDb()
    await service?.stop(true)
  })

  test('private → pending → approved → public → pending update → refused, without changing the live version', async () => {
    const created = await publish(htmlOne, 1)

    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const listing = async () =>
      (await (await app.request(url)).json()) as { page: { slug: string } }
    const { slug } = (await listing()).page

    config.mexericaModeration.operator = undefined
    try {
      expect((await change(id, 1, { visibility: 'link' })).status).toBe(503)
      expect((await listing()).page).not.toHaveProperty('review')
      expect(await publicPage(slug, 1)).toBeNull()
    } finally {
      config.mexericaModeration.operator = userId
    }
    expect(await (await change(id, 1, { visibility: 'link' })).json()).toMatchObject({
      review: { status: 'pending' },
    })
    expect((await listing()).page).toMatchObject({
      visibility: 'private',
      shows: 1,
      review: { status: 'pending' },
    })
    expect(await publicPage(slug, 1)).toBeNull()
    const withdrawn = await awaiting('page')

    stopAfter = '/v1/change'
    expect((await change(id, 1, { visibility: 'private' })).status).toBe(503)
    expect((await listing()).page).not.toHaveProperty('review')
    expect(await (await change(id, 1, { visibility: 'link' })).json()).toMatchObject({
      review: { status: 'pending' },
    })
    const first = await awaiting('page')

    expect(first.id).not.toBe(withdrawn.id)
    expect(await (await panel('read', first)).json()).toMatchObject({
      previewUrl: expect.stringContaining('https://review.mexerica.page/_review/'),
    })
    stopAfter = '/v1/review'
    expect((await panel('approve', { ...first, confirmed: true })).status).toBe(503)
    expect(await publicPage(slug, 1)).toBe(htmlOne)
    expect((await listing()).page).toMatchObject({
      visibility: 'link',
      review: { status: 'approved' },
    })
    expect(await (await panel('read', first)).json()).toMatchObject({
      decision: { state: 'approved' },
    })
    expect(await (await panel('approve', { ...first, confirmed: true })).json()).toEqual({
      done: true,
    })

    const requestId = crypto.randomUUID()
    const base = { id, version: 1 }
    const updated = await publish(htmlTwo, 2, base, requestId)

    expect(await updated.json()).toMatchObject({ id, version: 1, review: { status: 'pending' } })
    expect(await publicPage(slug, 1)).toBe(htmlOne)
    expect(await publicPage(slug, 2)).toBeNull()
    const next = await awaiting('page')

    expect(next.id).not.toBe(first.id)
    expect(await (await panel('read', next)).json()).toMatchObject({
      previewUrl: expect.any(String),
    })
    expect(
      await (
        await panel('reject', { ...next, reason: 'offensive_content', confirmed: true })
      ).json(),
    ).toEqual({ done: true })
    expect((await listing()).page).toMatchObject({
      visibility: 'link',
      shows: 1,
      review: { status: 'rejected', reason: 'offensive_content' },
    })
    expect(await publicPage(slug, 1)).toBe(htmlOne)
    expect(await publicPage(slug, 2)).toBeNull()

    expect(await (await publish(htmlThree, 3, base)).json()).toMatchObject({
      review: { status: 'pending' },
    })
    const final = await awaiting('page')

    expect(await (await panel('approve', { ...final, confirmed: true })).json()).toEqual({
      done: true,
    })
    expect(await publicPage(slug, 2)).toBe(htmlThree)
    expect(await publicPage(slug, 1)).toBeNull()
    expect((await listing()).page).toMatchObject({ shows: 3, review: { status: 'approved' } })

    const interactive =
      '<style>h1{color:blue}</style><h1>Outra versão</h1><a href="#info">Veja</a><p id="info">Informação</p><script>document.title="Amostra"</script>'

    expect(await (await publish(interactive, 3, { id, version: 2 })).json()).toMatchObject({
      review: { status: 'pending' },
    })
    expect(await publicPage(slug, 2)).toBe(htmlThree)
    const interrupted = await awaiting('page')

    stopAfter = '/v1/publish'
    expect((await panel('approve', { ...interrupted, confirmed: true })).status).toBe(503)
    expect(await publicPage(slug, 3)).toBe(interactive)
    expect((await listing()).page).toMatchObject({ review: { status: 'approved' } })

    const refusal = { ...interrupted, reason: 'unsafe_preview', confirmed: true }

    stopAfter = '/v1/rejectReview'
    expect((await panel('reject', refusal)).status).toBe(503)
    expect(await publicPage(slug, 3)).toBeNull()
    expect((await listing()).page).toMatchObject({
      visibility: 'private',
      review: { status: 'rejected', reason: 'unsafe_preview' },
    })
    expect(await (await panel('read', interrupted)).json()).toMatchObject({
      decision: { state: 'rejected', reason: 'unsafe_preview' },
    })
    expect((await panel('approve', { ...interrupted, confirmed: true })).status).toBe(400)
    expect(await (await panel('reject', refusal)).json()).toEqual({ done: true })
    expect(await publicPage(slug, 3)).toBeNull()
  })

  test('a photo is not readable until approved, and a superseded or refused photo stays hidden', async () => {
    const inputs = [
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPYVxHwHwAGBAKGanY1AAAAAABJRU5ErkJggg==',
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNIqQj4DwAEnAIsyS6oKAAAAABJRU5ErkJggg==',
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4URHwHwAGLAKQ7ATj8gAAAABJRU5ErkJggg==',
    ].map((value) => Buffer.from(value, 'base64'))
    const photoPath = async () => {
      const row = await users().findOne({ _id: owner })
      const review = row?.avatarReview

      if (review?.status !== 'pending') throw new Error('fixture missing pending photo')

      return hostedAvatarPath(userId, review.candidate.hash).replace('/avatars', '')
    }

    config.mexericaModeration.operator = undefined
    try {
      await expect(uploadAvatar(userId, inputs[0]!)).rejects.toMatchObject({
        code: 'server_not_configured',
      })
      expect(await userAvatars().countDocuments({ userId: owner })).toBe(0)
    } finally {
      config.mexericaModeration.operator = userId
    }
    expect(await uploadAvatar(userId, inputs[0]!)).toMatchObject({
      avatarURL: '',
      review: { status: 'pending' },
    })
    const first = await awaiting('avatar')
    const oldPath = await photoPath()

    expect((await avatarsRoutes.request(oldPath)).status).toBe(404)
    await uploadAvatar(userId, inputs[1]!)
    const second = await awaiting('avatar')
    const activePath = await photoPath()

    expect(second.id).not.toBe(first.id)
    expect((await panel('approve', { ...first, confirmed: true })).status).toBe(400)
    expect((await avatarsRoutes.request(activePath)).status).toBe(404)
    expect(await (await panel('read', second)).json()).toMatchObject({ image: expect.any(String) })
    expect(await (await panel('approve', { ...second, confirmed: true })).json()).toEqual({
      done: true,
    })
    expect((await avatarsRoutes.request(activePath)).status).toBe(200)
    expect((await avatarsRoutes.request(oldPath)).status).toBe(404)

    await uploadAvatar(userId, inputs[2]!)
    const third = await awaiting('avatar')
    const refusedPath = await photoPath()

    expect(
      await (
        await panel('reject', { ...third, reason: 'offensive_content', confirmed: true })
      ).json(),
    ).toEqual({ done: true })
    expect((await avatarsRoutes.request(activePath)).status).toBe(404)
    expect((await avatarsRoutes.request(refusedPath)).status).toBe(404)
    expect(await ownAvatarReview(userId)).toMatchObject({
      review: { status: 'rejected', reason: 'offensive_content' },
    })
    await removeAvatar(userId)
  })

  test('profile writes block clear offenses only while enabled', async () => {
    await expect(
      updateProfile(userId, { ...authProfile, name: 'ＦＵＣＫ－ＹＯＵ' }),
    ).rejects.toMatchObject({ code: 'profile_name_offensive' })
    await expect(
      updateProfile(userId, { ...authProfile, username: 'hijo_de_puta' }),
    ).rejects.toMatchObject({ code: 'profile_name_offensive' })
    expect(await updateProfile(userId, authProfile)).toMatchObject({ name: authProfile.name })
    config.mexericaModeration.publicationReview = false
    try {
      expect(await updateProfile(userId, { ...authProfile, name: 'Foda-se' })).toMatchObject({
        name: 'Foda-se',
      })
      expect(await ownAvatarReview(userId)).toEqual({})
    } finally {
      config.mexericaModeration.publicationReview = true
    }
  })

  test('a new social sign-in does not publish a provider photo or an offensive name', async () => {
    const { user } = await signInSocial('apple', {
      sub: `fixture-${userId}`,
      email: `fixture-${userId}@example.test`,
      email_verified: true,
      name: 'Foda-se',
      picture: 'https://images.example.test/profile.png',
    })

    expect(user.avatarURL).toBe('')
    expect(user.name).toBe(user.username)
  })
})
