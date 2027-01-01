import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { personalCredentials } from '@/models'

import { collection as policies } from '../connection-policy-read'

import { livePackageDeps } from './context'
import { freshPackage, packageContents } from './model'
import { checkRequiredMethod, methodExplanation } from './required-method'
import { botPackages } from './store'
import { packageArchive } from './test-support'
import { botPackageToolModule } from './tools'

import type { MethodPin, MethodProblem } from './required-method'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PersonalCredential } from '@/models'

const id = () => new ObjectId().toHexString()
const sessionId = id()
const userId = id()
const teamId = id()
const bot = { sessionId, teamId, userId }
const owner = { botId: sessionId, teamId, ownerId: userId }
const target = { botId: sessionId, teamId, userId }
const now = new Date()
const first = new ObjectId()
const second = new ObjectId()
const firstLogin = 'work@example.test'
const secondLogin = 'private@example.test'
const doc = (
  key: ObjectId,
  login: string,
  extra?: Partial<PersonalCredential>,
): PersonalCredential => ({
  _id: key,
  userId,
  teamId,
  provider: 'outlook',
  providerUserId: key.toHexString(),
  composioAccountId: key.toHexString(),
  login,
  encryptedRefreshToken: null,
  accessTokenExpiresAt: null,
  createdAt: now,
  updatedAt: now,
  ...extra,
})
const { manifest, files } = packageArchive()
const installed = freshPackage(packageContents(manifest, files)!)

installed.requirements = []
installed.skills = installed.skills.map((skill) =>
  skill.key === 'read-inbox' ? { ...skill, needs: ['outlook'] } : skill,
)
const required = {
  packageId: installed.packageId,
  skill: 'read-inbox',
}
const method = (account: string) => ({ ...required, accounts: [{ provider: 'outlook', account }] })
const check = (account: string, expected?: MethodPin) =>
  checkRequiredMethod(target, method(account), expected)
const unavailable: MethodProblem = { kind: 'connection_missing', missing: ['outlook'] }

async function readSkill(actor = userId) {
  const ctx = { ...bot, userId: actor } as PreviewToolContext
  const tool = await botPackageToolModule(ctx)

  return JSON.stringify(await tool.handlers(ctx).read_bot_package?.({ name: required.skill }))
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('required Microsoft accounts', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
  })
  beforeEach(async () => {
    await Promise.all([
      agentConversations().insertOne({
        ...bot,
        avatar: '05-rembrandt',
        title: 'Inbox',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
        credentialAccess: {
          ...noConversationCredentials(userId),
          personalCredentialIds: ['outlook'],
        },
      }),
      teams().insertOne({
        _id: new ObjectId(teamId),
        name: 'Team',
        avatarUrl: '',
        ownerID: new ObjectId(userId),
        contactEmails: [],
        members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
      personalCredentials().insertMany([doc(first, firstLogin), doc(second, secondLogin)]),
      livePackageDeps.store.install(owner, installed, now),
    ])
  })
  afterEach(async () => {
    await Promise.all([
      agentConversations().deleteOne(bot),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
      personalCredentials().deleteMany({
        providerUserId: { $in: [first.toHexString(), second.toHexString()] },
      }),
      personalCredentials().deleteMany({ userId }),
      policies().deleteMany({ teamId }),
      botPackages().deleteOne({ _id: sessionId }),
    ])
  })
  afterAll(() => closeDb())

  test('pins the exact account by address or id, and never substitutes after a removal', async () => {
    const original = await check(firstLogin.toUpperCase())

    expect(original.problem).toBeUndefined()
    expect(original.pin?.accounts).toEqual([first.toHexString()])
    expect((await check(second.toHexString())).pin?.accounts).toEqual([second.toHexString()])
    expect((await check(first.toHexString().slice(-8))).pin?.accounts).toEqual([
      first.toHexString(),
    ])
    const skill = await readSkill()

    expect(skill).toContain('Read the inbox')
    expect(skill).not.toContain(firstLogin)
    expect(skill).not.toContain(first.toHexString())
    expect(await readSkill(id())).toContain('connection_missing')
    await personalCredentials().deleteOne({ _id: first })
    await personalCredentials().updateOne({ _id: second }, { $set: { login: firstLogin } })
    const next = await check(firstLogin, original.pin)

    expect(next.problem).toEqual(unavailable)
    expect(next.pin).toEqual(original.pin)
    const reason = methodExplanation(method(firstLogin), next.problem!)

    expect(reason).not.toContain(firstLogin)
    expect(reason).not.toContain(first.toHexString())
  })

  test('requires a unique address or suffix, including the fallback settings label', async () => {
    const suffix = first.toHexString().slice(-8)
    const collision = new ObjectId(`0123456789abcdef${suffix}`)

    await personalCredentials().updateOne({ _id: first }, { $set: { login: 'Microsoft account' } })
    expect((await check('Microsoft account')).problem).toEqual(unavailable)
    expect((await check(`Microsoft account · ${suffix}`)).pin?.accounts).toEqual([
      first.toHexString(),
    ])
    await personalCredentials().insertOne(doc(collision, 'Microsoft account'))
    expect((await check(suffix)).problem).toEqual(unavailable)
    expect((await check(`Microsoft account · ${suffix}`)).problem).toEqual(unavailable)
    expect((await check(first.toHexString())).pin?.accounts).toEqual([first.toHexString()])
    await personalCredentials().updateMany(
      { _id: { $in: [first, second] } },
      { $set: { login: firstLogin } },
    )
    expect((await check(firstLogin)).problem).toEqual(unavailable)
  })

  test('scope, selection, policy and reconnection all restrict the available accounts', async () => {
    const source = (await livePackageDeps.source(sessionId))!

    await personalCredentials().insertMany([
      doc(new ObjectId(), 'other-team@example.test', { teamId: id() }),
      doc(new ObjectId(), 'old@example.test', { teamId: undefined }),
    ])
    expect((await check('other-team@example.test')).problem).toEqual(unavailable)
    expect((await check('old@example.test')).problem).toEqual(unavailable)
    expect(
      (await checkRequiredMethod({ ...target, userId: id() }, method(firstLogin))).problem,
    ).toEqual({
      kind: 'package_missing',
    })
    await policies().insertOne({
      teamId,
      botId: sessionId,
      connection: `personal:${first.toHexString()}`,
      mode: 'none',
      effects: [],
      revision: 1,
      updatedBy: userId,
      updatedAt: now,
    })
    expect((await check(firstLogin)).problem).toEqual(unavailable)
    expect((await check(secondLogin)).problem).toBeUndefined()
    await personalCredentials().updateOne({ _id: second }, { $set: { reconnectRequiredAt: now } })
    expect((await check(secondLogin)).problem).toEqual(unavailable)
    expect((await livePackageDeps.ready(source))?.has('outlook')).toBe(false)
    expect(await readSkill()).toContain('connection_missing')
    await policies().deleteMany({ teamId })
    await agentConversations().updateOne(bot, {
      $set: { 'credentialAccess.personalCredentialIds': [] },
    })
    expect((await check(firstLogin)).problem).toEqual(unavailable)
    await agentConversations().updateOne(bot, {
      $set: { 'credentialAccess.personalCredentialIds': ['outlook'] },
    })
    await teams().updateOne({ _id: new ObjectId(teamId) }, { $set: { members: [] } })
    expect((await check(firstLogin)).problem).toEqual(unavailable)
  })
})
