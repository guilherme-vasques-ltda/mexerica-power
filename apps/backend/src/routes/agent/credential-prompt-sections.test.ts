// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { urlForReader, withoutUrlSecrets } from '@/lib/byos/redact-url'
import { publicView as grafanaView } from '@/routes/grafana-instances'
import { sonarqubePublicView } from '@/routes/sonarqube-integrations/shared'

import { appendUptimeKumaInstanceLines } from './credential-prompt-sections'
import {
  appendGrafanaInstanceLines,
  appendSonarqubeIntegrationLines,
  appendSupabaseIntegrationLines,
  appendVercelIntegrationLines,
} from './credential-prompt-sections-devtools'

const clean = 'https://fixture.example.test'
const configured =
  'https://fixture-user:fixture-pass@fixture.example.test/prefix?auth=fixture-query#fixture-fragment'
const id = new ObjectId()

test('prompt keeps labels, proxy routes and origins, not URL user info, paths, queries or fragments', () => {
  const lines: string[] = []

  appendGrafanaInstanceLines(
    lines,
    [{ instanceId: id.toHexString(), name: 'fixture monitor', grafanaUrl: configured }],
    'fixture-team',
  )
  appendSonarqubeIntegrationLines(lines, [
    { integrationId: id.toHexString(), label: 'fixture code', baseUrl: configured },
  ])
  appendUptimeKumaInstanceLines(
    lines,
    [
      {
        instanceId: id.toHexString(),
        label: 'fixture status',
        baseUrl: configured,
        authType: 'token',
      },
    ],
    'fixture-team',
  )

  const text = lines.join('\n')

  expect(text).toContain(`grafanaUrl=${clean};`)
  expect(text.match(/baseUrl=https:\/\/fixture\.example\.test(?=;|$)/gm)).toHaveLength(2)
  expect(text).toContain(`/grafana-instances/${id.toHexString()}/proxy`)
  expect(text).toContain(`/uptime-kuma-instances/${id.toHexString()}/monitors`)
  expect(text).not.toMatch(/fixture-(?:user|pass|query|fragment)|\/prefix/)
})

test('invalid legacy addresses are omitted; ports are kept but clean connector paths are omitted', () => {
  expect(withoutUrlSecrets(clean)).toBe(clean)
  expect(withoutUrlSecrets('https://fixture.example.test:8443/prefix')).toBe(
    'https://fixture.example.test:8443',
  )
  expect(withoutUrlSecrets('https://[broken?fixture-query')).toBe('')
  expect(withoutUrlSecrets('file:///fixture-query')).toBe('')
})

test('the same response serializers keep the configured address only for human readers', async () => {
  const app = new Hono<{
    Variables: { conversationAgent?: object; agentRun?: boolean; cliToken?: { kind: string } }
  }>()
  const grafana = { id, name: 'fixture', grafanaUrl: configured, createdAt: new Date(0) }
  const sonar = { id, label: 'fixture', baseUrl: configured, createdAt: new Date(0) }

  app.get('/:kind', (c) => {
    if (c.req.param('kind') === 'conversation') c.set('conversationAgent', {})
    if (c.req.param('kind') === 'run') c.set('agentRun', true)
    if (c.req.param('kind') === 'cli') c.set('cliToken', { kind: 'agent' })

    return c.json([
      grafanaView(grafana, c).grafanaUrl,
      sonarqubePublicView(sonar as never, c).baseUrl,
      urlForReader(c, configured),
    ])
  })

  for (const kind of ['conversation', 'run', 'cli']) {
    expect(await (await app.request(`/${kind}`)).json()).toEqual([clean, clean, clean])
  }
  expect(await (await app.request('/person')).json()).toEqual([configured, configured, configured])
  expect(grafana.grafanaUrl).toBe(configured)
  expect(sonar.baseUrl).toBe(configured)
})

test('Supabase and Vercel are described by what their own tools read', () => {
  const binding = { integrationId: id.toHexString(), label: 'fixture', handle: 'fixture' }
  const supabase: string[] = []
  const vercel: string[] = []

  appendSupabaseIntegrationLines(supabase, [binding], 'fixture-team')
  appendVercelIntegrationLines(vercel, [binding], 'fixture-team')
  expect(supabase.join()).toContain('read-only SQL')
  expect(vercel.join()).toContain('deployments')
  expect([...supabase, ...vercel].join()).not.toContain('rendered images')
})
