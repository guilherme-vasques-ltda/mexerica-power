import {
  loadComposerDraft,
  storedDraftText,
  subscribeComposerDrafts,
} from '../../components/agent/panel/composerDrafts'

const bare = (text = '') => text.replaceAll(/\s/gu, '')

/**
 * Follows a text the composer just took: `kept` once its draft is on the disk, `held` once if the
 * draft only stays in memory. It stops when the text leaves the draft.
 */
export function followDraft(key: string, text: string, kept: () => void, held: () => void) {
  // The composer only changes spaces and line breaks.
  const wanted = bare(text)
  let told = false
  const stop = subscribeComposerDrafts(() => {
    if (bare(storedDraftText(key)).includes(wanted)) {
      stop()
      kept()
    } else if (bare(loadComposerDraft(key)?.text).includes(wanted)) {
      if (!told) held()
      told = true
    } else if (told) stop()
  })
}
