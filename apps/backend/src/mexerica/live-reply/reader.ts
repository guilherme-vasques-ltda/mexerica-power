/** The post a Bot is writing, as its owner may read it now. */
export type PostDraft = {
  id: string
  channelId: string
  text: string
  /** Over: the post went out, or never will. */
  end?: 'posted' | 'dropped'
}

/** One reader of a run's draft: given the draft, the event with what it has not had yet, if any. */
export function postDraftReader() {
  let id: string | undefined
  let sent = ''

  return (draft: PostDraft | undefined): string | undefined => {
    if (!draft || (draft.end ? draft.id !== id : draft.id === id && draft.text === sent))
      return undefined
    const { channelId, end } = draft
    const event = (fields: object) =>
      `data: ${JSON.stringify({ type: 'post-draft', id: draft.id, channelId, ...fields })}\n\n`

    if (end) {
      id = undefined

      return event({ end })
    }
    // A mask can change what was already sent: then the text goes again from its start.
    const from = draft.id === id && draft.text.startsWith(sent) ? sent.length : 0

    id = draft.id
    sent = draft.text

    return event({ from, text: draft.text.slice(from) })
  }
}
