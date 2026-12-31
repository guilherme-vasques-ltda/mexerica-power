// Where the person is inside a project (MEP-1974), read from the address under Projects:
// <project> is its Bot's chat, <project>/work its Trabalhos, <project>/work/<conversation> one of
// them, and <project>/groups the groups page. Its settings are <project>/settings,
// <project>/context[/wiki|/rules[/<rule>]], <project>/library and <project>/members.
import type { ProjectVisibility } from '../../projects/contract.ts'

export type ContextTab = 'overview' | 'wiki' | 'rules'

export type ProjectPlace =
  { screen: 'chat' } | { screen: 'work'; sessionId?: string } | SettingsPlace

/** A page of the project's settings. */
export type SettingsPlace =
  | { screen: 'settings' }
  | { screen: 'context'; tab: ContextTab; ruleId?: string }
  | { screen: 'library' }
  | { screen: 'members' }

export const isSettingsPlace = (place: ProjectPlace): place is SettingsPlace =>
  place.screen !== 'chat' && place.screen !== 'work'

const SEGMENT = /^[\w.:-]{1,128}$/u

/** The place an address names; undefined for the groups page and for a group of its own. */
export function projectPlaceOf(filter: string | undefined): ProjectPlace | undefined {
  const [, screen, detail, item] = (filter ?? '').split('/')

  if (!screen) return { screen: 'chat' }
  if (screen === 'work')
    return { screen, ...(detail && SEGMENT.test(detail) ? { sessionId: detail } : {}) }
  if (screen === 'settings' || screen === 'library' || screen === 'members') return { screen }
  if (screen !== 'context') return undefined
  if (detail === 'rules')
    return { screen, tab: 'rules', ...(item && SEGMENT.test(item) ? { ruleId: item } : {}) }

  return { screen, tab: detail === 'wiki' ? 'wiki' : 'overview' }
}

export function projectPlaceFilter(projectId: string, place: ProjectPlace): string {
  if (place.screen === 'chat') return projectId
  if (place.screen === 'work')
    return [projectId, 'work', ...(place.sessionId ? [place.sessionId] : [])].join('/')
  if (place.screen !== 'context') return `${projectId}/${place.screen}`
  const tab = place.tab === 'overview' ? [] : [place.tab]

  return [projectId, 'context', ...tab, ...(place.ruleId ? [place.ruleId] : [])].join('/')
}

export const projectGroupsFilter = (projectId: string) => `${projectId}/groups`

/** Only a private project opens on its Bot, for the person who made it. */
export function ownsProjectBot(
  project: { visibility: ProjectVisibility; createdBy: string },
  userId: string | undefined,
  hasBot: boolean,
) {
  return (
    hasBot && Boolean(userId) && project.visibility === 'private' && project.createdBy === userId
  )
}

/**
 * The place, once its Trabalho is known to be this project's. An address kept from before, or from
 * another project, names a chat that is not: its list shows instead, and that chat is never opened.
 */
export function placeWithin(place: ProjectPlace, tasks: { sessionId?: string }[]): ProjectPlace {
  if (place.screen !== 'work' || !place.sessionId) return place

  return tasks.some((task) => task.sessionId === place.sessionId) ? place : { screen: 'work' }
}
