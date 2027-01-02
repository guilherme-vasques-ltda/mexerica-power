import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { suspectTurns } from '@/mexerica/outside-check/suspect-turn'
import { keyCheckCounters } from '@/mexerica/voice/key-store'

import { projects } from '../store'

import { removeProjectTalk, talkMessages, talkRuns } from './store'
import { ask, fakeComputer, instance, MARK, makeProject, makeTeam, oid } from './talk-test-support'

import type { Session } from './talk-test-support'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = oid()
const ana = oid()
const bia = oid()
const { deps, sessions, state } = fakeComputer()
let projectId = ''

const scope = () => ({ teamId, userId: bia, projectId })
const change = (more: Record<string, unknown>) =>
  projects().updateOne({ _id: projectId }, { $set: more })
const repos = [
  { fullName: 'acme/Shop', branch: 'main' },
  { fullName: 'acme/closed', branch: 'main', useWithBots: false },
]
const options = [
  { kind: 'allow_always', optionId: 'always' },
  { kind: 'allow_once', optionId: 'yes' },
  { kind: 'reject_once', optionId: 'no' },
]
const chosen = async (session: Session, title: string, rawInput: unknown) =>
  (
    (await session.permit!({
      sessionId: 's',
      toolCall: { toolCallId: 'c', title, rawInput },
      options,
    })) as { outcome: { optionId: string } }
  ).outcome.optionId
const read = 'mcp__mexerica_files__read_file'

describe.skipIf(!enabled)('the project files in a shared conversation (MEP-2716)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await makeTeam(teamId, [ana, bia])
  })

  beforeEach(async () => {
    await keyCheckCounters().deleteMany({ _id: /^project-talk:/u })
    projectId = await makeProject(teamId, ana, { repos })
    sessions.length = 0
    state.during = undefined
    state.answer = 'the answer'
    state.adapter = `${MARK}+mexerica-project-files.1`
    state.instances.set(bia, [instance(bia, 'bia-laptop')])
  })

  afterAll(async () => {
    for (const project of await projects().find({ teamId }).toArray())
      await removeProjectTalk(teamId, project._id)
    await projects().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await talkMessages().deleteMany({ teamId })
    await talkRuns().deleteMany({ teamId })
    await suspectTurns().deleteMany({ _id: /^project-talk:/u })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test('only a computer with the lock is told which project it may read', async () => {
    await ask(deps, scope())
    expect(sessions[0]!.runtime.env).toEqual({
      MEXERICA_TOOLLESS_TURN: '1',
      MEXERICA_PROJECT_FILES: `${teamId}/${projectId}`,
    })
    expect(sessions[0]!.system).toContain('read, list and search')
    expect(sessions[0]!.mcpServers).toEqual([])

    state.adapter = MARK
    await ask(deps, scope())
    expect(sessions[1]!.runtime.env).toEqual({ MEXERICA_TOOLLESS_TURN: '1' })
    expect(sessions[1]!.system).toContain('Here you have no tools')
    expect(
      await sessions[1]!.permit!({ sessionId: 's', options, toolCall: { title: read } }),
    ).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } })
  })

  test('a Pi with the lock is told the project, and one without is not', async () => {
    const piMark = 'pi-acp@0.0.34+mexerica-toolless-turn.1'

    state.instances.set(bia, [instance(bia, 'bia-pi', {}, 'pi')])
    await agentConversations().insertOne({
      sessionId: randomUUID(),
      userId: bia,
      teamId,
      runtimeId: 'bia-pi',
      agentRuntime: 'pi',
      initialSessionConfig: { model: 'key/one' },
      lastActiveAt: new Date(),
    } as never)
    state.adapter = `${piMark}+mexerica-project-files.1`
    await ask(deps, scope())
    state.adapter = piMark
    await ask(deps, scope())
    expect(sessions.map((one) => one.runtime.env.MEXERICA_PROJECT_FILES)).toEqual([
      `${teamId}/${projectId}`,
      undefined,
    ])
  })

  test('a computer without the lock is refused a file it asks for', async () => {
    const answers: string[] = []

    state.adapter = MARK
    state.during = async (session) => {
      answers.push(await chosen(session, read, { repo: 'shop', path: 'a' }))
    }
    await ask(deps, scope())
    expect(answers).toEqual(['no'])
    expect(sessions[0]!.runtime.env).toEqual({ MEXERICA_TOOLLESS_TURN: '1' })
  })

  test('a computer whose copy could not be removed is asked with no files', async () => {
    await ask(deps, scope(), { noFiles: true })
    expect(sessions[0]!.runtime.env).toEqual({ MEXERICA_TOOLLESS_TURN: '1' })
  })

  test('only a computer with the confirmation may prepare changes, and only for its request', async () => {
    const answers: string[] = []
    const write = 'mcp__mexerica_files__write_file'

    state.during = async (session) => {
      answers.push(
        await chosen(session, write, { repo: 'shop', path: 'a' }),
        await chosen(session, 'mcp__mexerica_files__edit_file', { repo: 'closed' }),
        await chosen(session, 'Bash', { repo: 'shop' }),
      )
    }
    await ask(deps, scope())
    expect(sessions[0]!.runtime.env).not.toHaveProperty('MEXERICA_PROJECT_STAGE')
    expect(answers.splice(0)).toEqual(['no', 'no', 'no'])

    state.adapter = `${MARK}+mexerica-project-files.1+mexerica-project-files.2`
    await ask(deps, scope())
    const [asked] = await talkMessages().find({ projectId }).sort({ seq: -1 }).toArray()
    const request = asked!.replyTo ?? asked!._id.slice(projectId.length + 1)

    expect(sessions[1]!.runtime.env).toMatchObject({ MEXERICA_PROJECT_STAGE: request })
    expect(sessions[1]!.system).toContain('prepare changes')
    expect(answers).toEqual(['yes', 'no', 'no'])
  })

  test('a project with no repository for its Agents offers no files', async () => {
    await change({ repos: [repos[1]] })
    await ask(deps, scope())
    expect(sessions[0]!.runtime.env).toEqual({ MEXERICA_TOOLLESS_TURN: '1' })
  })

  test('each call is allowed once, for the three tools and a repository of the project', async () => {
    const answers: string[] = []

    state.during = async (session) => {
      answers.push(
        await chosen(session, read, { repo: 'shop', path: 'a' }),
        await chosen(session, read, { repo: 'closed' }),
        await chosen(session, read, { repo: 'other' }),
        await chosen(session, read, {}),
        await chosen(session, 'mcp__mexerica_files__write_file', { repo: 'shop' }),
        await chosen(session, 'Bash', { repo: 'shop' }),
      )
    }
    await ask(deps, scope())
    expect(answers).toEqual(['yes', 'no', 'no', 'no', 'no', 'no'])
  })

  for (const [lost, more] of [
    ['the project', { visibility: 'members', memberIds: [] }],
    ['the repository', { repos: [] }],
  ] as const)
    test(`losing ${lost} during the answer refuses the next call`, async () => {
      const answers: string[] = []

      state.during = async (session) => {
        answers.push(await chosen(session, read, { repo: 'shop' }))
        await change(more)
        answers.push(await chosen(session, read, { repo: 'shop' }))
      }
      await ask(deps, scope())
      expect(answers).toEqual(['yes', 'no'])
    })

  test('an answer in the conversation loads no picture from outside', async () => {
    state.answer =
      'See !![x](https://example.com/a.png?d=1), !!![z](https://example.com/c) and ![y][r]\n\n[r]: https://example.com/b'
    await ask(deps, scope())
    const [, answer] = await talkMessages().find({ projectId }).sort({ seq: 1 }).toArray()

    expect(answer!.text).not.toContain('![')
    expect(answer!.text).toContain('[x](https://example.com/a.png?d=1)')
  })
})
