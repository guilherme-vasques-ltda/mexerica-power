// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ChannelAgent } from '../../api/channel-face'

/** A pause affects new choices but keeps the same label on requests already scheduled. */
export function groupQuestionAgentChoices(agents: ChannelAgent[]) {
  const members = agents.filter((choice) => !choice.externalLinkId && !choice.inactiveGuest)
  const eligible = members.filter((choice) => !choice.groupPause?.paused)

  function label(id: string) {
    const picked = members.find((choice) => choice.sessionId === id)

    if (!picked) return undefined
    const sameTitle = members.filter((choice) => choice.title === picked.title)

    if (sameTitle.length === 1) return picked.title
    const sameOwnerName = sameTitle.filter((choice) => choice.ownerName === picked.ownerName)
    const order = sameOwnerName.length > 1 ? String(sameOwnerName.indexOf(picked) + 1) : undefined

    return [picked.title, picked.ownerName, order].filter(Boolean).join(' · ')
  }

  return { eligible, label }
}
