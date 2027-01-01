/* eslint-disable @typescript-eslint/no-unsafe-assignment -- the suites read route answers loosely */
// The routes over a real database and the fake Linear, shared by the project issues tests.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, expect } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { personalCredentials, teamByosBindings } from '@/models'
import { emptyTeamByosBindings } from '@/models/team'

import { sealKey } from '../../linear/seal'
import { linearKeys, tokenContext } from '../../linear/store'
import { createProjectRoutes } from '../../projects/routes'
import { projects } from '../../projects/store'

import { fakeWorkspace } from '../project-issues.fixture'
import { projectIssueLinks } from '../store'

import type { ProjectDoc } from '../../projects/schema'
import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '../../projects/route-env'

export const team = new ObjectId().toHexString()
export const [ana, bia, caio, dora] = [0, 1, 2, 3].map(() => new ObjectId().toHexString()) as [
  string,
  string,
  string,
  string,
]
export const at = new Date('2026-12-19T18:00:00Z')

type Answer = { status: number; body: ReturnType<typeof JSON.parse> }
type Who = { userId: string; role?: NuphosTeamRole; cli?: boolean }

async function addProject(over: Partial<ProjectDoc> = {}) {
  const doc: ProjectDoc = {
    _id: randomUUID(),
    teamId: team,
    name: 'Shop',
    folder: `shop-${randomUUID().slice(0, 8)}`,
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    ...over,
  }

  await projects().insertOne(doc)

  return doc
}

/** Registers the database hooks of a suite; linear() is the fake of the running test. */
export function issueHarness() {
  const settings = { ...config.byos.linear }
  const redis = config.redis.enabled
  const savedSwitch = process.env.MEXERICA_LINEAR
  const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
  let linear: ReturnType<typeof fakeWorkspace>
  const current = () => linear

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    config.redis.enabled = false
    Object.assign(config.byos.linear, { encryptionKey: 'b'.repeat(64), encryptionKeyId: 'default' })
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'b'.repeat(64)
    await connectDb()
  })

  afterAll(async () => {
    config.redis.enabled = redis
    Object.assign(config.byos.linear, settings)
    if (savedSwitch === undefined) delete process.env.MEXERICA_LINEAR
    else process.env.MEXERICA_LINEAR = savedSwitch
    if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
    await closeDb()
  })

  beforeEach(async () => {
    delete process.env.MEXERICA_LINEAR
    linear = fakeWorkspace()
    await Promise.all([
      projects().deleteMany({ teamId: team }),
      projectIssueLinks().deleteMany({ teamId: team }),
      linearKeys().deleteMany({ teamId: team }),
      personalCredentials().deleteMany({ userId: { $in: [ana, bia, caio, dora] } }),
      teamByosBindings().deleteMany({ _id: new ObjectId(team) }),
      teams().deleteMany({ _id: new ObjectId(team) }),
    ])
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      members: [ana, bia, caio, dora].map((userId) => ({
        userId: new ObjectId(userId),
        role: 'EDITOR',
        joinedAt: at,
      })),
      createdAt: at,
      updatedAt: at,
    } as never)
  })

  async function addKey(userId: string, teamIds: string[], organization = current().org) {
    const _id = new ObjectId()
    const token = `lin_api_synthetic_${_id.toHexString()}`

    current().addPerson(token, teamIds, organization)
    await linearKeys().insertOne({
      _id,
      teamId: team,
      userId,
      membership: 0,
      linearUser: `viewer-${_id.toHexString()}`,
      linearName: 'Person',
      organizationId: organization,
      organizationName: 'Sample org',
      organizationUrlKey: 'sample',
      name: 'Linear',
      token: sealKey(token, tokenContext({ _id })),
      tokenTail: 'tail',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    })

    return { id: `key:${_id.toHexString()}`, _id, token }
  }

  async function addTeamWorkspace(teamIds: string[]) {
    current().addPerson('synthetic_workspace', teamIds)
    await teamByosBindings().insertOne({
      ...emptyTeamByosBindings(),
      _id: new ObjectId(team),
      updatedAt: at,
      linearWorkspaces: [
        {
          id: new ObjectId(),
          label: 'Team Linear',
          workspaceId: current().org,
          workspaceName: 'Sample org',
          organizationUrlKey: 'sample',
          accountId: randomUUID(),
          accountName: null,
          scope: 'read,write',
          encryptedAccessToken: encryptLinearSecret('synthetic_workspace'),
          createdAt: at,
        },
      ],
    })
  }

  function as({ userId, role = 'EDITOR', cli }: Who) {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', team)
      c.set('userId', userId)
      c.set('teamRole', role)
      c.set('sessionId', 'app-session')
      if (cli) c.set('cliToken', { id: 't1', kind: 'personal', name: 'cli' })
      await next()
    })
    app.route(
      '/',
      createProjectRoutes({
        memberIds: () => Promise.resolve([ana, bia, caio, dora]),
        now: () => at,
        notes: () => false,
        area: () => false,
        linear: { fetch: current().fetch },
      }),
    )

    return async (method: string, path: string, body?: unknown): Promise<Answer> => {
      const res = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      })
      const text = await res.text()

      return { status: res.status, body: text ? JSON.parse(text) : null }
    }
  }

  /** Ana links a new project with a key that sees both teams. */
  async function linked(scope: Record<string, string>, over: Partial<ProjectDoc> = {}) {
    const project = await addProject(over)
    const key = await addKey(ana, [current().red, current().blue])
    const base = `/${project._id}/issues`
    const put = await as({ userId: ana })('PUT', `${base}/link`, { accountId: key.id, scope })

    expect(put.status).toBe(200)

    return { project, base, key, put: put.body }
  }

  return { linear: current, addKey, addTeamWorkspace, addProject, as, linked }
}
