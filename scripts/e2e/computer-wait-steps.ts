// MEP-796: the steps of the live computer-wait scenarios (computer-wait-scenarios.ts).
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { inDatabase } from './agent-sign-in-scenarios.ts'
import { client } from './binding-access-scenarios.ts'
import { artifacts, logPath, until } from './processes.ts'

import type { Stack } from './stack.ts'
import type { Page } from '@playwright/test'

export const HOLD = 'Send and wait for the computer to come back online'
export const OFFLINE_MS = 120_000
export const dropAck = join(artifacts, 'drop-ack')
export const results: string[] = []
export const outcome = { failed: false }

export const check = (label: string, ok: boolean, detail = '') => {
  const line = [ok ? 'PASS' : 'FAIL', label, detail].filter(Boolean).join(' ')

  console.log(line)
  results.push(line)
  if (!ok) outcome.failed = true
}
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
export const marker = (name: string) => `E2E_DELIVERY:cw-${name}`
/** Each turn the fixture agent started for `name`, in the order it started them. */
export const starts = (stack: Stack, name: string) =>
  agentLog(stack).filter(
    (entry) => entry.event === 'start' && (entry.markers ?? []).includes(marker(name)),
  )
export const startIndex = (stack: Stack, name: string) =>
  agentLog(stack).findIndex(
    (entry) => entry.event === 'start' && (entry.markers ?? []).includes(marker(name)),
  )
export const backendLog = () => readFileSync(logPath('backend'), 'utf8')

/** A held send's record id, while it still carries its text: a dispatched one drops it. */
export async function waitIdOf(stack: Stack, name: string): Promise<string> {
  let id = ''

  await until(`the held record of ${name}`, async () => {
    id = inDatabase(
      stack.mongoUri,
      `const wait = await db.collection('mexerica_computer_waits').findOne({ 'item.renderedText': { $regex: process.argv[2] } })
      console.log(wait?._id ?? '')`,
      marker(name),
    )

    return id !== ''
  })

  return id
}

/** A held send's status, by its record id. */
export function statusOf(stack: Stack, waitId: string): string {
  return inDatabase(
    stack.mongoUri,
    `const wait = await db.collection('mexerica_computer_waits').findOne({ _id: process.argv[2] })
    console.log(wait?.status ?? '')`,
    waitId,
  )
}

/** Takes the computer offline for `whileDown`, then always brings it back for the next ones. */
export async function whileOffline(stack: Stack, whileDown: () => Promise<void>) {
  let failure: unknown

  await stack.restartAgentHost(async () => {
    try {
      await whileDown()
    } catch (error) {
      failure = error
    }
  })
  if (failure) throw failure
}

/** Sends once the app sees the computer back: until then Send is held back, so it retries. */
export async function sendWhenOnline(page: Page, text: string, name: string) {
  await typeDraft(page, text)
  const ack = page.getByText(`ACK ${marker(name)}`)

  await until(
    `the app to send ${name}`,
    async () => {
      if ((await ack.count()) > 0) return true
      const box = page.getByRole('textbox', { name: 'Message' })

      if ((await box.innerText()).includes(marker(name))) await page.keyboard.press('Enter')
      await pause(2_000)

      return (await ack.count()) > 0
    },
    OFFLINE_MS,
  )
}

/** Empties the composer: the drafts the scenarios bring back must not ride on the next send. */
export async function clearComposer(page: Page) {
  await page.getByRole('textbox', { name: 'Message' }).click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('Backspace')
}

/** The conversation a message was first sent in, and the computer it runs on. */
export function conversationWith(stack: Stack, name: string) {
  const found = inDatabase(
    stack.mongoUri,
    `const c = await db.collection('agent_conversations').findOne({ firstMessage: { $regex: process.argv[2] } })
    console.log(JSON.stringify(c ? { sessionId: c.sessionId, runtimeId: c.runtimeId, messageCount: c.messageCount ?? 0 } : null))`,
    marker(name),
  )

  return JSON.parse(found || 'null') as {
    sessionId: string
    runtimeId: string
    messageCount: number
  } | null
}

export async function typeDraft(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message' }).click()
  await page.keyboard.type(text)
}

/** Types a message and holds it: the button shows once the app sees the computer offline. */
export async function holdFromComposer(page: Page, text: string) {
  await typeDraft(page, text)
  await page.getByRole('button', { name: HOLD }).click({ timeout: OFFLINE_MS })
  await page
    .getByRole('status')
    .filter({ hasText: 'Sends automatically' })
    .last()
    .waitFor({ timeout: OFFLINE_MS })
}

/** A file uploaded as the app uploads one, before its message is sent. */
export async function upload(stack: Stack, fileName: string, body: string) {
  const api = client(stack.apiUrl, stack.token)
  const created = await api('POST', `/teams/${stack.teamId}/file-transfers`, {
    direction: 'upload',
    files: [{ fileName, size: Buffer.byteLength(body), contentType: 'text/plain' }],
  })
  const group = created.body as { groupId: string; files: { uploadUrl: string }[] }

  if (created.status >= 300) throw new Error(`upload create answered ${created.text}`)
  const put = await fetch(group.files[0]!.uploadUrl, {
    method: 'PUT',
    body,
    headers: { 'content-type': 'text/plain' },
  })

  if (!put.ok) throw new Error(`upload PUT answered ${String(put.status)}`)
  const done = await api('POST', `/teams/${stack.teamId}/file-transfers/${group.groupId}/finalize`)

  if (done.status >= 300) throw new Error(`upload finalize answered ${done.text}`)

  return group.groupId
}

/** The request the app makes to hold a send with files (chat-attempt.ts). */
export async function holdWithFile(
  stack: Stack,
  { sessionId, runtimeId }: { sessionId: string; runtimeId: string },
  text: string,
  {
    groupId,
    fileName,
    wire = 'transfer-upload',
  }: { groupId: string; fileName: string; wire?: 'transfer-upload' | 'data-attachment' },
) {
  const id = `e2e-${randomUUID()}`
  const upload = {
    type: 'transfer-upload' as const,
    groupId,
    status: 'ready' as const,
    files: [{ fileName, status: 'ready' as const }],
  }
  const part =
    wire === 'data-attachment' ? { type: 'data-attachment' as const, data: upload } : upload
  const held = await client(stack.apiUrl, stack.token)(
    'POST',
    `/agent/conversations/${sessionId}/computer-waits?teamId=${stack.teamId}`,
    {
      id: sessionId,
      teamId: stack.teamId,
      streamId: randomUUID(),
      runtimeId,
      agentRuntime: 'claude-code',
      computerWait: { intentId: `wait-${id}` },
      clientCapabilities: { localTools: true, serverQueue: true },
      messages: [
        {
          id,
          role: 'user',
          parts: [{ type: 'text', text }, part],
        },
      ],
    },
  )

  if (held.status !== 202) throw new Error(`the hold answered ${String(held.status)}: ${held.text}`)
}
