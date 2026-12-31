// A made-up owner, Capy and download host against the real bridge and a disposable database.
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { storageFiles, storageQuotas, storageSpaces, storageUsage } from '../bot-storage/store'
import { seedTeam, seedUser } from '../team-data/origin/fixtures'

import { agentAccounts, connectAgent } from './agents'
import { createBotBridge } from './routes'

import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { pinnedFetch } from '@/lib/net/safe-outbound'

export const CAPY_KEY = `capy_${'k'.repeat(43)}`
export const DOWNLOAD_URL = 'https://files.fixture.invalid/signed?signature=secret-signature'
export const TEXT = new TextEncoder().encode('made-up report\n'.repeat(20))

export const markOf = (sha: string) => createHash('sha256').update(sha).digest('hex')

const captain = {
  id: 'jam_fixture',
  projectId: 'project_fixture',
  name: 'Pomar',
  visibility: 'org',
  status: 'idle',
  archived: false,
}

export async function capySaveFixture(testUri: string | undefined) {
  if (!testUri || config.mongoUri !== testUri || !config.mongoDb.includes('test'))
    throw new Error('Disposable Mongo required')
  await connectDb()
  const dir = await mkdtemp(join(tmpdir(), 'capy-files-'))
  const realFetch = globalThis.fetch
  const state = {
    captain: { ...captain },
    file: { fileId: 'file_report', name: 'Report.txt', size: TEXT.byteLength, sha: 'abc' },
    version: 'v1' as string | undefined,
    removed: false,
    /** What Capy answers for the Captain itself; anything but 200 is a refusal. */
    captainStatus: 200,
    /** The report is on the page before the latest one. */
    paged: false,
    /** Runs before the conversation is answered; a test steps in between two reads. */
    onMessages: async () => {},
    url: DOWNLOAD_URL,
    /** What the download host answers; replaced by a test. */
    host: (): Response | Promise<Response> => new Response(TEXT),
    downloads: [] as { url: string; headers: unknown }[],
  }
  const messages = () => [
    {
      id: 'msg_user',
      source: 'user',
      text: 'Send the report',
      attachments: [
        {
          file: {
            fileId: 'file_report',
            name: 'Report.txt',
            mediaType: 'text/plain',
            sizeBytes: 3,
          },
        },
      ],
    },
    {
      id: 'msg_report',
      source: 'assistant',
      text: 'Here it is',
      ...(state.removed
        ? {}
        : {
            attachments: [
              {
                file: {
                  fileId: state.file.fileId,
                  name: state.file.name,
                  mediaType: 'text/plain',
                  sizeBytes: state.file.size,
                  contentSha: state.file.sha,
                  sourcePath: '/work/private/report.txt',
                },
              },
            ],
            ...(state.version
              ? {
                  references: [
                    {
                      location: 'captain-private',
                      path: 'reports/report.txt',
                      version: state.version,
                      fileId: state.file.fileId,
                    },
                  ],
                }
              : {}),
          }),
    },
    {
      id: 'msg_only',
      source: 'assistant',
      text: '',
      attachments: [
        { file: { fileId: 'file_only', name: CAPY_KEY, mediaType: 'image/png', sizeBytes: 3 } },
      ],
      references: [{ location: 'x', path: 'y', version: 'v9', fileId: 'file_other' }],
    },
  ]

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)

    if (url.origin !== 'https://api.capy.ai') throw new Error('Unexpected address')
    if (url.pathname.endsWith('/download')) {
      if (state.removed) return new Response(null, { status: 404 })

      return Response.json({ url: state.url, expiresAt: '2030-01-01T00:00:00Z' })
    }
    if (url.pathname.endsWith('/messages')) {
      await state.onMessages()
      const latest = state.paged && url.searchParams.get('before') !== 'cursor_page_two'

      return Response.json({
        items: latest ? [] : messages(),
        cursor: null,
        beforeCursor: latest ? 'cursor_page_two' : null,
      })
    }
    if (url.pathname.endsWith('/captains'))
      return Response.json({ items: [state.captain], cursor: null })

    if (state.captainStatus !== 200) return new Response(null, { status: state.captainStatus })

    return Response.json(state.captain)
  }) as typeof fetch

  const download = ((url: string, init?: { headers?: unknown }) => {
    state.downloads.push({ url, headers: init?.headers })

    return Promise.resolve(state.host())
  }) as typeof pinnedFetch
  const settings: MexericaBotStorageSettings = {
    ...config.mexericaBotStorage,
    enabled: true,
    shared: true,
    dir,
    maxFileBytes: 1024 * 1024,
    trashDays: 30,
    s3: false,
    managed: null,
    device: false,
    freeBytes: null,
  }
  const users_: ObjectId[] = []
  const teams_: ObjectId[] = []

  const bridge = (options: Partial<Parameters<typeof createBotBridge>[0]> = {}) =>
    new Hono().route(
      '/b',
      createBotBridge({
        global: true,
        allowed: [],
        takeSlot: () => Promise.resolve('allowed' as const),
        storage: () => settings,
        capyDownload: { fetch: download, limits: { totalMs: 1500, idleMs: 300 } },
        ...options,
      }),
    )
  const app = bridge()

  /** A person in their own team, connected to Capy. */
  const person = async (teamId?: string) => {
    const user = await seedUser(`${randomUUID()}@example.invalid`)
    const userId = user.toHexString()

    users_.push(user)
    if (!teamId) {
      const team = await seedTeam(user)

      teams_.push(team)
      teamId = team.toHexString()
    } else
      await teams().updateOne(
        { _id: new ObjectId(teamId) },
        { $push: { members: { userId: user, joinedAt: new Date(), role: 'EDITOR' } } },
      )
    const scope = { teamId, userId }

    await connectAgent(scope, 'capy', CAPY_KEY)
    const token = await createUserSession(userId)
    const request = async (body: unknown, routes = app) => {
      const response = await routes.request(`/b/owner/${scope.teamId}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const text = await response.text()

      return { status: response.status, text, body: JSON.parse(text || 'null') as never }
    }
    const { body } = await request({ kind: 'capy-captains' })
    const revision = (body as { revision: string }).revision
    const target = { revision, captain: captain.id, projectId: captain.projectId }
    const save = (change: Record<string, unknown> = {}, routes = app) =>
      request(
        {
          kind: 'capy-save-file',
          ...target,
          message: 'msg_report',
          file: state.file.fileId,
          folder: '',
          expected: {
            name: state.file.name,
            size: state.file.size,
            ...(state.version ? { version: state.version } : {}),
            mark: markOf(state.file.sha),
          },
          ...change,
        },
        routes,
      ) as Promise<{
        status: number
        text: string
        body: {
          file: { id: string; name: string; folder: string }
          existing: boolean
          error: { code: string; message: string }
        }
      }>

    return {
      ...scope,
      token,
      target,
      request,
      save,
      files: () =>
        storageFiles().find({ teamId: scope.teamId, 'createdBy.userId': userId }).toArray(),
      usage: async () => {
        const usage = await storageUsage().findOne({ _id: userId })

        return { bytes: usage?.bytes ?? 0, reserved: usage?.reserved ?? 0 }
      },
    }
  }

  const reset = () => {
    Object.assign(state, {
      captain: { ...captain },
      file: { fileId: 'file_report', name: 'Report.txt', size: TEXT.byteLength, sha: 'abc' },
      version: 'v1',
      removed: false,
      captainStatus: 200,
      paged: false,
      onMessages: async () => {},
      url: DOWNLOAD_URL,
      host: () => new Response(TEXT),
      downloads: [],
    })
  }

  return {
    state,
    download,
    settings,
    bridge,
    person,
    reset,
    sha: createHash('sha256').update(TEXT).digest('hex'),
    async clean() {
      globalThis.fetch = realFetch
      const teamIds = teams_.map((id) => id.toHexString())
      const userIds = users_.map((id) => id.toHexString())

      await storageFiles().deleteMany({ teamId: { $in: teamIds } })
      await storageSpaces().deleteMany({ teamId: { $in: teamIds } })
      await storageUsage().deleteMany({ _id: { $in: userIds } })
      await storageQuotas().deleteMany({ _id: { $in: userIds } })
      await agentAccounts().deleteMany({ teamId: { $in: teamIds } })
      await userSessions().deleteMany({ userId: { $in: userIds } })
      await teams().deleteMany({ _id: { $in: teams_ } })
      await users().deleteMany({ _id: { $in: users_ } })
      await rm(dir, { recursive: true, force: true })
      await closeDb()
    },
  }
}

export type CapySaveFixture = Awaited<ReturnType<typeof capySaveFixture>>
