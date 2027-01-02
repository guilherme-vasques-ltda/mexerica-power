import type { DiscoverPreview, DiscoverScope, DiscoverSkill } from './contract'

/** Discover on the Skills page, in the Desktop window API. */
export type SkillsDiscoverWindowApi = {
  mexericaSkillsDiscoverCapabilities(teamId: string): Promise<string[] | null>
  mexericaSkillsDiscoverSearch(
    teamId: string,
    query: string,
    category: string,
  ): Promise<DiscoverSkill[]>
  mexericaSkillsDiscoverPreview(
    teamId: string,
    id: string,
    scope?: DiscoverScope,
  ): Promise<DiscoverPreview>
}
