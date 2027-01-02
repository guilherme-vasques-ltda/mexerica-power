import { ipcRenderer } from 'electron'

import type { PassageTarget } from '../../shared/mexerica/skill-checkup.ts'
import type { SkillLinkScope as SkillScope } from '../../shared/mexerica/skill-links.ts'

/** Analyze all, asked of main, which holds the sign-in. */
export const skillCheckupPreloadApi = {
  mexericaSkillCheckupOffered: (teamId: string) =>
    ipcRenderer.invoke('mexerica:skillCheckupOffered', teamId),
  mexericaSkillCheckup: (teamId: string, scope: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillCheckup', teamId, scope),
  mexericaSkillPassages: (teamId: string, scope: SkillScope, target: PassageTarget) =>
    ipcRenderer.invoke('mexerica:skillPassages', teamId, scope, target),
  mexericaSkillRemovePassages: (
    teamId: string,
    scope: SkillScope,
    target: PassageTarget & { digest: string },
  ) => ipcRenderer.invoke('mexerica:skillRemovePassages', teamId, scope, target),
  mexericaSkillDescribe: (teamId: string, scope: SkillScope, name: string, description: string) =>
    ipcRenderer.invoke('mexerica:skillDescribe', teamId, scope, name, description),
}
