import type { SkillApprovalQueue, SkillPolicy, SkillProposal } from './contract'

/** New team skill approval on the Skills page, in the Desktop window API. */
export type SkillApprovalWindowApi = {
  mexericaSkillApprovalCapabilities(teamId: string): Promise<SkillPolicy[] | null>
  mexericaSkillApprovalQueue(teamId: string): Promise<SkillApprovalQueue>
  mexericaSkillProposals(teamId: string, sessionId: string): Promise<SkillProposal[]>
  mexericaSkillApprovalPolicy(teamId: string, policy: SkillPolicy): Promise<unknown>
  mexericaSkillRestore(
    teamId: string,
    name: string,
    base: number,
    revision: number,
  ): Promise<{ name: string; revision: string }>
  mexericaSkillApprovalDecide(
    teamId: string,
    decision: 'approve' | 'decline',
    name: string,
    revision: string,
  ): Promise<unknown>
}
