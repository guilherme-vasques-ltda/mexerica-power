import { ipcRenderer } from 'electron'

import type { LinkMode } from '../../src/mexerica/skill-links/contract'
import type { SkillPackScope as SkillScope } from '../../src/mexerica/skill-packs/contract'

/** Skills linked to GitHub, asked of main, which holds the sign-in. */
export const skillLinksPreloadApi = {
  mexericaSkillLinkCapabilities: (teamId: string) =>
    ipcRenderer.invoke('mexerica:skillLinkCapabilities', teamId),
  mexericaSkillLinks: (teamId: string, scope?: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillLinks', teamId, scope),
  mexericaSkillLinkMode: (teamId: string, name: string, mode: LinkMode, scope?: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillLinkMode', teamId, name, mode, scope),
  mexericaSkillLinkSkip: (teamId: string, name: string, commit: string, scope?: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillLinkSkip', teamId, name, commit, scope),
  mexericaSkillLinkLink: (teamId: string, name: string, source: string, scope?: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillLinkLink', teamId, name, source, scope),
  mexericaSkillLinkUnlink: (teamId: string, name: string, scope?: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillLinkUnlink', teamId, name, scope),
}
