import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'
import { WEB_CLIENT_HEADER } from '@/mexerica/web-client-channel'

import emailCopy from './email-copy.json'
import { requireWebConfirmation } from './gate'
import { hasHadAi } from './history'
import { buildConnectedEmail } from './notice'

import type { HistoryDeps } from './history'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

type Agents = Record<
  string,
  { cli: { installed: boolean; loggedIn: boolean | null; probeError?: string } }
>

const history = (record: object | null, agents: Agents = {}, instances: object[] = []) =>
  ({
    device: () => Promise.resolve(record),
    status: () => Promise.resolve({ agents, instances }),
  }) as unknown as HistoryDeps
const cli = (loggedIn: boolean | null) => ({ cli: { installed: true, loggedIn } })
const ref = { userId: 'u1', deviceId: 'd1' }

test('a bought computer with its own OpenCode alone has had no AI', async () => {
  const bought = { box: { provider: 'stock' } }

  expect(await hasHadAi(ref, history(bought, { opencode: cli(true), pi: cli(false) }))).toBe(false)
  for (const added of [
    { provider: 'opencode', ...cli(true) },
    { provider: 'claude-code', ...cli(null) },
  ])
    expect(await hasHadAi(ref, history(bought, {}, [added]))).toBe(false)
})

test('an AI that is still being connected, or is not installed, is no AI yet', async () => {
  const waiting = [{ provider: 'codex', state: 'pending', ...cli(null) }]
  const missing = { codex: { cli: { installed: false, loggedIn: null } } }

  expect(await hasHadAi(ref, history({}, missing, waiting))).toBe(false)
})

test('a computer has had an AI once one is connected, and after it is removed', async () => {
  const at = new Date()

  for (const deps of [
    history({ aiConnectedAt: at }),
    history({ signIns: [{ agent: 'codex', endedAt: at }] }),
    history({}, { opencode: cli(true) }),
    history({ box: { provider: 'stock' } }, { codex: cli(true) }),
    history({ box: { provider: 'stock' } }, {}, [{ provider: 'pi', ...cli(true) }]),
    history(null),
    history({}, { codex: cli(null) }),
    history({}, { 'claude-code': { cli: { installed: true, loggedIn: false, probeError: 'x' } } }),
    history({}, {}, [{ provider: 'codex', state: 'ready', ...cli(null) }]),
    { ...history({}), status: () => Promise.resolve(undefined) },
  ])
    expect(await hasHadAi(ref, deps)).toBe(true)
})

test('from the web a first AI is connected as in the app, and a later one takes a confirmation', async () => {
  let asked: unknown[] = []
  const answer = async (had: boolean, web: boolean, method = 'mfa') => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.post('/:runtimeId', async (c) => {
      c.set('userId', 'u1')
      c.set('sessionId', 's1')
      await requireWebConfirmation(c, c.req.param('runtimeId'), {
        hasHadAi: () => Promise.resolve(had),
        verify: (...args) => {
          asked = args

          return Promise.reject(new AppError(403, 'reauth_required', 'Confirm', { method }))
        },
      })

      return c.body(null, 204)
    })

    const response = await app.request('/local_u1_d1', {
      method: 'POST',
      headers: web ? { [WEB_CLIENT_HEADER]: 'x' } : {},
    })

    return response.ok
      ? 'passed'
      : ((await response.json()) as { error: { code: string } }).error.code
  }

  expect(await answer(false, true)).toBe('passed')
  expect(await answer(true, false)).toBe('passed')
  expect(asked).toEqual([])
  expect(await answer(true, true)).toBe('reauth_required')
  expect(await answer(true, true, 'sign_in')).toBe('web_ai_confirmation_required')
  // Every account, with or without a second factor.
  expect(asked).toEqual(['u1', 's1', true])
})

test('the e-mail says which computer, when and how to undo it, in every language', () => {
  expect(Object.keys(emailCopy)).toHaveLength(21)
  for (const language of Object.keys(emailCopy)) {
    const { subject, text, html } = buildConnectedEmail(
      { ai: 'Codex', computer: '<b>Casa</b>', at: new Date('2030-01-02T03:04:05Z') },
      language,
    )

    expect(subject).toContain('Casa')
    expect(text).toContain('Codex')
    expect(`${subject}${text}`).not.toMatch(/[{}]/u)
    expect(text.split('\n\n')).toHaveLength(3)
    expect(html).not.toContain('<b>')
  }
})
