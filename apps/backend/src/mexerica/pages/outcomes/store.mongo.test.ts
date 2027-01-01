import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { briefPreferences } from '../../berga/brief-store'
import { prototypes } from '../../prototypes/store'
import { windows } from './policy'
import { pageOutcomeReminders } from './reminders'
import { checkOutcome, listOutcomes, outcomes, saveOutcome, startOutcome } from './store'

import type { PublishedPage } from '../gateway'

const owner = crypto.randomUUID()
const teamId = crypto.randomUUID()
const at = 2_000_000_000
const subject = (title: string, updated = at): PublishedPage => ({
  id: crypto.randomUUID(),
  slug: title,
  source: crypto.randomUUID(),
  title,
  bytes: 1,
  visibility: 'link',
  version: 9,
  updated,
})
const target = subject('target')
const controls = ['one', 'two', 'three'].map((title) => subject(title, windows(at, 28).start))
let pages = [target, ...controls]
const operations = new Set<string>()

describe.skipIf(!process.env.TEST_MONGODB_URI)('private page checks in Mongo', () => {
  const gateway = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      operations.add(new URL(request.url).pathname)
      const input = (await request.json()) as { owner: string }

      return Response.json({
        result: { stats: { used: 4, limit: 10 }, pages: input.owner === owner ? pages : [] },
      })
    },
  })
  const settings = { url: `http://127.0.0.1:${gateway.port}`, key: 'fixture' }

  beforeAll(async () => {
    await connectDb()
    await briefPreferences().insertOne({
      userId: owner,
      teamId,
      quietStart: 0,
      quietEnd: 0,
      updatedAt: new Date(),
    })
    await prototypes().insertMany(
      pages.map((row) => ({
        _id: row.source,
        userId: owner,
        teamId,
        botId: 'bot',
        artifactId: row.slug,
        title: row.title,
        folder: row.slug,
        last: 1,
        versions: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    )
  })
  afterAll(async () => {
    await briefPreferences().deleteMany({ userId: owner, teamId })
    await outcomes().deleteMany({ teamId })
    await prototypes().deleteMany({ teamId })
    await closeDb()
    await gateway.stop(true)
  })

  test('pins the revision, checks each due date, rechecks before saving, and never writes to the gateway', async () => {
    const input = {
      pageId: target.id,
      version: target.version,
      updated: at,
      goal: 'More readers',
      measure: 'Authorized report',
      direction: 'higher' as const,
      controls: controls.map(({ id }) => id),
    }

    await expect(startOutcome(settings, owner, { ...input, version: 8 }, at)).rejects.toThrow(
      'changed',
    )
    const row = await startOutcome(settings, owner, input, at)

    expect(await startOutcome(settings, owner, input, at)).toEqual(row)
    expect(await listOutcomes('another person')).toEqual([])
    const data = {
      day: 14 as const,
      fullWindows: true,
      target: { before: 10, after: 15 },
      controls: controls.map(({ id }) => ({ id, before: 10, after: 11 })),
      decision: 'Keep observing.',
    }
    const end = windows(at, 14).end
    const scope = { userId: owner, teamId }
    const reminders = (time: number) => pageOutcomeReminders(scope, new Date(time * 1000), settings)

    expect(await reminders(end - 1)).toEqual([])
    expect(
      await pageOutcomeReminders(
        { ...scope, teamId: 'another-team' },
        new Date(end * 1000),
        settings,
      ),
    ).toEqual([])
    const first = await reminders(end)

    expect(first).toEqual([
      {
        kind: 'page_check',
        checkDay: 14,
        key: `page-check:${row.id}:14`,
        title: 'Page checks',
        at: new Date(end * 1000).toISOString(),
      },
    ])
    expect(await reminders(end + 1)).toEqual(first)
    await briefPreferences().updateOne(scope, { $set: { focus: true } })
    expect(await reminders(end)).toEqual([])
    await briefPreferences().updateOne(scope, { $set: { focus: false } })
    await expect(checkOutcome(settings, owner, row.id, data, end - 1)).rejects.toThrow('changed')
    await expect(checkOutcome(settings, 'another person', row.id, data, end)).rejects.toThrow(
      'not found',
    )
    const reviewed = await checkOutcome(settings, owner, row.id, data, end)

    expect(reviewed.state).toBe('improved')
    expect(await checkOutcome(settings, owner, row.id, data, end)).toEqual(reviewed)
    expect((await listOutcomes(owner))[0]?.reviews).toBeUndefined()
    expect((await listOutcomes(owner))[0]).not.toHaveProperty('previews')
    const save14 = (previewId: string, target = data.target) =>
      saveOutcome(settings, owner, row.id, { ...data, target, previewId }, end)

    await expect(save14(crypto.randomUUID())).rejects.toMatchObject({
      code: 'pages_outcome_preview_changed',
    })
    await expect(save14(reviewed.previewId, { before: 10, after: 16 })).rejects.toMatchObject({
      code: 'pages_outcome_preview_changed',
    })
    pages = pages.map((page) => (page.id === controls[0]!.id ? { ...page, version: 10 } : page))
    await expect(save14(reviewed.previewId)).rejects.toMatchObject({
      code: 'pages_outcome_preview_changed',
    })
    expect((await listOutcomes(owner))[0]?.reviews).toBeUndefined()
    const revised = await checkOutcome(settings, owner, row.id, data, end)
    const saved = await save14(revised.previewId)

    expect(revised.excluded).toEqual([controls[0]!.id])
    expect(saved.reviews?.[14]?.result.excluded).toEqual([controls[0]!.id])
    expect(saved.reviews?.[14]).not.toHaveProperty('previewId')
    expect(await reminders(end)).toEqual([])
    await expect(save14(revised.previewId)).rejects.toThrow('changed')
    const secondEnd = windows(at, 28).end
    const data28 = { ...data, day: 28 as const }
    const secondPreview = await checkOutcome(settings, owner, row.id, data28, secondEnd)

    expect(await reminders(secondEnd)).toMatchObject([{ checkDay: 28 }])
    pages = pages.map((page) => (page.id === target.id ? { ...page, version: 10 } : page))
    expect(await reminders(secondEnd)).toEqual([])
    await expect(
      saveOutcome(
        settings,
        owner,
        row.id,
        { ...data28, previewId: secondPreview.previewId },
        secondEnd,
      ),
    ).rejects.toMatchObject({ code: 'pages_outcome_preview_changed' })
    const finalPreview = await checkOutcome(settings, owner, row.id, data28, secondEnd)
    const later = await saveOutcome(
      settings,
      owner,
      row.id,
      { ...data28, previewId: finalPreview.previewId },
      secondEnd,
    )

    expect(later.reviews?.[28]?.result.state).toBe('page_changed')
    expect(later.reviews?.[14]?.decision).toBe('Keep observing.')
    expect(operations).toEqual(new Set(['/v1/list']))
  })
})
