import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { listDirectorLog, readDirector, setupDirector } from './director-store'
import { directorTools } from './director-tools'
import { directorLessonsInput } from './director-tools-input'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

const team = new ObjectId().toHexString()
const scope = { teamId: team, userId: new ObjectId().toHexString() }
const runs = new Map<string, (input: unknown, data: unknown) => Promise<unknown>>()

directorTools((name, _description, _schema, run) => {
  runs.set(name, run as (input: unknown, data: unknown) => Promise<unknown>)

  return { definitions: [], handlers: () => ({}) } as PreviewToolModule
})
const call = (name: string, data: unknown) =>
  runs.get(name)!({ scope, actor: { locale: 'pt-BR' } }, data) as Promise<Record<string, unknown>>

describe.skipIf(!process.env.TEST_MONGODB_URI)('Director tools on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupDirector()
  })
  afterAll(closeDb)
  afterEach(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(team)))
  })

  test('a settings change shows before and after and is logged as the chat’s', async () => {
    const read = await call('berga_director_settings', {})

    expect(read.settings).toMatchObject({ mode: 'learning', intervalMinutes: 60 })
    const result = (await call('berga_director_settings', {
      changes: { intervalMinutes: 30, role: 'Olhe só as minhas tarefas e me conte.' },
    })) as { changed: { field: string; before: unknown; after: unknown }[] }

    expect(result.changed).toEqual([
      { field: 'intervalMinutes', before: 60, after: 30 },
      {
        field: 'role',
        before: expect.any(String) as unknown,
        after: 'Olhe só as minhas tarefas e me conte.',
      },
    ])
    expect((await readDirector(scope))?.settings.intervalMinutes).toBe(30)
    const [entry] = await listDirectorLog(scope)

    expect(entry).toMatchObject({ kind: 'settings', via: 'chat' })
    expect(entry?.note).toContain('intervalMinutes: 60 → 30')
  })

  test('the chat never sets the max level', async () => {
    await call('berga_director_settings', {})
    await expect(
      call('berga_director_settings', {
        changes: { models: [{ engine: 'codex', effort: 'max' }] },
      }),
    ).rejects.toThrow()
  })

  test('lessons are taught and edited with their before, each logged; removing stays in the window', async () => {
    const taught = (await call('berga_director_lessons', {
      action: 'teach',
      lesson: {
        scope: 'general',
        words: 'sobe isso',
        meaning: 'publicar a versão no site',
        evidence: 'Dono corrigiu no deploy #12',
        confidence: 'medium',
        confounded: true,
      },
    })) as {
      lesson: { id: string; evidence?: string; confidence?: string; confounded?: boolean }
    }
    const { id } = taught.lesson

    expect(taught.lesson).toMatchObject({
      evidence: 'Dono corrigiu no deploy #12',
      confidence: 'medium',
      confounded: true,
    })
    const edited = (await call('berga_director_lessons', {
      action: 'edit',
      id,
      lesson: {
        meaning: 'publicar a versão nova no site',
        evidence: null,
        confidence: null,
        confounded: null,
      },
    })) as {
      before: { meaning: string; evidence?: string; confidence?: string; confounded?: boolean }
      lesson: { meaning: string; evidence?: string; confidence?: string; confounded?: boolean }
    }

    expect(edited.before.meaning).toBe('publicar a versão no site')
    expect(edited.before.evidence).toBe('Dono corrigiu no deploy #12')
    expect(edited.lesson.meaning).toBe('publicar a versão nova no site')
    expect(edited.lesson.evidence).toBeUndefined()
    expect(edited.lesson.confidence).toBeUndefined()
    expect(edited.lesson.confounded).toBeUndefined()
    expect(directorLessonsInput.safeParse({ action: 'remove', id }).success).toBe(false)
    const listed = (await call('berga_director_lessons', { action: 'list' })) as {
      lessons: { id: string }[]
    }

    expect(listed.lessons.map((lesson) => lesson.id)).toEqual([id])
    const log = await listDirectorLog(scope)

    expect(log.map((e) => [e.kind, e.via])).toEqual([
      ['lesson', 'chat'],
      ['lesson', 'chat'],
    ])
  })
})
