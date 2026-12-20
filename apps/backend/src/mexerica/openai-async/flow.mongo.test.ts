import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import {
  webhookDeliveries,
  setupWebhookReplayIndexes,
} from '@/mexerica/webhook-inbound/replay-store'

import { MAX_COST_MICROS_PER_ITEM } from './contract'
import { fixture, path, result, team, team2, userId } from './flow.fixture'
import { change, claim, erase, jobs, setupOpenAIAsyncIndexes } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'private OpenAI jobs with local provider mocks',
  () => {
    const original = process.env.LINODE_BYOK_ENCRYPTION_KEY
    const originalPrevious = process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS

    beforeAll(async () => {
      if (
        config.mongoUri !== process.env.TEST_MONGODB_URI ||
        !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
      )
        throw new Error('Use an isolated nuphos_test database')
      process.env.LINODE_BYOK_ENCRYPTION_KEY = '01'.repeat(32)
      delete process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS
      await connectDb()
      await Promise.all([setupOpenAIAsyncIndexes(), setupWebhookReplayIndexes()])
    })
    beforeEach(async () => {
      await jobs().deleteMany({ userId })
      await webhookDeliveries().deleteMany({ triggerId: 'openai-async-v1' })
    })
    afterAll(async () => {
      await jobs().deleteMany({ userId })
      await webhookDeliveries().deleteMany({ triggerId: 'openai-async-v1' })
      if (original === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
      else process.env.LINODE_BYOK_ENCRYPTION_KEY = original
      if (originalPrevious !== undefined)
        process.env.LINODE_BYOK_ENCRYPTION_KEY_PREVIOUS = originalPrevious
      await closeDb()
    })

    test('validates caps, budget and session before provider work; disabled capability is additive', async () => {
      const f = fixture()

      expect(await (await f.request('/capabilities')).json()).toHaveProperty(
        'openAIAsync.version',
        1,
      )
      expect((await f.submit(randomUUID(), 'response', MAX_COST_MICROS_PER_ITEM - 1)).status).toBe(
        422,
      )
      expect(
        (await f.request(`${path}/notices`, { headers: { 'X-fixture-task': 'yes' } })).status,
      ).toBe(403)
      expect(await f.tick()).toBeNull()
      f.switchOff()
      expect(await (await f.request('/capabilities')).json()).toEqual({})
      expect((await f.submit(randomUUID())).status).toBe(404)
      expect(f.calls).toEqual([])
    })

    test('claims once, reconciles a signed webhook once, resumes after a new worker and hides across scopes', async () => {
      const f = fixture()
      const id = randomUUID()
      const task = `${path}/jobs/${id}`

      f.upstream((url, init) => {
        if (url.endsWith('/responses')) {
          if (typeof init?.body !== 'string') throw new Error('Expected a JSON request')
          expect(JSON.parse(init.body)).toMatchObject({
            background: true,
            store: false,
            tools: [],
          })

          return Response.json({ id: 'resp_local', status: 'queued' })
        }
        if (init?.method === 'DELETE') return Response.json({ deleted: true })

        return Response.json({ id: 'resp_local', ...result('local answer') })
      })
      const replies = await Promise.all([f.submit(id), f.submit(id)])

      expect(replies.map((reply) => reply.status)).toEqual([202, 202])
      expect((await Promise.all([f.tick(), f.tick(0)])).filter(Boolean)).toHaveLength(1)
      expect((await f.hook('altered', true)).status).toBe(401)
      expect((await f.hook('stale', false, true)).status).toBe(401)
      expect((await f.hook('valid')).status).toBe(204)
      expect((await f.hook('valid')).status).toBe(204)
      expect(f.wakeCount()).toBe(1)
      await f.tick()
      await f.tick()
      expect(f.calls).toEqual([
        'POST /v1/responses',
        'GET /v1/responses/resp_local',
        'DELETE /v1/responses/resp_local',
      ])
      expect(f.notices).toEqual([id])
      expect(await (await f.request(task)).json()).toMatchObject({
        status: 'completed',
        items: [{ index: 0, text: 'local answer' }],
      })
      const row = await jobs().findOne({ id })

      expect(row?.key).toBeUndefined()
      expect(JSON.stringify(row).includes('local answer')).toBe(false)
      expect((await f.request(task, { headers: { 'X-fixture-other': 'yes' } })).status).toBe(404)
      expect((await f.request(`/teams/${team2}/jobs/${id}`)).status).toBe(404)
      expect(await (await f.request(`${path}/notices`)).json()).toMatchObject({ notices: [{ id }] })
      await f.request(`${path}/notices/${id}/seen`, { method: 'POST' })
      expect(await (await f.request(`${path}/notices`)).json()).toEqual({ notices: [] })
      f.rejoin()
      expect((await f.request(task)).status).toBe(404)
      expect((await f.submit(id)).status).toBe(404)
    })

    test('cancels a batch, keeps its partial output and confirms deletion of every known file', async () => {
      const f = fixture()
      const id = randomUUID()
      const task = `${path}/jobs/${id}`
      let cancelled = false

      f.upstream((url, init) => {
        if (url === '/v1/files') return Response.json({ id: 'file-input' })
        if (url === '/v1/batches') return Response.json({ id: 'batch_local', status: 'validating' })
        if (url.endsWith('/cancel')) {
          cancelled = true

          return Response.json({})
        }
        if (url.endsWith('/content'))
          return new Response(
            JSON.stringify({
              custom_id: 'item-1',
              response: { status_code: 200, body: result('partial') },
            }),
          )
        if (init?.method === 'DELETE') return Response.json({ deleted: true })

        return Response.json({
          id: 'batch_local',
          status: cancelled ? 'cancelled' : 'in_progress',
          output_file_id: cancelled ? 'file-output' : null,
          error_file_id: cancelled ? 'file-errors' : null,
        })
      })
      expect((await f.submit(id, 'batch')).status).toBe(202)
      await f.tick()
      expect((await f.request(`${task}/cancel`, { method: 'POST' })).status).toBe(202)
      await f.tick()
      await f.tick()
      expect(await (await f.request(task)).json()).toMatchObject({
        status: 'partial',
        items: [
          { index: 0, status: 'unavailable' },
          { index: 1, status: 'completed', text: 'partial' },
        ],
      })
      expect((await f.request(task, { method: 'DELETE' })).status).toBe(202)
      expect((await f.request(task)).status).toBe(404)
      await f.tick()
      expect(f.calls.filter((call) => call.startsWith('DELETE'))).toEqual([
        'DELETE /v1/files/file-input',
        'DELETE /v1/files/file-output',
        'DELETE /v1/files/file-errors',
      ])
      expect((await f.submit(id, 'batch')).status).toBe(404)
      await erase({ teamId: team })
      expect(await jobs().findOne({ id })).toBeNull()
    })

    test('never reissues an ambiguous POST or pays for a pre-cancelled job', async () => {
      const f = fixture()
      const id = randomUUID()
      const cancelled = randomUUID()

      f.upstream(() => {
        throw new Error('Simulated connection loss')
      })
      await f.submit(id)
      await f.tick()
      expect(await (await f.request(`${path}/jobs/${id}`)).json()).toMatchObject({
        status: 'uncertain',
      })
      await f.submit(id)
      await f.submit(cancelled)
      await f.request(`${path}/jobs/${cancelled}/cancel`, { method: 'POST' })
      await f.tick()
      await f.tick()
      await f.tick()
      expect(await (await f.request(`${path}/jobs/${cancelled}`)).json()).toMatchObject({
        status: 'cancelled',
      })
      expect(f.calls).toEqual(['POST /v1/responses'])
    })

    test('recovers a stale sending lease without paying again', async () => {
      const f = fixture()
      const id = randomUUID()

      await f.submit(id)
      const interrupted = await claim(new Date(Date.now() + 1_000))

      expect(interrupted?.id).toBe(id)
      await change(interrupted!, { $set: { phase: 'sending' }, $unset: { input: '' } })
      expect(await f.tick(90_000)).toBeNull()
      await f.tick(45_000)
      expect(await (await f.request(`${path}/jobs/${id}`)).json()).toMatchObject({
        status: 'uncertain',
      })
      expect(f.calls).toEqual([])
    })

    test('account erasure waits for remote cleanup and prevents late reads', async () => {
      const f = fixture()
      const id = randomUUID()
      const task = `${path}/jobs/${id}`

      f.upstream((_, init) =>
        init?.method === 'DELETE'
          ? Response.json({ deleted: true })
          : Response.json({ id: 'resp_local', ...result('private') }),
      )
      await f.submit(id)
      await f.tick()
      await expect(erase({ userId })).rejects.toThrow('cleanup is still pending')
      expect((await f.request(task)).status).toBe(404)
      await f.tick()
      await erase({ userId })
      expect(await jobs().findOne({ id })).toBeNull()
      expect(f.calls).toEqual([
        'POST /v1/responses',
        'GET /v1/responses/resp_local',
        'DELETE /v1/responses/resp_local',
      ])
      expect(f.notices).toEqual([])
    })

    test('an expired provider response is uncertain, not a failed execution', async () => {
      const f = fixture()
      const id = randomUUID()

      f.upstream((_, init) =>
        init?.method === 'POST'
          ? Response.json({ id: 'resp_local', status: 'queued' })
          : new Response(null, { status: 404 }),
      )
      await f.submit(id)
      await f.tick()
      await f.tick()
      await f.tick()
      expect(await (await f.request(`${path}/jobs/${id}`)).json()).toMatchObject({
        status: 'uncertain',
      })
      expect(f.calls.filter((call) => call === 'POST /v1/responses')).toHaveLength(1)
      expect((await jobs().findOne({ id }))?.key).toBeUndefined()
    })

    test.each([
      ['GET', 401],
      ['POST', 403],
      ['DELETE', 403],
    ] as const)(
      'account erasure completes when %s cleanup returns %i',
      async (operation, status) => {
        const f = fixture()
        const id = randomUUID()

        f.upstream((url, init) => {
          if (url === '/v1/responses') return Response.json({ id: 'resp_local', status: 'queued' })
          if (init?.method === operation) return new Response(null, { status })

          return Response.json({
            id: 'resp_local',
            status: operation === 'POST' ? 'in_progress' : 'completed',
          })
        })
        await f.submit(id)
        await f.tick()
        await expect(erase({ userId })).rejects.toThrow('cleanup is still pending')
        await f.tick()
        await erase({ userId })
        expect(await jobs().findOne({ id })).toBeNull()
        expect(f.notices).toEqual([])
        expect(f.calls.at(-1)?.startsWith(operation)).toBe(true)
      },
    )
  },
)
