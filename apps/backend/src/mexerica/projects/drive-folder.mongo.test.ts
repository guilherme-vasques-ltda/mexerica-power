// The Drive folder made for a project (MEP-2830), met with the whole app and what is stored.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { storageFiles, storageSpaces } from '../bot-storage/store'
import { documents } from '../drive/storage'
import { PROJECTS_TEAM_DATA } from '../team-data/projects-data'

import { projectBlock } from './prompt'
import { serializeProject } from './service'
import { projects } from './store'

const { app } = await import('@/index-app')
const id = () => new ObjectId().toHexString()
const team = id()
const [ana, bia, caio] = [id(), id(), id()] as const
const sessions = new Map<string, string>()
const original = config.mexericaBotStorage
const base = `/teams/${team}/mexerica-projects`

type Project = ReturnType<typeof serializeProject>

const call = (user: string, path: string, method = 'GET', body?: unknown) =>
  app.request(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${sessions.get(user) ?? ''}`,
      'X-Atlas-Locale': 'pt-BR',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const read = async (response: Response | Promise<Response>) =>
  (await (await response).json()) as Project

const create = (user: string, name: string, visibility: Project['visibility']) =>
  read(
    call(user, '', 'POST', { name, visibility, memberIds: visibility === 'members' ? [bia] : [] }),
  )
const makeFolder = (user: string, projectId: string) =>
  call(user, `/${projectId}/drive-folder`, 'POST')
const share = (project: Project, visibility: Project['visibility']) =>
  read(call(ana, `/${project.id}`, 'PATCH', { expectedRevision: project.revision, visibility }))
const foldersOf = async (kind: 'personal' | 'team', ref: string) =>
  (await storageSpaces().findOne({ teamId: team, kind, ref }))?.folders ?? []
const status = async (response: Response | Promise<Response>) => {
  const answer = await response
  const body = (await answer.json()) as { error?: { code?: string } }

  return [answer.status, body.error?.code]
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the Drive folder made for a project', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    config.mexericaBotStorage = { ...original, enabled: true, shared: true }
    const now = new Date()

    for (const user of [ana, bia, caio]) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      sessions.set(user, await createUserSession(user))
    }
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Equipe de teste',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: new ObjectId(ana), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(bia), role: 'EDITOR', joinedAt: now },
        { userId: new ObjectId(caio), role: 'VIEWER', joinedAt: now },
      ],
    })
  }, 60_000)

  const clean = async () => {
    await projects().deleteMany({ teamId: team })
    await storageSpaces().deleteMany({ teamId: team })
    await storageFiles().deleteMany({ teamId: team })
    await documents().deleteMany({ teamId: team })
  }

  beforeEach(clean)
  afterAll(async () => {
    await clean()
    config.mexericaBotStorage = original
    for (const user of [ana, bia, caio]) {
      await userSessions().deleteMany({ userId: user })
      await users().deleteOne({ _id: new ObjectId(user) })
    }
    await teams().deleteOne({ _id: new ObjectId(team) })
    await closeDb()
  })

  test('a project only its maker sees gets one in that person’s own Drive', async () => {
    const project = await create(ana, 'Feira', 'private')
    const answer = await makeFolder(ana, project.id)
    const made = await read(answer)

    expect(answer.status).toBe(201)
    expect(made.personalDriveFolder).toBe('Projetos/Feira')
    // An app from before opens `driveFolder` in the team's Drive, so it must find nothing there.
    expect(made).not.toHaveProperty('driveFolder')
    expect(await foldersOf('personal', ana)).toContain('Projetos/Feira')
    expect(await foldersOf('team', team)).not.toContain('Projetos/Feira')
    // Saved again by that app, which knows nothing of the folder, the project keeps it.
    const saved = await read(
      call(ana, `/${project.id}`, 'PATCH', { expectedRevision: made.revision, name: 'Feira 2' }),
    )

    expect(saved.personalDriveFolder).toBe('Projetos/Feira')
  })

  test('its path reaches nobody else once the project is shared, and never an agent', async () => {
    const project = await create(ana, 'Segredo da Ana', 'private')
    const made = await read(makeFolder(ana, project.id))

    for (const visibility of ['team', 'members'] as const) {
      const now = await read(call(ana, `/${project.id}`))

      await call(ana, `/${project.id}`, 'PATCH', {
        expectedRevision: now.revision,
        name: 'Campanha',
        visibility,
        memberIds: [bia],
      })
      expect((await read(call(ana, `/${project.id}`))).personalDriveFolder).toBe(
        made.personalDriveFolder!,
      )
      for (const path of ['', `/${project.id}`])
        expect(await (await call(bia, path)).text()).toMatch(/^(?=.*Campanha)(?!.*Segredo)/su)
    }
    const doc = (await projects().findOne({ _id: project.id }))!

    expect(
      serializeProject(doc, { teamId: team, userId: ana, role: 'ADMINISTRATOR' }),
    ).not.toHaveProperty('personalDriveFolder')
    expect(
      await projectBlock({ teamId: team, userId: ana, mexericaProjectId: project.id } as never),
    ).not.toContain('Segredo')
  })

  test('a project of the whole team gets one in the team’s Drive, from who may edit it', async () => {
    const project = await create(bia, 'Campanha', 'team')

    expect(await status(makeFolder(caio, project.id))).toEqual([403, 'forbidden'])
    expect(await foldersOf('team', team)).toEqual([])
    expect((await read(makeFolder(bia, project.id))).driveFolder).toBe('Projetos/Campanha')
    expect((await read(call(caio, `/${project.id}`))).driveFolder).toBe('Projetos/Campanha')
    expect(await foldersOf('team', team)).toContain('Projetos/Campanha')
    const hidden = await create(ana, 'Só da Ana', 'private')

    expect(await status(makeFolder(bia, hidden.id))).toEqual([404, 'project_not_found'])
  })

  test('changing who sees it moves nothing, and another folder is made only when asked', async () => {
    const project = await create(ana, 'Feira', 'team')
    const made = await read(makeFolder(ana, project.id))
    const closed = await share(made, 'private')

    expect(closed.driveFolder).toBe('Projetos/Feira')
    expect(await foldersOf('personal', ana)).toEqual([])
    const own = await read(makeFolder(ana, project.id))

    expect(own.personalDriveFolder).toBe('Projetos/Feira')
    expect(own).not.toHaveProperty('driveFolder')
    expect(await foldersOf('team', team)).toContain('Projetos/Feira')
    // A team folder picked by hand takes its place.
    const picked = await read(
      call(ana, `/${project.id}`, 'PATCH', {
        expectedRevision: own.revision,
        driveFolder: 'Marca',
      }),
    )

    expect(picked.driveFolder).toBe('Marca')
    expect(picked).not.toHaveProperty('personalDriveFolder')
  })

  test('a project for chosen people gets none', async () => {
    const project = await create(ana, 'Conselho', 'members')

    expect(await status(makeFolder(ana, project.id))).toEqual([409, 'project_folder_members'])
    expect(await storageSpaces().countDocuments({ teamId: team })).toBe(0)
  })

  test('a name in use by a folder, a file or a document is never taken over', async () => {
    const first = await create(bia, 'Marca', 'team')

    expect((await read(makeFolder(bia, first.id))).driveFolder).toBe('Projetos/Marca')
    const space = (await storageSpaces().findOne({ teamId: team, kind: 'team' }))!

    await storageFiles().insertOne({
      _id: crypto.randomUUID(),
      teamId: team,
      spaceId: space._id,
      folder: 'Projetos/Marca (2)/fotos',
      name: 'a.txt',
      state: 'ready',
    } as never)
    await documents().insertOne({
      _id: crypto.randomUUID(),
      teamId: team,
      scope: 'team',
      ownerId: bia,
      archived: false,
      head: { folder: 'Projetos/Marca (3)', title: 'Plano' },
    } as never)
    const second = await create(ana, 'Marca', 'team')

    expect((await read(makeFolder(ana, second.id))).driveFolder).toBe('Projetos/Marca (4)')
  })

  test('a name that is no folder name still gives a single folder', async () => {
    for (const [name, folder] of [
      ['Site/App: 2027?', 'Projetos/Site-App-2027'],
      ['Final...', 'Projetos/Final'],
      ['..', 'Projetos/projeto'],
    ] as const)
      expect(
        (await read(makeFolder(ana, (await create(ana, name, 'private')).id))).personalDriveFolder,
      ).toBe(folder)
  })

  test('asked many times at once it is one folder, and one that is gone is made again', async () => {
    const project = await create(ana, 'Feira', 'private')
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => read(makeFolder(ana, project.id))),
    )

    expect(new Set(answers.map((one) => one.personalDriveFolder))).toEqual(
      new Set(['Projetos/Feira']),
    )
    expect(new Set(answers.map((one) => one.revision))).toEqual(new Set([2]))
    expect(await foldersOf('personal', ana)).toEqual(['Projetos/Feira'])
    await storageSpaces().updateMany({ teamId: team }, { $set: { folders: [] } })
    expect((await read(makeFolder(ana, project.id))).personalDriveFolder).toBe('Projetos/Feira')
    expect(await foldersOf('personal', ana)).toEqual(['Projetos/Feira'])
  })

  test('deleting the project keeps the folder, and an erased account leaves no path', async () => {
    const gone = await create(ana, 'Vai embora', 'private')

    await makeFolder(ana, gone.id)
    expect((await call(ana, `/${gone.id}`, 'DELETE')).status).toBe(204)
    expect(await foldersOf('personal', ana)).toContain('Projetos/Vai embora')
    const kept = await create(bia, 'Da Bia', 'private')
    const made = await read(makeFolder(bia, kept.id))

    await call(bia, `/${kept.id}`, 'PATCH', {
      expectedRevision: made.revision,
      visibility: 'team',
    })
    await PROJECTS_TEAM_DATA.eraseAccount!(bia)
    expect(await projects().findOne({ _id: kept.id })).not.toHaveProperty('personalDriveFolder')
  })

  test('with Drive off there is no such route', async () => {
    const project = await create(ana, 'Feira', 'private')

    config.mexericaBotStorage = { ...original, enabled: true, shared: false }
    try {
      expect(await status(makeFolder(ana, project.id))).toEqual([404, 'not_found'])
    } finally {
      config.mexericaBotStorage = { ...original, enabled: true, shared: true }
    }
  })
})
