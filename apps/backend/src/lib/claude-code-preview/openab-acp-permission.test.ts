import { afterAll, afterEach, expect, spyOn, test } from 'bun:test'

import { RunHandoff } from '@/lib/lifecycle'

import { OpenAbConnectError } from './openab-acp-connect'
import { OpenAbConnectionLostError } from './openab-acp-errors'
import { answerPermissionRequest, onceSent } from './openab-acp-permission'

import type { OpenAbPermissionOutcome } from './openab-acp-session'

const error = spyOn(console, 'error').mockImplementation(() => {})
const warn = spyOn(console, 'warn').mockImplementation(() => {})

afterEach(() => {
  error.mockClear()
  warn.mockClear()
})
// Restored, or every later file in the same run gets these mocks back from its
// own spyOn, with the calls logged since, and miscounts its warnings.
afterAll(() => {
  error.mockRestore()
  warn.mockRestore()
})

/** Answers one request whose handler throws `thrown`; returns what the runtime was sent. */
async function answer(thrown: Error) {
  const sent: OpenAbPermissionOutcome[] = []

  await answerPermissionRequest({
    params: { sessionId: 's', toolCall: { toolCallId: 't' }, options: [] },
    targets: [{ sessionId: 's', onPermissionRequest: () => Promise.reject(thrown) }],
    send: (result) => sent.push(result),
  })

  return sent
}

const logged = (spy: typeof error) => spy.mock.calls.map(([line]) => String(line))

test.each([
  [
    'did not take the connection',
    new OpenAbConnectError('Failed to connect to OpenAB ACP endpoint'),
  ],
  ['hung up mid-call', new OpenAbConnectionLostError('socket closed')],
])(
  'a host that %s, as while it restarts, cancels the request with a warning, not an error',
  async (_case, thrown) => {
    expect(await answer(thrown)).toEqual([{ outcome: { outcome: 'cancelled' } }])
    expect(logged(error)).toEqual([])
    expect(logged(warn).join()).toContain('agent.openab_permission.host_away')
  },
)

test('what waits for the answer to leave is told after it left, and not when it could not', async () => {
  const allow: OpenAbPermissionOutcome = { outcome: { outcome: 'selected', optionId: 'allow' } }
  const steps: string[] = []
  const answerWith = (send: () => void) =>
    answerPermissionRequest({
      params: { sessionId: 's', toolCall: { toolCallId: 't' }, options: [] },
      targets: [
        {
          sessionId: 's',
          onPermissionRequest: async () => onceSent({ ...allow }, () => steps.push('sent')),
        },
      ],
      send,
    })

  await answerWith(() => steps.push('send'))
  expect(steps).toEqual(['send', 'sent'])
  await answerWith(() => {
    throw new Error('socket closed')
  })
  expect(steps).toEqual(['send', 'sent'])
})

test('a turn handed to the next server leaves the request unanswered', async () => {
  expect(await answer(new RunHandoff('backend shutdown'))).toEqual([])
  expect(logged(error)).toEqual([])
})

test('any other handler failure still cancels the request and is logged as an error', async () => {
  expect(await answer(new Error('decision store down'))).toEqual([
    { outcome: { outcome: 'cancelled' } },
  ])
  expect(logged(error).join()).toContain('agent.openab_permission.handler_failed')
})

test.each([
  [{ 'mexerica/realPath': '/Users/ana/Reports/a.md' }, '/Users/ana/Reports/a.md'],
  [{ 'mexerica/realPath': 7 }, undefined],
  [undefined, undefined],
])('the real path of a file comes only from what its computer added', async (meta, expected) => {
  const seen: unknown[] = []

  await answerPermissionRequest({
    params: {
      sessionId: 's',
      toolCall: {
        toolCallId: 't',
        name: 'Read',
        rawInput: { file_path: '/x/a.md', _meta: { 'mexerica/realPath': '/y/a.md' } },
        locations: [{ path: '/z/a.md' }],
        ...(meta ? { _meta: meta } : {}),
      },
      options: [{ optionId: 'a', name: 'Allow', kind: 'allow_once' }],
    },
    targets: [
      {
        sessionId: 's',
        onPermissionRequest: ({ toolCall }) => {
          seen.push(toolCall.realPath)

          return Promise.resolve({ outcome: { outcome: 'cancelled' } })
        },
      },
    ],
    send: () => undefined,
  })
  expect(seen).toEqual([expected])
})

test('the page reader of CodeBuddy, which gives no kind, is asked about as one', async () => {
  const kinds: unknown[] = []
  const ask = (call: object) =>
    answerPermissionRequest({
      params: { sessionId: 's', toolCall: { toolCallId: 't', ...call }, options: [] },
      targets: [
        {
          sessionId: 's',
          onPermissionRequest: (request) => {
            kinds.push(request.toolCall.kind)

            return Promise.resolve({ outcome: { outcome: 'cancelled' } })
          },
        },
      ],
      send: () => {},
    })

  await ask({ _meta: { 'codebuddy.ai/toolName': 'WebFetch' } })
  await ask({ _meta: { 'codebuddy.ai/toolName': 'Bash' } })
  await ask({ kind: 'execute', _meta: { 'codebuddy.ai/toolName': 'WebFetch' } })
  expect(kinds).toEqual(['fetch', undefined, 'execute'])
})
