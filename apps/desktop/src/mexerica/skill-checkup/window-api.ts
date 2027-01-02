import type {
  AnalyzedSkill,
  PassageTarget,
  SkillPassages,
} from '../../../shared/mexerica/skill-checkup.ts'
import type { SkillScope } from '../../../shared/types/plan-types.ts'

/** Analyze all, in the Desktop window API. */
export type SkillCheckupWindowApi = {
  mexericaSkillCheckupOffered(teamId: string): Promise<boolean>
  mexericaSkillCheckup(teamId: string, scope: SkillScope): Promise<AnalyzedSkill[]>
  mexericaSkillPassages(
    teamId: string,
    scope: SkillScope,
    target: PassageTarget,
  ): Promise<SkillPassages>
  mexericaSkillRemovePassages(
    teamId: string,
    scope: SkillScope,
    target: PassageTarget & { digest: string },
  ): Promise<unknown>
  mexericaSkillDescribe(
    teamId: string,
    scope: SkillScope,
    name: string,
    description: string,
  ): Promise<unknown>
}
