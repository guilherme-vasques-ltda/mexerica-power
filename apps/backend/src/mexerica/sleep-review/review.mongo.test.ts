import { describe, expect, mock, test } from 'bun:test'

import { config } from '@/config'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { mexericaAiAccessGrants } from '@/mexerica/ai-gateway-account'
import { aiGatewayUsage } from '@/mexerica/ai-gateway-store'
import { completeViaMexericaAi } from '@/mexerica/berga/autopilot-gateway'

import {
  deviceId,
  fixture,
  now,
  ownerId,
  requesterId,
  reviewAnswer,
  sha,
  teamId,
  useReviewFixtures,
} from './review-fixtures'
import { sleepReviews } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)('review while a Box sleeps', () => {
  useReviewFixtures()

  test('a pull request is reviewed while the Box sleeps and nothing wakes it', async () => {
    const { deps, run, row } = await fixture()

    expect(await run()).toBe('reviewed')
    expect(deps.wake).not.toHaveBeenCalled()
    expect(deps.complete).toHaveBeenCalledTimes(1)
    const saved = await row()

    expect(saved).toMatchObject({ state: 'done', headSha: sha })
    expect(saved?.body).toBeUndefined()
    expect(+saved!.savedUntil! - +saved!.at).toBe(600_000)
  })

  test('work that needs the machine wakes the Box and keeps why', async () => {
    const { run, deps, row } = await fixture()

    expect(await run({ complete: async () => '{"kind":"machine","reason":"run"}' })).toBe('go')
    expect(deps.wake).toHaveBeenCalledTimes(1)
    expect(deps.postComment).not.toHaveBeenCalled()
    expect(await row()).toMatchObject({ state: 'woke', reason: 'run' })
  })

  test('a failed GitHub read wakes the Box without charging for or retrying the review', async () => {
    const { run, row, deps } = await fixture()
    const read = mock(async () => {
      throw new Error('GitHub read failed')
    })

    expect(await run({ read })).toBe('go')
    expect(deps.wake).toHaveBeenCalledTimes(1)
    expect(await row()).toMatchObject({ state: 'woke', reason: 'context' })
    expect(await run({ read: deps.read })).toBe('go')
    expect(read).toHaveBeenCalledTimes(1)
    expect(deps.read).not.toHaveBeenCalled()
    expect(deps.complete).not.toHaveBeenCalled()
    expect(deps.postComment).not.toHaveBeenCalled()
    expect(await aiGatewayUsage().countDocuments({ teamId })).toBe(0)
  })

  test('a review opens no connection to the Box', async () => {
    const { run, deps, messages } = await fixture()
    const before = await getAgentDevice(ownerId, deviceId)

    expect(await run()).toBe('reviewed')
    expect(deps.wake).not.toHaveBeenCalled()
    expect(await getAgentDevice(ownerId, deviceId)).toEqual(before)
    expect(await messages()).toHaveLength(2)
  })

  test('the Bot owner pays, and without access the Box wakes', async () => {
    const fetchModel = mock(async () =>
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: reviewAnswer } }],
        usage: { prompt_tokens: 30, completion_tokens: 20, total_tokens: 50 },
      }),
    )
    const complete: typeof completeViaMexericaAi = (...[scope, system, prompt, signal, options]) =>
      completeViaMexericaAi(scope, system, prompt, signal, {
        ...options,
        fetch: Object.assign(fetchModel, { preconnect: fetch.preconnect }),
        settings: {
          ...config.mexericaAiGateway,
          enabled: true,
          url: 'https://gateway.example.test/compat',
          routes: [{ id: 'review', route: 'openrouter/review' }],
          allowedUsers: [],
          dailyRequestsPerPerson: 1,
          dailyTokensPerPerson: 10_000,
          dailyUsd: 10,
        },
      })
    const blocked = await fixture()

    expect(await blocked.run({ complete })).toBe('go')
    expect(await blocked.row()).toMatchObject({ reason: 'no_ai', state: 'woke' })
    expect(fetchModel).not.toHaveBeenCalled()
    await mexericaAiAccessGrants().insertOne({ _id: ownerId, source: 'test', grantedAt: now })
    const allowed = await fixture()

    expect(await allowed.run({ complete })).toBe('reviewed')
    expect(await allowed.run({ complete })).toBe('reviewed')
    expect(fetchModel).toHaveBeenCalledTimes(1)
    const usage = await aiGatewayUsage().find({ teamId }).toArray()

    expect(usage).toHaveLength(1)
    expect(usage[0]?.userId).toBe(ownerId)
    expect(usage[0]?.userId).not.toBe(requesterId)
    const exhausted = await fixture()

    expect(await exhausted.run({ complete })).toBe('go')
    expect(await exhausted.row()).toMatchObject({ state: 'woke', reason: 'no_ai' })
    expect(fetchModel).toHaveBeenCalledTimes(1)
  })

  test('an interrupted provider call is never repeated and a refused wake stops the turn', async () => {
    const { deps, run, row } = await fixture()

    await expect(
      run({
        revalidate: async () => {
          throw new Error('Worker lost access to MongoDB')
        },
      }),
    ).rejects.toThrow()
    const saved = await row()

    await sleepReviews().updateOne(
      { _id: saved!._id },
      { $set: { state: 'asking' }, $unset: { body: '' } },
    )
    const refused = async () => {
      throw new AppError(402, 'box_vcpu_limit', 'Box limit')
    }

    expect(await run({ wake: refused })).toBe('refused')
    expect(await row()).toMatchObject({ state: 'woke', reason: 'interrupted' })
    expect(deps.complete).toHaveBeenCalledTimes(1)
  })
})
