// "Review in Skills" from a conversation: the Skills page opens on the approval queue, at the
// skill and version compared there, once. An event reaches a page that is already open.
export type AskedSkill = { name: string; revision: string }

export const SKILL_APPROVAL_ASKED = 'mexerica:skill-approval-asked'

let asked: AskedSkill | undefined

export function askSkillApproval(skill: AskedSkill) {
  asked = skill
  window.dispatchEvent(new Event(SKILL_APPROVAL_ASKED))
}

export function askedSkillApproval(): AskedSkill | undefined {
  const skill = asked

  // React may run the first render twice; both must read the same answer.
  if (skill !== undefined)
    queueMicrotask(() => {
      if (asked === skill) asked = undefined
    })

  return skill
}
