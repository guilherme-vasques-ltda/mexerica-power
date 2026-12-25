import { CloudLogo } from '../../components/CloudLogo'
import { DatabaseEngineGlyph } from '../../components/DatabaseEngineIcon'
import { GithubMark } from '../../components/GithubMark'
import { LinearMark } from '../../components/LinearMark'

import type { IntegrationPlatformRow } from './team-home-bind'

export function IntegrationPlatformIcon({
  provider,
}: {
  provider: IntegrationPlatformRow['provider']
}) {
  if (provider === 'mongodb') {
    return <DatabaseEngineGlyph engine="mongodb" className="h-5 w-5" />
  }
  if (provider === 'github') {
    return <GithubMark size={20} className="text-secondary" />
  }
  if (provider === 'gitlab') {
    return <CloudLogo provider="gitlab" size={20} />
  }
  if (provider === 'linear') {
    return <LinearMark size={20} className="text-secondary" />
  }
  if (provider === 'jira') {
    return <CloudLogo provider="jira" size={20} />
  }
  if (provider === 'sentry') {
    return <CloudLogo provider="sentry" size={20} />
  }
  if (provider === 'plaud') {
    return <CloudLogo provider="plaud" size={20} />
  }
  if (provider === 'asana') {
    return <CloudLogo provider="asana" size={20} />
  }
  if (provider === 'slack') {
    return <CloudLogo provider="slack" size={20} />
  }
  if (provider === 'lark') {
    return <CloudLogo provider="lark" size={20} />
  }
  if (provider === 'grafana') {
    return <CloudLogo provider="grafana" size={20} />
  }

  return <CloudLogo provider={provider} size={20} />
}
