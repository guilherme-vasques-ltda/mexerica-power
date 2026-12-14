// Mexerica Agenda (MEP-714): a person's tasks and every routine stay the
// person's. No schedule, automation, Berga delegation or Bot starts a Bot on
// them; only the owner's explicit action does. An item that does not say
// whom it is for, or what it is, counts as the person's.

export type AgendaAudience = 'person' | 'agent'

export type AgendaKind = 'task' | 'routine'

export type AgendaItem = { audience?: AgendaAudience; kind?: AgendaKind }

/** Who asks: the owner by hand, or something acting on its own. */
export type AgendaRequester = 'owner' | 'bot' | 'berga' | 'automation' | 'schedule'

export type AgendaVerdict = { allow: true } | { allow: false; reason: string }

const PERSONAL =
  'This item is the owner’s own task or a routine, so no Bot, automation or Berga starts work on it. The owner can hand it to a Bot.'

const isBotWork = (item: AgendaItem) => item.audience === 'agent' && item.kind === 'task'

export function mayStartBot(item: AgendaItem, by: AgendaRequester): AgendaVerdict {
  if (by === 'owner' || isBotWork(item)) return { allow: true }

  return { allow: false, reason: PERSONAL }
}

/** Turning an item into Bot work is the owner's call; handing it back is anyone's. */
export function assertMayChangeAudience(
  item: AgendaItem,
  to: AgendaAudience,
  by: AgendaRequester,
): void {
  if (to !== 'agent' || by === 'owner' || item.audience === 'agent') return
  throw new Error('Only the owner can hand a personal task or a routine to a Bot.')
}
