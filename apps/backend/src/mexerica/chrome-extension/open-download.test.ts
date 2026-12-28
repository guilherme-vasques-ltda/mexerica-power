// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { openDownload } from './open-download'

const CALL = { userId: 'u1', teamId: 't1', sessionId: 'chat' }
const OWNER = { userId: 'u1', deviceId: 'mac', conversationId: 'chat' }
const GRANT = {
  sessionId: '11111111-1111-4111-8111-111111111111',
  generation: 1,
  ...OWNER,
  mode: 'act',
}
const DONE = { name: 'report.csv', state: 'completed', bytes: 8, url: 'https://site.test/r' }

function rig({
  downloads = [DONE] as unknown[],
  answer = 'opened' as unknown,
  knows = true,
  chrome = null as unknown,
} = {}) {
  const asked: unknown[] = []
  const deps = {
    trace: async () => ({ at: 1, through: ['chat'] }),
    chat: async () => null,
    connect: async () => ({
      owner: OWNER,
      request: async (op: string, fields?: Record<string, unknown>) => {
        if (op === 'status') return { grant: GRANT, openDownload: knows }
        asked.push([op, fields])
        if (answer instanceof Error) throw answer

        return answer
      },
    }),
    chrome: async () => chrome ?? { ok: true, data: { downloads } },
  }

  return { asked, run: (file = 'report.csv') => openDownload(CALL, { file }, deps as never) }
}

describe('opening a file Chrome downloaded', () => {
  test('sends the Desktop the newest download with that name, and its path when known', async () => {
    const { asked, run } = rig({ downloads: [DONE, { ...DONE, path: '/d/report (1).csv' }] })

    expect((await run()).isError).toBeUndefined()
    expect(asked).toEqual([
      [
        'open-download',
        { grant: GRANT, file: { name: 'report.csv', bytes: 8, path: '/d/report (1).csv' } },
      ],
    ])
    const unknown = rig()

    await unknown.run()
    expect(unknown.asked).toMatchObject([['open-download', { file: { path: null } }]])
  })

  test('asks the Desktop nothing without a finished download, a session or a free Chrome', async () => {
    for (const how of [
      { downloads: [] },
      { downloads: [{ ...DONE, state: 'in_progress' }] },
      { knows: false },
      { chrome: { ok: false, code: 'stopped', error: 'The person paused Skyberga.' } },
    ]) {
      const { asked, run } = rig(how)

      expect((await run()).isError).toBe(true)
      expect(asked).toEqual([])
    }
  })

  test.each(['not_found', 'not_allowed', 'failed', null, new Error('late')])(
    '%s never counts as opened',
    async (answer) => {
      expect((await rig({ answer }).run()).isError).toBe(true)
    },
  )
})
