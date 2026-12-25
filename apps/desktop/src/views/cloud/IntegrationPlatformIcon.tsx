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
  if (provider === 'linear') {
    return <LinearMark size={20} className="text-secondary" />
  }

  return <CloudLogo provider={provider} size={20} />
}
