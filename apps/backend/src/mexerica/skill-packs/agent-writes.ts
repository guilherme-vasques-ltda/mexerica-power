// The skill store's writes, for the agent's skill tools (lib/agent/tools-team-skills.ts):
// each holds the skill as an edit on the Skills page does (stored-origins.ts). A
// save by the agent then never lands in the middle of a pack or GitHub update of
// that skill, which could delete the file it saved; while one runs the agent is
// told the skill is busy. With skill packs off these are the store's own calls.
import {
  deleteSkillByName as deleteStoredSkill,
  putSkillObjects as putStoredObjects,
} from '@/lib/agent/skill-store/service'

import { holdLocalSkillEdit } from './stored-origins'

type Store = {
  putSkillObjects: typeof putStoredObjects
  deleteSkillByName: typeof deleteStoredSkill
}

/** `store`'s writes, each holding its skill with `hold` from before it writes until it ends. */
export function heldSkillWrites(hold: typeof holdLocalSkillEdit, store: Store): Store {
  return {
    putSkillObjects: async (scope, writes, ...rest) => {
      await using _hold = await hold(scope, { key: writes[0]?.key })

      return await store.putSkillObjects(scope, writes, ...rest)
    },
    deleteSkillByName: async (scope, name, context) => {
      await using _hold = await hold(scope, { name })

      return await store.deleteSkillByName(scope, name, context)
    },
  }
}

export const { putSkillObjects, deleteSkillByName } = heldSkillWrites(holdLocalSkillEdit, {
  putSkillObjects: (...args) => putStoredObjects(...args),
  deleteSkillByName: (...args) => deleteStoredSkill(...args),
})
