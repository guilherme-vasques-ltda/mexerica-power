import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import { Rejected } from './adapter'
import { createT3Adapter } from './mcp'
import { call } from './overview'
import { pluginTools } from './tools'
import {
  pluginReauthorizationError,
  pluginReauthorizationPath,
  pluginReauthorizationToolError,
  verificationError,
} from './verification'

import type { Adapter } from './adapter'
import type { Audience, Connection } from './contract'
import type { McpTransport } from './mcp-transport'
import type { Services } from './service'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const SECRET_TOKEN = 'mcp-secret-bearer-token-9999'
const PROVIDER_AUTH_URL = 'https://auth.provider.invalid/oauth/authorize?client_id=abc&state=xyz'
const TEAM_ID = 'team_alpha_123'
const DEST_ID = '11111111-1111-4111-8111-111111111111'

const noop = () => {
  // Intentional no-op stub for unit tests.
}
const resolvedVoid = () => Promise.resolve()

useDb({
  db: () => ({
    collection: () => ({
      updateOne: () => Promise.resolve({ acknowledged: true }),
    }),
  }),
})

function makePluginFixture(overviewFailure: () => Promise<never>, turnKey = 'turn-1') {
  const scope = { teamId: TEAM_ID, userId: 'user-1' }
  const who: Audience = { ...scope, botId: 'bot-1', sessionId: 'sess-1' }
  const connection: Connection = {
    id: DEST_ID,
    name: 'Checkout',
    target: { provider: 'capy', project: 'proj-1' },
    detail: 'Capy project',
    grants: { 'bot-1': 'approve' },
    actions: [],
    overview: ['bot-1'],
    version: 'v1',
  }
  const adapter: Adapter = {
    validate: noop,
    verify: () => Promise.resolve('ok'),
    launch: () => Promise.resolve({ id: 'r1', status: 'running' }),
    status: (_t, _tok, remote) => Promise.resolve(remote),
    overview: overviewFailure,
    thread: overviewFailure,
  }
  const deps: Services = {
    store: {
      connections: () => Promise.resolve([connection]),
      credentials: () => Promise.resolve({ connection, token: SECRET_TOKEN }),
      plans: () => Promise.resolve([]),
      find: () => Promise.reject(new Error('unused')),
      create: resolvedVoid,
      save: (_s, p) => Promise.resolve({ ...p, revision: crypto.randomUUID() }),
      connect: resolvedVoid,
      reauthorize: resolvedVoid,
      disconnect: resolvedVoid,
      access: resolvedVoid,
      overview: resolvedVoid,
      linkProject: resolvedVoid,
      due: () => Promise.resolve([]),
      markRead: resolvedVoid,
      readInTurn: () => Promise.resolve(false),
      sessionReadAt: () => Promise.resolve(undefined),
    },
    adapters: { capy: adapter, devin: adapter, cursor: adapter, paradev: adapter, t3: adapter },
    available: () => ['capy', 't3'],
    identify: () => Promise.resolve(who),
    notify: resolvedVoid,
    audience: () => Promise.resolve('owner'),
  }
  const ctx = {
    teamId: TEAM_ID,
    userId: 'user-1',
    sessionId: 'sess-1',
    turnKey,
  } as PreviewToolContext

  return { scope, who, deps, ctx }
}

describe('plugin reauthorization path and error guidance', () => {
  test('builds a safe in-app team plugins path and rejects invalid team IDs', () => {
    expect(pluginReauthorizationPath(TEAM_ID)).toBe(`/teams/${TEAM_ID}/plugins`)
    expect(pluginReauthorizationPath()).toBe('/plugins')
    expect(pluginReauthorizationPath('../admin')).toBe('/plugins')
    expect(pluginReauthorizationPath('https://evil.test/oauth')).toBe('/plugins')
  })

  test('verificationError surfaces reauthorization guidance without leaking upstream details', () => {
    for (const err of [
      new Rejected(`401 ${SECRET_TOKEN} ${PROVIDER_AUTH_URL}`, 401),
      new Rejected(`403 ${PROVIDER_AUTH_URL}`, 403),
      new Rejected(`400 invalid_token ${PROVIDER_AUTH_URL}`, 400, true),
    ]) {
      const appErr = verificationError(err, { teamId: TEAM_ID })

      expect(appErr.status).toBe(422)
      expect(appErr.code).toBe('plugin_credential_rejected')
      expect(appErr.details).toEqual({
        reauthorizationRequired: true,
        settingsPath: `/teams/${TEAM_ID}/plugins`,
      })
      const serialized = JSON.stringify({ message: appErr.message, details: appErr.details })

      expect(serialized).not.toContain(SECRET_TOKEN)
      expect(serialized).not.toContain(PROVIDER_AUTH_URL)
      expect(serialized).not.toContain('authorizationUrl')
    }
  })

  test('overview call turns rejected credentials into plugin_credential_rejected with settingsPath', async () => {
    const err = await call(
      () => Promise.reject(new Rejected(`401 ${PROVIDER_AUTH_URL} ${SECRET_TOKEN}`, 401, true)),
      { teamId: TEAM_ID },
    ).catch((e: unknown) => e)

    expect(err).toMatchObject({
      status: 422,
      code: 'plugin_credential_rejected',
      details: {
        reauthorizationRequired: true,
        settingsPath: `/teams/${TEAM_ID}/plugins`,
      },
    })
  })

  test('pluginTools returns structured sanitized reauthorization guidance on 401/403/invalid_token', async () => {
    const failures = [
      () => Promise.reject(new Rejected(`401 ${PROVIDER_AUTH_URL} ${SECRET_TOKEN}`, 401, true)),
      () => Promise.reject(new Rejected(`403 ${PROVIDER_AUTH_URL}`, 403, true)),
      () =>
        Promise.reject(
          new Rejected(`invalid_request ${PROVIDER_AUTH_URL} Bearer ${SECRET_TOKEN}`, 400, true),
        ),
      () => Promise.reject(pluginReauthorizationError({ teamId: TEAM_ID })),
    ]

    for (const [index, fail] of failures.entries()) {
      const { deps, who, ctx } = makePluginFixture(fail, `turn-reauth-${String(index)}`)
      const module = await pluginTools(ctx, deps, () => Promise.resolve(who))
      const handlers = module.handlers(ctx)
      const result = await handlers.plugin_project_overview!({ destination: DEST_ID })

      expect(result.isError).toBe(true)
      expect(result.structuredContent).toEqual({
        code: 'plugin_credential_rejected',
        reauthorizationRequired: true,
        settingsPath: `/teams/${TEAM_ID}/plugins`,
        message:
          'The plugin connection credential was rejected or revoked. Ask the person to reauthorize this connection in team plugin settings. Do not retry automatically.',
      })
      const text = JSON.stringify(result)

      expect(text).not.toContain(SECRET_TOKEN)
      expect(text).not.toContain(PROVIDER_AUTH_URL)
      expect(text).not.toContain('authorizationUrl')
      expect(text).not.toContain('https://')
    }
  })

  test('MCP initialize 401 / invalid_token / invalid_request preserves reauthorization signal without leaking OAuth URL', async () => {
    const target = {
      provider: 't3' as const,
      project: 'project-1',
      endpoint: 'https://test.t3coderelay.com/mcp',
    }
    const cases: (() => Response)[] = [
      () =>
        new Response(
          JSON.stringify({
            error: 'invalid_token',
            authorizationUrl: PROVIDER_AUTH_URL,
            token: SECRET_TOKEN,
          }),
          {
            status: 401,
            headers: {
              'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${PROVIDER_AUTH_URL}"`,
            },
          },
        ),
      () =>
        new Response(
          JSON.stringify({
            error: 'invalid_request',
            authorizationUrl: PROVIDER_AUTH_URL,
            secret: SECRET_TOKEN,
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      () =>
        new Response(
          JSON.stringify({
            error: 'invalid_grant',
            authorizationUrl: PROVIDER_AUTH_URL,
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
    ]

    for (const makeResponse of cases) {
      const transport: McpTransport = () => Promise.resolve(makeResponse())
      const err = await createT3Adapter(transport)
        .verify(target, SECRET_TOKEN)
        .catch((e: unknown) => e)

      expect(err).toBeInstanceOf(Rejected)
      expect((err as Rejected).reauthorizationRequired).toBe(true)
      const verified = verificationError(err, { teamId: TEAM_ID })

      expect(verified.code).toBe('plugin_credential_rejected')
      expect(verified.details).toEqual({
        reauthorizationRequired: true,
        settingsPath: `/teams/${TEAM_ID}/plugins`,
      })
      const dumped = JSON.stringify({
        errMessage: (err as Error).message,
        verifiedMessage: verified.message,
        details: verified.details,
      })

      expect(dumped).not.toContain(SECRET_TOKEN)
      expect(dumped).not.toContain(PROVIDER_AUTH_URL)
      expect(dumped).not.toContain('authorizationUrl')
    }
  })

  test('pluginReauthorizationToolError falls back to /plugins when teamId is omitted', () => {
    const out = pluginReauthorizationToolError()

    expect(out.isError).toBe(true)
    expect(out.structuredContent).toMatchObject({
      code: 'plugin_credential_rejected',
      reauthorizationRequired: true,
      settingsPath: '/plugins',
    })
  })
})
