// Where the person is inside a project (MEP-1974), read from the address under Projects:
// <project> is its Bot's chat, <project>/work its Trabalhos, <project>/work/<conversation> one of
// them, <project>/context[/wiki|/rules[/<rule>]] its context, and <project>/groups the groups page.
export type ContextTab = 'overview' | 'wiki' | 'rules'

export type ProjectPlace =
  | { screen: 'chat' }
  | { screen: 'work'; sessionId?: string }
  | { screen: 'context'; tab: ContextTab; ruleId?: string }

const SEGMENT = /^[\w.:-]{1,128}$/u

/** The place an address names; undefined for the groups page and for a group of its own. */
export function projectPlaceOf(filter: string | undefined): ProjectPlace | undefined {
  const [, screen, detail, item] = (filter ?? '').split('/')

  if (!screen) return { screen: 'chat' }
  if (screen === 'work')
    return { screen, ...(detail && SEGMENT.test(detail) ? { sessionId: detail } : {}) }
  if (screen !== 'context') return undefined
  if (detail === 'rules')
    return { screen, tab: 'rules', ...(item && SEGMENT.test(item) ? { ruleId: item } : {}) }

  return { screen, tab: detail === 'wiki' ? 'wiki' : 'overview' }
}

export function projectPlaceFilter(projectId: string, place: ProjectPlace): string {
  if (place.screen === 'chat') return projectId
  if (place.screen === 'work')
    return [projectId, 'work', ...(place.sessionId ? [place.sessionId] : [])].join('/')
  const tab = place.tab === 'overview' ? [] : [place.tab]

  return [projectId, 'context', ...tab, ...(place.ruleId ? [place.ruleId] : [])].join('/')
}

export const projectGroupsFilter = (projectId: string) => `${projectId}/groups`

/**
 * The place, once its Trabalho is known to be this project's. An address kept from before, or from
 * another project, names a chat that is not: its list shows instead, and that chat is never opened.
 */
export function placeWithin(place: ProjectPlace, tasks: { sessionId?: string }[]): ProjectPlace {
  if (place.screen !== 'work' || !place.sessionId) return place

  return tasks.some((task) => task.sessionId === place.sessionId) ? place : { screen: 'work' }
}

/** One step up: a rule to the rules, a Trabalho to the list, a list to the Bot's chat. */
export function placeAbove(place: ProjectPlace): ProjectPlace | undefined {
  if (place.screen === 'work') return place.sessionId ? { screen: 'work' } : { screen: 'chat' }
  if (place.screen === 'context')
    return place.ruleId ? { screen: 'context', tab: 'rules' } : { screen: 'chat' }

  return undefined
}
