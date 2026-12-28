// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BERGA_TOWER_PAGE } from '../../mexerica/berga/page.ts'
import { DEVICE_APPS_PAGE } from '../../mexerica/device-apps/page.ts'
import { MAIL_PAGE } from '../../mexerica/mail/page.ts'
import { MARKETPLACE_PAGE } from '../../mexerica/marketplace/page.ts'
import { PERSONAL_NOTES_PAGE } from '../../mexerica/personal-notes/contract.ts'
import { PERSONAL_PEOPLE_PAGE } from '../../mexerica/personal-people/contract.ts'
import { CAPY_CAPTAIN_PAGE } from '../../mexerica/bot-bridge/capy-page.ts'
import { RESOURCE_MONITOR_PAGE } from '../../mexerica/resource-monitor/contract.ts'
import { SHARED_TASKS_PAGE } from '../../mexerica/shared-tasks/contract.ts'
import { LINEAR_PAGE_KEY } from '../linearNav.ts'

import { linearPagePath } from './linearParse.ts'
import { pageLocation, pathSegment } from './sections.ts'

import type { NavigationSnapshot, PageLocation } from './types.ts'
import type { Scope } from '../../types'

export function teamPageLocation(
  navigation: NavigationSnapshot,
  scope: Extract<Scope, { kind: 'team' }>,
): PageLocation {
  const {
    active,
    grafanaInstance,
    dashboardTarget,
    traceDatasourceTarget,
    logDatasourceTarget,
    githubNav,
    repoProvider,
  } = navigation

  if (active === 'team.home') return pageLocation(`/teams/${pathSegment(scope.teamId)}/home`)
  if (active === 'team.agents') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/agents`)
  }
  if (active === 'team.new-tab') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/new`)
  }
  if (active === 'team.agent') {
    const base = `/teams/${pathSegment(scope.teamId)}/agent`

    if (!navigation.agentSessionId) return pageLocation(base)
    const artifact = navigation.agentArtifact
    const query = artifact
      ? `?${new URLSearchParams({
          artifact: artifact.artifactId,
          ...(artifact.version ? { version: String(artifact.version) } : {}),
        })}`
      : ''

    return pageLocation(`${base}/${pathSegment(navigation.agentSessionId)}${query}`)
  }
  if (active === 'team.observability') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/observability`)
  }
  if (
    active === 'observability.dashboards' ||
    active === 'observability.datasources' ||
    active === 'observability.alerts'
  ) {
    if (!grafanaInstance) {
      return pageLocation(`/teams/${pathSegment(scope.teamId)}/observability`)
    }
    const base = `/teams/${pathSegment(scope.teamId)}/observability/grafana/${pathSegment(grafanaInstance.id)}`

    if (active === 'observability.datasources') {
      if (traceDatasourceTarget) {
        return pageLocation(
          `${base}/datasources/${pathSegment(traceDatasourceTarget.uid)}/trace-explorer`,
        )
      }
      if (logDatasourceTarget) {
        return pageLocation(
          `${base}/datasources/${pathSegment(logDatasourceTarget.uid)}/log-explorer`,
        )
      }

      return pageLocation(`${base}/datasources`)
    }
    if (active === 'observability.alerts') {
      return pageLocation(`${base}/alerts`)
    }
    if (dashboardTarget) {
      return pageLocation(`${base}/dashboards/${pathSegment(dashboardTarget.uid)}`)
    }

    return pageLocation(`${base}/dashboards`)
  }
  if (active === 'team.repository') {
    const base = `/teams/${pathSegment(scope.teamId)}/repository`

    if (repoProvider === 'gitlab') {
      return pageLocation(`${base}/gitlab`)
    }
    if (githubNav.view === 'repos') {
      return pageLocation(
        `${base}/installations/${pathSegment(String(githubNav.installation.installationId))}`,
      )
    }
    if (githubNav.view === 'repo') {
      const [owner = '', repo = githubNav.repo.name] = githubNav.repo.fullName.split('/')
      const tabSegment = githubNav.tab === 'prs' ? 'pull-requests' : 'workflows'

      return pageLocation(
        `${base}/installations/${pathSegment(String(githubNav.installation.installationId))}/repos/${pathSegment(owner)}/${pathSegment(repo)}/${tabSegment}`,
        githubNav.tab === 'prs' ? { state: githubNav.prState } : undefined,
      )
    }
    if (githubNav.view === 'pull') {
      const [owner = '', repo = githubNav.repo.name] = githubNav.repo.fullName.split('/')

      return pageLocation(
        `${base}/installations/${pathSegment(String(githubNav.installation.installationId))}/repos/${pathSegment(owner)}/${pathSegment(repo)}/pull-requests/${pathSegment(String(githubNav.prNumber))}`,
        { state: githubNav.prState },
      )
    }

    return pageLocation(base)
  }
  if (active === LINEAR_PAGE_KEY) {
    return pageLocation(linearPagePath(scope.teamId, navigation.linearNav))
  }
  if (active === 'team.agent-memories') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/agent/memories`)
  }
  if (active === 'team.archived-chats') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/agent/archived`)
  }
  if (active === 'team.agent-skills') {
    const base = `/teams/${pathSegment(scope.teamId)}/agent/skills`
    const skillName = navigation.filter?.trim()

    return pageLocation(skillName ? `${base}/${pathSegment(skillName)}` : base)
  }
  if (active === 'team.architecture') {
    const base = `/teams/${pathSegment(scope.teamId)}/architecture`

    return pageLocation(
      navigation.architectureDetail
        ? `${base}/${pathSegment(navigation.architectureDetail.diagramId)}`
        : base,
      navigation.architectureDetail?.focus,
    )
  }
  if (active === 'team.designs') {
    const base = `/teams/${pathSegment(scope.teamId)}/designs`

    return pageLocation(
      navigation.designDetail ? `${base}/${pathSegment(navigation.designDetail.designId)}` : base,
      { approval: navigation.designDetail?.approval },
    )
  }
  if (active === 'team.dashboards') {
    const base = `/teams/${pathSegment(scope.teamId)}/dashboards`

    return pageLocation(
      navigation.nuphosDashboard
        ? `${base}/${pathSegment(navigation.nuphosDashboard.dashboardId)}`
        : base,
      navigation.nuphosDashboard?.viewRange,
    )
  }
  if (active === 'team.plans') {
    const base = `/teams/${pathSegment(scope.teamId)}/plans`
    // An exact plan number in the filter is how /plans/<n> deep links
    // arrive; serialize it back so copy-URL and restored tabs round-trip.
    const planNumber = /^#?(\d+)$/.exec(navigation.filter?.trim() ?? '')

    return pageLocation(planNumber ? `${base}/${planNumber[1]}` : base)
  }
  // A top-level path, not /agent/triggers: every page added under /agent/
  // must also be taught to AGENT_SUBPAGE_SEGMENTS below, and missing that
  // step reads the segment as a session id (it shipped that way for Skills
  // once). Plans is top-level for the same reason.
  if (active === 'team.triggers') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/inbox`)
  }
  if (active === 'team.inbox') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/inbox`)
  }
  if (active === 'team.audit') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/audit`)
  }
  if (active === 'team.drive' || active === 'team.documents' || active === 'team.wiki') {
    const base = `/teams/${pathSegment(scope.teamId)}/${active.slice(5)}`

    return pageLocation(navigation.filter ? `${base}/${pathSegment(navigation.filter)}` : base)
  }
  if (active === 'team.files') {
    const query = navigation.filter ? `?${new URLSearchParams({ path: navigation.filter })}` : ''

    return pageLocation(`/teams/${pathSegment(scope.teamId)}/files${query}`)
  }
  if (active === 'team.artifact') {
    // One tab per artifact, opened from its card in the chat; there is no list page.
    const base = `/teams/${pathSegment(scope.teamId)}/artifacts`

    return pageLocation(navigation.filter ? `${base}/${pathSegment(navigation.filter)}` : base)
  }
  if (active === 'team.terminal') {
    const base = `/teams/${pathSegment(scope.teamId)}/terminal`

    return pageLocation(navigation.filter ? `${base}/${pathSegment(navigation.filter)}` : base)
  }
  if (active === 'team.desktop') {
    const base = `/teams/${pathSegment(scope.teamId)}/desktop`
    const suffix = navigation.filter ? `/${pathSegment(navigation.filter)}` : ''

    return pageLocation(`${base}${suffix}`)
  }
  if (active === 'team.browser') {
    const query = navigation.browserUrl
      ? `?${new URLSearchParams({ url: navigation.browserUrl })}`
      : ''

    return pageLocation(`/teams/${pathSegment(scope.teamId)}/browser${query}`)
  }
  if (active === 'team.monitoring') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/monitoring`)
  }
  if (active === PERSONAL_PEOPLE_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/people`)
  if (active === MAIL_PAGE) return pageLocation(`/teams/${pathSegment(scope.teamId)}/mail`)
  if (active === PERSONAL_NOTES_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/notes`)
  if (active === CAPY_CAPTAIN_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/capy-captain`)
  if (active === RESOURCE_MONITOR_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/bot-resource-use`)
  if (active === BERGA_TOWER_PAGE) return pageLocation(`/teams/${pathSegment(scope.teamId)}/berga`)
  if (active === SHARED_TASKS_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/shared-tasks`)
  if (active === 'team.plugins') return pageLocation(`/teams/${pathSegment(scope.teamId)}/plugins`)
  if (active === DEVICE_APPS_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/device-apps`)
  if (active === MARKETPLACE_PAGE)
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/marketplace`)
  if (active === 'team.projects') {
    const base = `/teams/${pathSegment(scope.teamId)}/projects`

    return pageLocation(
      navigation.filter
        ? `${base}/${navigation.filter.split('/').map(pathSegment).join('/')}`
        : base,
    )
  }
  if (active === 'team.schedule') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/schedule`)
  }
  if (active === 'team.personalTasks') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/personal-tasks`)
  }
  if (active === 'team.members') {
    return pageLocation(`/teams/${pathSegment(scope.teamId)}/settings/members`)
  }
  if (navigation.connectorDetail) {
    return pageLocation(
      `/teams/${pathSegment(scope.teamId)}/connectors/${pathSegment(navigation.connectorDetail.provider)}/${pathSegment(navigation.connectorDetail.connectorId)}`,
    )
  }

  return pageLocation(`/teams/${pathSegment(scope.teamId)}/connectors`, {
    'add-modal-opened': navigation.addIntegrationOpen ? '1' : null,
  })
}
