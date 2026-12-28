import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { createProject, serializeProject } from '../projects/service'
import { mongoProjectStore, projects } from '../projects/store'

import { movedWorkspace } from './destination'

const teamId = `team-${randomUUID()}`
const userId = `user-${randomUUID()}`
const actor = { teamId, userId, role: 'EDITOR' as const }
const here = `local_${userId}_mac1`
const there = `local_${userId}_mac2`

/** The Desktop's own rule for a project's folder (`PROJECT_FOLDER` in its projects contract). */
const DESKTOP_ACCEPTS = /^Mexerica\/[a-z0-9]+(?:-[a-z0-9]+)*$/u

describe.skipIf(!process.env.TEST_MONGODB_URI)('a saved project on another computer', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await projects().deleteMany({ teamId })
    await closeDb()
  })

  test('its folder is asked for as the apps know it, so the conversation works in it there', async () => {
    const project = await createProject(
      { store: mongoProjectStore, memberIds: async () => [userId], now: () => new Date() },
      actor,
      { name: 'Loja da Ana', repos: [], instructions: '', visibility: 'private', memberIds: [] },
    )
    const asked: string[] = []
    const conversation = {
      teamId,
      userId,
      mexericaProjectId: project._id,
      workspace: {
        kind: 'folder' as const,
        path: `/Users/ana/Mexerica/${project.folder}`,
        runtimeId: here,
      },
    }
    const moved = await movedWorkspace(conversation, there, userId, {
      requireTarget: async () => {},
      supports: async () => true,
      ask: async (_runtime, input) => {
        const { folder } = JSON.parse(input) as { folder: string }

        asked.push(folder)

        return JSON.stringify({
          project: true,
          path: DESKTOP_ACCEPTS.test(folder) ? `/home/ana/${folder}` : null,
        })
      },
    })

    expect(asked).toEqual([serializeProject(project, actor).folder])
    expect(moved).toEqual({
      kind: 'folder',
      path: '/home/ana/Mexerica/loja-da-ana',
      runtimeId: there,
    })
  })
})
