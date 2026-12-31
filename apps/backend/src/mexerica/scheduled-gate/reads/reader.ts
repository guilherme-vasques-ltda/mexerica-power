// Mexerica (MEP-1574, slice 7): the real reads behind the closed list of steps. Each one goes through
// a function the product already has for its area, so it keeps that area's own access rules:
// the conversation must be the owner's own in a team they belong to and readable under the same
// policy as the product (an outside chat is not), and Notes and Tasks answer only for the owner's
// own account and only while the area is on.
import { config } from '@/config'
import { agentMessages } from '@/lib/agent/db'
import { conversationAccess } from '@/lib/agent/db/access'
import { ownConversation } from '@/lib/agent/reminders'

import { personalAreaEnabled } from '../../area-preferences/store'
import { areaOn } from '../../personal-areas-tools/gate'
import { hasPersonalDate } from '../../personal-people/store'
import { services } from '../../personal-areas-tools/run-shared'

import type { Owner, PersonalArea } from '../../personal-areas-tools/gate'
import type { ReadsOwner, ReadsPort } from './steps'
import type { TaskStatus } from './types'

const personal = (owner: ReadsOwner) => ({
  ...owner,
  server: config.auth.publicBaseUrl,
})

const readable = async (who: Owner, area: PersonalArea) =>
  areaOn(who, area) && (await personalAreaEnabled(who, area).catch(() => false))

export const liveReadsPort: ReadsPort = {
  async peopleDate(owner, step, month, day) {
    const who = personal(owner)

    if (!config.mexericaGateReads.peopleDates || !(await readable(who, 'people'))) return null
    const found = await hasPersonalDate(who, step.label, step.personId, month, day)

    return (await readable(who, 'people')) ? found : null
  },
  async conversationNewMessages(owner, sessionId, since, until) {
    const conversation = await ownConversation(owner.userId, sessionId, owner.teamId)

    if (!conversation || conversationAccess(conversation, owner.userId) !== 'owner') return null

    return agentMessages().countDocuments({
      sessionId,
      role: 'user',
      'metadata.sender.type': { $nin: ['system', 'agent'] },
      createdAt: { $gt: since, $lte: until },
    })
  },
  async notesChanged(owner, since, category) {
    const who = personal(owner)

    if (!(await readable(who, 'notes'))) return null
    const notes = await services().notes.list(who)

    if (!(await readable(who, 'notes'))) return null

    return notes.filter(
      (note) =>
        new Date(note.updatedAt).getTime() > since.getTime() &&
        (category === undefined || note.category === category),
    ).length
  },
  async taskStatus(owner, taskId): Promise<TaskStatus | null> {
    const who = personal(owner)

    if (!(await readable(who, 'tasks'))) return null
    const item = (await services().tasks.snapshot(who)).items.find((row) => row.id === taskId)

    if (!(await readable(who, 'tasks'))) return null
    if (!item) return 'missing'
    if (item.archivedAt) return 'archived'

    return item.completedAt ? 'completed' : 'open'
  },
}
