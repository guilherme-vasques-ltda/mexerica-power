import type {
  SkillTrial,
  TrialMark,
  TrialOffer,
  TrialRef,
  TrialStart,
} from '../../../shared/mexerica/skill-trial.ts'
import type { SkillScope } from '../../../shared/types/plan-types.ts'

/** A skill's test, in the Desktop window API. */
export type SkillTrialWindowApi = {
  mexericaSkillTrialOffered(teamId: string): Promise<boolean>
  mexericaSkillTrialOffer(
    teamId: string,
    scope: SkillScope,
    name: string,
  ): Promise<TrialOffer | null>
  /** `id` names the request: sending it again never runs the test twice. */
  mexericaSkillTrialStart(teamId: string, scope: SkillScope, start: TrialStart): Promise<SkillTrial>
  mexericaSkillTrial(teamId: string, scope: SkillScope, ref: TrialRef): Promise<SkillTrial>
  mexericaSkillTrialStop(teamId: string, scope: SkillScope, ref: TrialRef): Promise<SkillTrial>
  mexericaSkillTrialResume(teamId: string, scope: SkillScope, ref: TrialRef): Promise<SkillTrial>
  mexericaSkillTrialMark(teamId: string, scope: SkillScope, mark: TrialMark): Promise<SkillTrial>
}
