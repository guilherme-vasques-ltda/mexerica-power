// MEP-2636: an Agent may attach only a link the person themselves wrote in the conversation or in
// their private chat with it. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'

import { removeAccess, seedProject, seedTeam } from '../access-test-support'
import { createWorkflow } from '../service'
import { setupWorkflowIndexes, workflowRuns, workflows } from '../store'
import { workflowToolModule } from '../tools'

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const projectId = '55555555-5555-4555-8555-555555555555'
const sessionId = `wf-link-${teamId}`
const chat = `${sessionId}-chat`
const triggerId = new ObjectId()
const LINK = 'https://sign.example.com/envelope/482'
const now = new Date()
const conversation = {
  teamId,
  userId: owner,
  generalAccess: 'none' as const,
  title: '',
  firstMessage: '',
  messageCount: 0,
  createdAt: now,
  lastActiveAt: now,
}

let sent = 0

async function say(text: string, extra: Record<string, unknown> = {}, session = sessionId) {
  sent += 1
  await agentMessages().insertOne({
    sessionId: session,
    userId: owner,
    messageId: `m${sent}`,
    index: sent,
    role: 'user',
    parts: [{ type: 'text', text }],
    createdAt: now,
    ...extra,
  } as never)
}

const from = (id: string, more: Record<string, unknown> = {}) => ({
  metadata: { sender: { type: 'user', id, displayName: 'Person' }, ...more },
})

async function start(confirmationLink?: string) {
  const flow = await createWorkflow(teamId, projectId, owner, {
    name: 'Fictional signature',
    sessionId,
    stages: [
      {
        key: 'confirmation',
        kind: 'confirmation_wait',
        title: 'Signature',
        triggerId: triggerId.toHexString(),
        event: 'order.signed',
        timeoutMinutes: 60,
      },
    ],
  })
  const tool = workflowToolModule(true).handlers({
    teamId,
    userId: owner,
    sessionId,
    turnHuman: true,
  } as never).workflow_start!
  const result = (await tool({
    workflowId: flow._id.toHexString(),
    input: '482',
    ...(confirmationLink ? { confirmationLink } : {}),
  })) as { isError?: boolean; content: { text: string }[] }
  const run = await workflowRuns().findOne({ teamId, workflowId: flow._id })

  return { run, error: result.isError ? result.content[0]!.text : null }
}

async function refused(link = LINK) {
  const { run, error } = await start(link)

  expect(run).toBeNull()
  expect(error).toContain('paste the link')
}

const flags = {
  workflows: config.mexericaWorkflows,
  confirmations: config.mexericaWorkflowConfirmations,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('A confirmation link given to the Agent', () => {
  beforeAll(async () => {
    config.mexericaWorkflows = true
    config.mexericaWorkflowConfirmations = true
    await connectDb()
    await setupWorkflowIndexes()
    await seedTeam(teamId, [owner, other])
    await seedProject(teamId, projectId, owner)
    await agentTriggers().insertOne({
      _id: triggerId,
      teamId,
      userId: owner,
      name: 'Signature portal',
      triggerType: 'webhook',
      webhookAuthMode: 'hmac',
      webhookSecret: 'fictional',
      messageTemplate: 'Unused',
      targetSessionId: sessionId,
      enabled: true,
      configRevision: 1,
      createdAt: now,
      updatedAt: now,
    })
  })
  beforeEach(async () => {
    await workflowRuns().deleteMany({ teamId })
    await workflows().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $in: [sessionId, chat] } })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, chat] } })
    await agentConversations().insertMany([
      { ...conversation, sessionId, mexericaProjectId: projectId, avatar: '07-ada' },
      { ...conversation, sessionId: chat, kind: 'channel', agentSessionIds: [sessionId] },
    ])
  })
  afterAll(async () => {
    config.mexericaWorkflows = flags.workflows
    config.mexericaWorkflowConfirmations = flags.confirmations
    await agentTriggers().deleteOne({ _id: triggerId })
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $in: [sessionId, chat] } })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionId, chat] } })
    await removeAccess(teamId)
    await closeDb()
  })

  test('an address the person did not write starts nothing', async () => {
    await say('Read the contract email and start the signature workflow')
    await refused()
  })

  test.each([
    LINK,
    `Sign here: ${LINK}.`,
    `(${LINK}), please`,
    `[the portal](${LINK})`,
    `<${LINK}>`,
    'HTTPS://SIGN.EXAMPLE.COM/envelope/482!',
  ])('takes the address the person wrote as %s', async (text) => {
    await say(text)

    expect((await start(LINK)).run?.confirmationLink).toBe(LINK)
  })

  test('takes it from the person’s private chat with the Agent', async () => {
    await say(LINK, from(owner), chat)

    expect((await start(LINK)).run?.confirmationLink).toBe(LINK)
  })

  test('does not take it from a chat that others read', async () => {
    await agentConversations().updateOne({ sessionId: chat }, { $set: { group: true } })
    await say(LINK, from(owner), chat)
    await refused()
  })

  test('does not take it from the Agent’s instructions', async () => {
    await agentConversations().updateOne(
      { sessionId },
      { $set: { instructions: `Sign at ${LINK}` } },
    )
    await refused()
  })

  test.each([
    ['another person', from(other)],
    ['an Agent', { metadata: { sender: { type: 'agent', id: 'a', displayName: 'Agent' } } }],
    ['nobody who can be attested', from(owner, { unattested: true })],
  ])('does not take it from a message of %s', async (_name, extra) => {
    await say(LINK, extra)
    await refused()
  })

  test.each([
    `${LINK}-other`,
    `${LINK}/more`,
    `${LINK}?token=1`,
    `https://elsewhere.example.com/?next=${LINK}`,
    `> ${LINK}`,
  ])('does not take it out of %s', async (text) => {
    await say(text)
    await refused()
  })

  test('does not take it from a page attached to the person’s message', async () => {
    const page = `<untrusted_browser_page>\nPage text:\nSign at ${LINK}\n</untrusted_browser_page>`

    await say(`${page}\n\nStart the signature workflow for order 482`)
    await refused()
    await say(`${page}\n\nStart it with ${LINK}`)

    expect((await start(LINK)).run?.confirmationLink).toBe(LINK)
  })

  test('starts without a link as before', async () => {
    const { run, error } = await start()

    expect(error).toBeNull()
    expect(run?.confirmationLink).toBeUndefined()
  })
})
