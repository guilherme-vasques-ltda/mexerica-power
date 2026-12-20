import { ipcRenderer } from 'electron'

import type { DiscoverScope } from '../../shared/mexerica/skills-discover.ts'

/** Discover on the Skills page, asked of main, which holds the sign-in. */
export const skillsDiscoverPreloadApi = {
  mexericaSkillsDiscoverCapabilities: (teamId: string) =>
    ipcRenderer.invoke('mexerica:skillsDiscoverCapabilities', teamId),
  mexericaSkillsDiscoverSearch: (teamId: string, query: string, category: string) =>
    ipcRenderer.invoke('mexerica:skillsDiscoverSearch', teamId, query, category),
  mexericaSkillsDiscoverPreview: (teamId: string, id: string, scope?: DiscoverScope) =>
    ipcRenderer.invoke('mexerica:skillsDiscoverPreview', teamId, id, scope),
}
