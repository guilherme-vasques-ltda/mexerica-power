// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { urlForReader } from '@/lib/byos/redact-url'

import { getAgentCredentialOptions } from './credential-options'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

agent.get('/credential-options', async (c) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const options = await getAgentCredentialOptions(teamId, userId)
  const address = (url: string) => urlForReader(c, url)

  return c.json({
    ...options,
    gitlabBindings: options.gitlabBindings.map((item) => ({
      ...item,
      hostUrl: address(item.hostUrl),
    })),
    grafanaInstances: options.grafanaInstances.map((item) => ({
      ...item,
      grafanaUrl: address(item.grafanaUrl),
    })),
    sonarqubeIntegrations: options.sonarqubeIntegrations.map((item) => ({
      ...item,
      baseUrl: address(item.baseUrl),
    })),
    uptimeKumaInstances: options.uptimeKumaInstances.map((item) => ({
      ...item,
      baseUrl: address(item.baseUrl),
    })),
    jiraSites: options.jiraSites.map((item) => ({ ...item, siteUrl: address(item.siteUrl) })),
    posthogIntegrations: options.posthogIntegrations.map((item) => ({
      ...item,
      apiBaseUrl: address(item.apiBaseUrl),
    })),
    mcpServers: options.mcpServers?.map((item) =>
      item.url === undefined ? item : { ...item, url: address(item.url) },
    ),
  })
})
