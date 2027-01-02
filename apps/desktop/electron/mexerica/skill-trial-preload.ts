import { ipcRenderer } from 'electron'

import type { SkillLinkScope as SkillScope } from '../../shared/mexerica/skill-links.ts'
import type { TrialMark, TrialRef, TrialStart } from '../../shared/mexerica/skill-trial.ts'

/** A skill's test, asked of main, which holds the sign-in. */
export const skillTrialPreloadApi = {
  mexericaSkillTrialOffered: (teamId: string) =>
    ipcRenderer.invoke('mexerica:skillTrialOffered', teamId),
  mexericaSkillTrialOffer: (teamId: string, scope: SkillScope, name: string) =>
    ipcRenderer.invoke('mexerica:skillTrialOffer', teamId, scope, name),
  mexericaSkillTrialStart: (teamId: string, scope: SkillScope, start: TrialStart) =>
    ipcRenderer.invoke('mexerica:skillTrialStart', teamId, scope, start),
  mexericaSkillTrial: (teamId: string, scope: SkillScope, ref: TrialRef) =>
    ipcRenderer.invoke('mexerica:skillTrial', teamId, scope, ref),
  mexericaSkillTrialStop: (teamId: string, scope: SkillScope, ref: TrialRef) =>
    ipcRenderer.invoke('mexerica:skillTrialStop', teamId, scope, ref),
  mexericaSkillTrialResume: (teamId: string, scope: SkillScope, ref: TrialRef) =>
    ipcRenderer.invoke('mexerica:skillTrialResume', teamId, scope, ref),
  mexericaSkillTrialMark: (teamId: string, scope: SkillScope, mark: TrialMark) =>
    ipcRenderer.invoke('mexerica:skillTrialMark', teamId, scope, mark),
}
