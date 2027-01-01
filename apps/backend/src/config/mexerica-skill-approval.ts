import { bool, optionalList } from './env'

/** A team's policy for new team skills: allow, ask an administrator, or block. On unless set to false. */
export function mexericaSkillApprovalConfig() {
  return {
    enabled: bool('MEXERICA_SKILL_APPROVAL', true),
    // The proposal card in conversations, a pilot: team ids or `*`; nobody while empty.
    changeCardTeams: optionalList('MEXERICA_SKILL_CHANGE_CARD_TEAMS'),
  }
}
