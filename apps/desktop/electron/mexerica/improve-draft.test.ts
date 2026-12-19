// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

class AtlasHttpError extends Error {
  status: number
  code?: string

  constructor(status: number, code?: string) {
    super('Test response')
    this.status = status
    this.code = code
  }
}

const calls: unknown[] = []
const account = { userId: 'owner' }
const scope = { teamId: 'team', sessionId: 'task:1', userId: 'owner' }
const draftId = '11111111-2222-4333-8444-555555555555'
const sampleDraft = {
  id: draftId,
  sourceSessionId: 'task:1',
  revision: 1,
  track: 'workflow',
  target: 'skill',
  status: 'pending',
  title: 'Verify totals',
  rationale: 'Avoid mismatches.',
  evidence: 'Turn 3 failed math.',
  currentText: 'Reply.',
  proposedText: 'Verify totals.\nReply.',
  diff: { lines: [{ kind: 'add', text: 'Verify totals.' }], truncated: false },
  stats: {
    beforeChars: 6,
    afterChars: 21,
    charDelta: 15,
    addedLines: 1,
    removedLines: 0,
    bloatWarning: false,
  },
  bloatWarning: false,
  recommendSkill: false,
  securityStatus: 'pass',
  securityReason: null,
  advisories: [],
  contentDigest: 'a'.repeat(64),
  createdAt: '2026-12-19T18:00:00.000Z',
  decidedAt: null,
}

let response: unknown = { version: 1, drafts: [sampleDraft] }
let errorStatus = 0
let errorCode: string | undefined

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    agentAccount: async () => account,
    callJson: async (...args: unknown[]) => {
      calls.push(args)
      if (errorStatus) throw new AtlasHttpError(errorStatus, errorCode)

      return response
    },
  },
})

const sender = {
  getType: () => 'window',
  mainFrame: { url: 'app://./index.html' },
}

mock.module('electron', {
  namedExports: { BrowserWindow: { fromWebContents: (contents: unknown) => contents === sender } },
})

const { improveDraftChannels, requestImproveDraft } = await import('./improve-draft.ts')

test('improve draft IPC enforces desktop main frame and account matching', async () => {
  const invoke = improveDraftChannels['agent:mexericaImproveDraft']
  const frame = sender.mainFrame
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent

  assert.equal(
    await invoke({ sender, senderFrame: null } as unknown as IpcMainInvokeEvent, scope, {
      kind: 'list',
    }),
    'unavailable',
  )
  frame.url = 'https://evil.example/index.html'
  assert.equal(await invoke(event, scope, { kind: 'list' }), 'unavailable')
  assert.deepEqual(calls, [])

  frame.url = 'app://./index.html'
  assert.deepEqual(await invoke(event, scope, { kind: 'list' }), [sampleDraft])
  await assert.rejects(requestImproveDraft({ ...scope, userId: 'other' }, { kind: 'list' }))
  await assert.rejects(requestImproveDraft({ ...scope, teamId: '../bad' }, { kind: 'list' }))
  await assert.rejects(requestImproveDraft(scope, { kind: 'get', id: '../bad' }))
  await assert.rejects(
    requestImproveDraft(scope, { kind: 'delete' } as unknown as Parameters<
      typeof requestImproveDraft
    >[1]),
  )
  await assert.rejects(
    requestImproveDraft(scope, {
      kind: 'decide',
      id: draftId,
      decision: 'approve',
      revision: 0,
      contentDigest: sampleDraft.contentDigest,
    }),
  )
  await assert.rejects(
    requestImproveDraft(scope, {
      kind: 'decide',
      id: draftId,
      decision: 'approve',
      revision: 1,
      contentDigest: 'not-a-sha',
    }),
  )
})

test('improve draft IPC maps security_blocked, conflicts, and transient errors cleanly', async () => {
  calls.length = 0
  response = { version: 1, draft: sampleDraft }
  errorStatus = 0
  errorCode = undefined

  assert.deepEqual(
    await requestImproveDraft(scope, {
      kind: 'decide',
      id: draftId,
      decision: 'approve',
      revision: 1,
      contentDigest: sampleDraft.contentDigest,
    }),
    sampleDraft,
  )

  errorStatus = 409
  errorCode = 'security_blocked'
  assert.equal(
    await requestImproveDraft(scope, {
      kind: 'decide',
      id: draftId,
      decision: 'approve',
      revision: 1,
      contentDigest: sampleDraft.contentDigest,
    }),
    'security_blocked',
  )

  errorCode = 'draft_changed'
  assert.equal(
    await requestImproveDraft(scope, {
      kind: 'decide',
      id: draftId,
      decision: 'reject',
      revision: 1,
      contentDigest: sampleDraft.contentDigest,
    }),
    'conflict',
  )

  errorStatus = 404
  errorCode = undefined
  assert.equal(await requestImproveDraft(scope, { kind: 'list' }), null)
  errorStatus = 503
  assert.equal(await requestImproveDraft(scope, { kind: 'list' }), 'retry')
})
