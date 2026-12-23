// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { options as fixture } from '@/lib/test/credential-options-fixture'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { agent } from './router'

import type { AgentCredentialOptions } from './types'

useReservedBoundary(noReservedBots)

const teamId = '64b7f0c2a1b2c3d4e5f60901'
const userId = '507f1f77bcf86cd799439011'
const origin = 'https://fixture.example.test:8443'
const url =
  'https://fixture-user:fixture-pass@fixture.example.test:8443/fixture-path?q=value#fragment'
const options: AgentCredentialOptions = {
  ...fixture,
  gitlabBindings: [{ bindingId: 'git', hostUrl: url, username: 'fixture' }],
  grafanaInstances: [{ instanceId: 'grafana', grafanaUrl: url, name: 'fixture' }],
  sonarqubeIntegrations: [{ integrationId: 'sonar', baseUrl: url, label: 'fixture' }],
  uptimeKumaInstances: [{ instanceId: 'kuma', baseUrl: url, label: 'fixture', authType: 'token' }],
  jiraSites: [{ siteId: 'jira', siteUrl: url, label: 'fixture' }],
  posthogIntegrations: [
    { integrationId: 'posthog', apiBaseUrl: url, label: 'fixture', projects: [] },
  ],
  mcpServers: [
    { id: 'remote', name: 'fixture', url },
    { id: 'missing', name: 'fixture' },
  ],
}

useCredentialOptions({ getAgentCredentialOptions: () => options })
useIdentity({
  getTeamMembership: (_actor, team) =>
    team === teamId ? { role: 'ADMINISTRATOR', team: {} } : null,
  authenticateToken: (token) => ({
    user: { id: userId, email: 'person@example.test', name: 'Fixture' },
    cacheHit: false,
    provider: 'nuphos',
    ...(token === 'fixture-human' ? { sessionId: userId } : { agentRun: true }),
  }),
})

await import('./routes-suggestions')

const app = new Hono().onError(errorHandler).route('/agent', agent)
const catalog = (kind: string) =>
  app.request(`/agent/credential-options?teamId=${teamId}`, {
    headers: { Authorization: `Bearer fixture-${kind}` },
  })

test('the human credential catalog retains the existing response and full editable URL', async () => {
  const response = await catalog('human')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual(options)
})

test('the non-human credential catalog keeps the response shape while reducing URLs to origins', async () => {
  const response = await catalog('run')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    ...options,
    gitlabBindings: [{ ...options.gitlabBindings[0], hostUrl: origin }],
    grafanaInstances: [{ ...options.grafanaInstances[0], grafanaUrl: origin }],
    sonarqubeIntegrations: [{ ...options.sonarqubeIntegrations[0], baseUrl: origin }],
    uptimeKumaInstances: [{ ...options.uptimeKumaInstances[0], baseUrl: origin }],
    jiraSites: [{ ...options.jiraSites[0], siteUrl: origin }],
    posthogIntegrations: [{ ...options.posthogIntegrations[0], apiBaseUrl: origin }],
    mcpServers: [{ ...options.mcpServers?.[0], url: origin }, options.mcpServers?.[1]],
  })
  expect(options.grafanaInstances[0]?.grafanaUrl).toBe(url)
})
