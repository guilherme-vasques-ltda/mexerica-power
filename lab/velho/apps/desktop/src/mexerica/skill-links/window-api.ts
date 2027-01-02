import type { SkillScope } from '../../../shared/types/plan-types.ts'
import type { LinkMode, SkillLink, SkillLinkResult } from './contract'

/** Skills linked to GitHub, in the Desktop window API. */
export type SkillLinksWindowApi = {
  mexericaSkillLinkCapabilities(teamId: string): Promise<boolean>
  mexericaSkillLinks(teamId: string, scope?: SkillScope): Promise<SkillLink[]>
  mexericaSkillLinkMode(
    teamId: string,
    name: string,
    mode: LinkMode,
    scope?: SkillScope,
  ): Promise<{ ok: true }>
  mexericaSkillLinkSkip(
    teamId: string,
    name: string,
    commit: string,
    scope?: SkillScope,
  ): Promise<{ ok: true }>
  mexericaSkillLinkLink(
    teamId: string,
    name: string,
    source: string,
    scope?: SkillScope,
  ): Promise<SkillLinkResult>
  mexericaSkillLinkUnlink(teamId: string, name: string, scope?: SkillScope): Promise<{ ok: true }>
}
