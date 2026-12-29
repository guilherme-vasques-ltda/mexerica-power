/** A post a Bot is writing, as its owner may read it now. */
export type PostDraft = {
  id: string
  channelId: string
  text: string
  /** The whole text is here; the post itself is still to go out. */
  whole?: true
  /** Over: the post went out, or never will. */
  end?: 'posted' | 'dropped'
}

/** One reader of a run's drafts: given them, the events with what it has not had yet, if any. */
export function postDraftReader() {
  const sent = new Map<string, PostDraft>()

  return (drafts: ReadonlyMap<string, PostDraft> | undefined): string => {
    let events = ''

    for (const draft of drafts?.values() ?? []) {
      const had = sent.get(draft.id)

      if (had === draft) continue
      const { id, channelId, text, whole, end } = draft
      // A mask can change what was already sent: then the text goes again from its start.
      const from = had && text.startsWith(had.text) ? had.text.length : 0

      sent.set(id, draft)
      if (!end && had?.text === text && had.whole === whole) continue
      const fields = end ? { end } : { from, text: text.slice(from), ...(whole && { whole }) }

      events += `data: ${JSON.stringify({ type: 'post-draft', id, channelId, ...fields })}\n\n`
    }

    return events
  }
}
