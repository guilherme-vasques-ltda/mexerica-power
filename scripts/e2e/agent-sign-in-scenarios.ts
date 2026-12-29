// Scenarios about who signs the agents on a teammate's computer in (#2431): its owner and its
// managers do, those who only use it ask them.
import { randomUUID } from 'node:crypto'

import { client, join, must, userId } from './binding-access-scenarios.ts'
import { inDatabase } from './database.ts'
import { until } from './processes.ts'

import type { Client } from './binding-access-scenarios.ts'
import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

/** What the app reports of the computer it runs on. */
type AppComputer = { deviceId?: string; connection?: string }

/** The computer the app runs on, once it is online. Asked of the app itself: other scenarios
 *  connect stand-in computers as the same person. */
export async function appComputer(page: Page): Promise<string> {
  let deviceId = ''

  await until('the app to be online as its computer', async () => {
    const state = await page.evaluate(() =>
      (window as unknown as { api: { localRuntimeGetState: () => Promise<AppComputer> } }).api
        .localRuntimeGetState()
        .catch(() => null),
    )

    deviceId = state?.connection === 'online' ? (state.deviceId ?? '') : ''

    return deviceId
  })

  return deviceId
}

// The app's own computer stands in for the teammate's: the stack's user owns it, shares it with
// a manager and with someone who only uses it, and each of them meets its Claude Code agent.
export async function managerSignInFlow(page: Page, stack: Stack) {
  const owner = client(stack.apiUrl, stack.token)
  const deviceId = await appComputer(page)
  const ownerId = await userId(owner)
  const manager = await join(stack, owner, 'manager')
  const user = await join(stack, owner, 'user')
  const share = `/agent/devices/${deviceId}/share?teamId=${stack.teamId}`
  const shared = await owner('PUT', share, {
    level: 'full',
    everyone: false,
    userIds: [manager.id, user.id],
    managerIds: [manager.id],
  })

  must(
    shared.status === 200,
    `the computer to be shared, got ${String(shared.status)} ${shared.text}`,
  )
  const runtimeId = `local_${ownerId}_${deviceId}`
  const team = `/teams/${stack.teamId}/agent-runtimes/${runtimeId}`
  const sessionId = `e2e-sign-in-${randomUUID()}`

  try {
    // What the app reads to offer the Sign in dialog: the computer, and how far each may go on it.
    const access = async (as: Client) => {
      const listed = (await as('GET', `/agent/devices?teamId=${stack.teamId}`)).body as {
        devices: { deviceId: string; access?: string }[]
      }

      return listed.devices.find((device) => device.deviceId === deviceId)?.access
    }

    must((await access(manager.member)) === 'manage', 'the manager to be listed as managing it')
    must((await access(user.member)) === 'use', 'the other teammate to be listed as using it')

    // Signing its agent in: the manager's attempt starts, the other teammate is refused.
    const started = await manager.member('POST', `${team}/login`)

    must(started.status === 202, `the manager's sign-in to start, got ${String(started.status)}`)
    const { attemptId } = started.body as { attemptId?: string }
    const refused = await user.member('POST', `${team}/login`)

    must(
      refused.status === 403,
      `one who only uses it to be refused, got ${String(refused.status)}`,
    )
    if (attemptId) await manager.member('DELETE', `${team}/login`, { attemptId })

    // Asking to sign it in, from a conversation the teammate has on it. The conversation is
    // set up in the database: the suite's fixture agent is not this computer's own agent.
    inDatabase(
      stack.mongoUri,
      `const now = new Date()
      await db.collection('agent_conversations').insertOne({ sessionId: process.argv[2],
        teamId: process.argv[3], userId: process.argv[4], runtimeId: process.argv[5],
        runtimeLabel: 'Claude Code', title: 'Needs a sign-in', createdAt: now, updatedAt: now, lastActiveAt: now })`,
      sessionId,
      stack.teamId,
      user.id,
      runtimeId,
    )
    const ask = async (as: Client) => as('POST', `${team}/sign-in-requests`, { sessionId })
    const asked = await ask(user.member)

    must(asked.status === 200, `the teammate's ask to be taken, got ${String(asked.status)}`)
    const askedUserIds = JSON.parse(
      inDatabase(
        stack.mongoUri,
        `const row = await db.collection('agent_conversations').findOne({ sessionId: process.argv[2] })
        console.log(JSON.stringify(row?.signInRequest?.askedUserIds ?? []))`,
        sessionId,
      ),
    ) as string[]

    must(
      JSON.stringify(askedUserIds) === JSON.stringify([ownerId, manager.id]),
      'the ask to reach the owner first, then the manager',
    )
    const own = await ask(manager.member)

    must(
      own.status === 409 && own.text.includes('can_sign_in'),
      'the manager to be told they can sign it in themselves',
    )
  } finally {
    inDatabase(
      stack.mongoUri,
      `await db.collection('agent_conversations').deleteOne({ sessionId: process.argv[2] })`,
      sessionId,
    )
    await owner('PUT', share, { level: 'off', everyone: false, userIds: [], managerIds: [] })
  }
}

// Refused on purpose: signing the agent in as one who only uses the computer, and asking
// someone to sign it in as one who manages it.
const REFUSED_SIGN_IN =
  /\/agent-runtimes\/local_[^"/]+\/login","status":403,"error_code":"forbidden"|"error_code":"can_sign_in"/

export const agentSignInScenarios: Scenario[] = [
  {
    name: "a manager of a teammate's computer signs its agent in; one who only uses it asks",
    run: async (page, stack) => managerSignInFlow(page, stack),
    expected: REFUSED_SIGN_IN,
  },
]
