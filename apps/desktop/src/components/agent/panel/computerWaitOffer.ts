// Mexerica (MEP-796): a send refused mid-way because its computer is offline. The server stored
// nothing and offered to hold it; the message leaves the transcript and waits for the person.
import type { SendDraft } from './queuedAutoSend'
import type { ComputerWaitOffer } from '../../../mexerica/computer-wait/contract'
import type { Message, Tab } from './model'

const textOf = (message: Message) =>
  message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n\n')

/** The tab once its send was refused with the offer: idle, with the send kept aside. */
export function offeredComputerWait(
  tab: Tab,
  draft: SendDraft | undefined,
  ev: Record<string, unknown>,
): Tab {
  // Electron read it out of the 409 (agentHttpProductEvent); a malformed one is a plain refusal.
  const offer = ev.offer as ComputerWaitOffer | undefined
  const message = draft
    ? tab.messages.find((m) => m.id === draft.id)
    : tab.messages.findLast((m) => m.role === 'user')
  const idle = {
    ...tab,
    streaming: false,
    connected: false,
    streamId: null,
    streamStartedAt: null,
    phase: null,
  }

  if (offer?.maxWaitSeconds !== 86_400 || !message)
    return { ...idle, error: typeof ev.message === 'string' ? ev.message : null }
  const mentions = message.metadata?.mentions

  return {
    ...idle,
    error: null,
    messages: tab.messages.filter((m) => m.id !== message.id),
    computerWaitOffer: {
      text: draft?.text ?? textOf(message),
      filePaths: draft?.filePaths ?? [],
      ...(draft?.turnKind ? { turnKind: draft.turnKind } : {}),
      ...(mentions?.length ? { mentions } : {}),
      offer,
    },
  }
}
