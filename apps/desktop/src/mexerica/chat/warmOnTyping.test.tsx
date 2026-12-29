import { afterEach, expect, mock, setSystemTime, test } from 'bun:test'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'

const read = mock(() => Promise.reject(new Error('offline')))

mock.module('../../api', () => ({ api: { agentGetSessionConfig: read } }))
const { warmOnTyping } = await import('./warmOnTyping')
const option = { id: 'r', provider: 'codex', label: 'Codex', local: { online: true } }
const control = { value: option, options: [option] } as unknown as RuntimeControl

afterEach(() => {
  setSystemTime()
  read.mockClear()
})

test('a chat is asked about again only after a while, even when the first ask failed', () => {
  const session = { sessionId: 'chat', teamId: 'team' }
  const start = Date.now()

  for (const minutes of [0, 9, 11]) {
    setSystemTime(new Date(start + minutes * 60_000))
    warmOnTyping(session, control)
  }
  expect(read).toHaveBeenCalledTimes(2)
})

test('a computer above its memory limit starts nothing, and is asked once it has room', () => {
  const session = { sessionId: 'full', teamId: 'team' }

  warmOnTyping(session, control, true)
  expect(read).not.toHaveBeenCalled()
  warmOnTyping(session, control, false)
  expect(read).toHaveBeenCalledTimes(1)
})
