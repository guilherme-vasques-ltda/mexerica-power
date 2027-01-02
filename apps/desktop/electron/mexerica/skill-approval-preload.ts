import { ipcRenderer } from 'electron'

import type { SkillPolicy } from '../../shared/mexerica/skill-approval.ts'

/** New team skill approval on the Skills page, asked of main, which holds the sign-in. */
export const skillApprovalPreloadApi = {
  mexericaSkillApprovalCapabilities: (teamId: string) =>
    ipcRenderer.invoke('mexerica:skillApprovalCapabilities', teamId),
  mexericaSkillApprovalQueue: (teamId: string) =>
    ipcRenderer.invoke('mexerica:skillApprovalQueue', teamId),
  mexericaSkillProposals: (teamId: string, sessionId: string) =>
    ipcRenderer.invoke('mexerica:skillProposals', teamId, sessionId),
  mexericaSkillApprovalPolicy: (teamId: string, policy: SkillPolicy) =>
    ipcRenderer.invoke('mexerica:skillApprovalPolicy', teamId, policy),
  mexericaSkillRestore: (teamId: string, name: string, base: number, revision: number) =>
    ipcRenderer.invoke('mexerica:skillRestore', teamId, name, base, revision),
  mexericaSkillApprovalDecide: (
    teamId: string,
    decision: 'approve' | 'decline',
    name: string,
    revision: string,
  ) => ipcRenderer.invoke('mexerica:skillApprovalDecide', teamId, decision, name, revision),
}
