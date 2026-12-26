import { describe, expect, test } from 'bun:test'

import { decisionAgrees } from './director-decision'
import { cardFreeDirectorCall, DIRECTOR_SETTINGS_TOOL } from './director-tools-input'

import type { DiagnosticCandidate } from './autopilot-gate'

const candidate: DiagnosticCandidate = {
  sessionId: 'private',
  lastHumanMessageId: 'owner-id',
  taskTitle: 'title',
  idleMinutes: 15,
  interrupted: false,
  excerpt: [
    { role: 'user', text: 'Rode os testes locais.' },
    { role: 'assistant', text: 'Posso continuar os testes?' },
  ],
}

describe('Optional Director decision', () => {
  for (const provider of ['gemini', 'jev'] as const) {
    const gemini = provider === 'gemini'
    const model = gemini ? 'gemini-decision-2' : 'jev-1.16.0'

    test(
      provider + ' only confirms a precise, high-confidence reply from the configured endpoint',
      async () => {
        let payload: unknown
        let endpoint = ''
        const agreed = await decisionAgrees(provider, candidate, 'test', undefined, (url, init) => {
          endpoint = url
          if (typeof init.body !== 'string') throw new Error('Missing request body')
          payload = JSON.parse(init.body)

          return Promise.resolve(
            Response.json({
              ...(gemini ? {} : { model }),
              answers: { safe: { type: 'noul', noul: 0.98 } },
            }),
          )
        })

        expect(agreed).toBe(true)
        expect(endpoint).toBe(
          gemini
            ? 'https://generativelanguage.googleapis.com/v1beta/decisions'
            : 'https://api.typesafe.ai/v1/systemone',
        )
        expect(payload).toMatchObject({ model, questions: { safe: { type: 'noul' } } })
        expect(payload).toHaveProperty(gemini ? 'input' : 'state')
        expect(JSON.stringify(payload)).not.toContain('owner-id')
        expect(JSON.stringify(payload)).not.toContain('private')
        for (const res of [
          { model: 'other', answers: { safe: { type: 'noul', noul: 1 } } },
          { model, answers: { safe: { type: 'noul', noul: 0.94 } } },
          { model, answers: { safe: { type: 'noul', noul: 1.1 } } },
          {},
        ])
          expect(
            await decisionAgrees(provider, candidate, 'test', undefined, () =>
              Promise.resolve(Response.json(res)),
            ),
          ).toBe(false)
        expect(
          await decisionAgrees(provider, candidate, 'test', undefined, () =>
            Promise.reject(new Error('offline')),
          ),
        ).toBe(false)
        expect(
          cardFreeDirectorCall(DIRECTOR_SETTINGS_TOOL, { changes: { decisionModel: provider } }),
        ).toBe(false)
      },
    )
  }
  test('missing keys, timeouts and risky requests stop before any provider call', async () => {
    let calls = 0
    const fetcher = () => {
      calls++

      return Promise.resolve(Response.json({}))
    }

    expect(await decisionAgrees('jev', candidate, undefined, undefined, fetcher)).toBe(false)
    expect(await decisionAgrees('jev', candidate, 'test', 0, fetcher)).toBe(false)
    expect(
      await decisionAgrees(
        'jev',
        {
          ...candidate,
          excerpt: [...candidate.excerpt, { role: 'assistant', text: 'Posso pagar?' }],
        },
        'test',
        undefined,
        fetcher,
      ),
    ).toBe(false)
    expect(calls).toBe(0)
  })
})
