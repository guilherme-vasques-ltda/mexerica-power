import { useState } from 'react'

import { dropUnsavedText, readUnsavedText } from '../unsaved-text/kept.ts'
import { useKeepsUnsaved } from '../unsaved-text/useKeepsUnsaved.ts'

import { unsavedText } from './note-editing'

import type { NoteDraft } from './contract'
import type { Audience, Editing } from './note-editing'

type KeptNote = { draft: NoteDraft; audience: Audience; editing?: Editing }

/** The note being written, back where it was after the app closes. */
export function useNoteDraft(place: string[], privateNotes: boolean) {
  const key = JSON.stringify(['note', ...place])
  const [kept] = useState(() => readUnsavedText(key) as KeptNote | undefined)
  const [draft, setDraft] = useState<NoteDraft>(kept?.draft ?? { kind: 'decision', text: '' })
  const [editing, setEditing] = useState(kept?.editing)
  const [chosen, setAudience] = useState<Audience>(kept?.audience ?? 'me')
  // One written for the person alone never turns into the project's on its own.
  const audience: Audience =
    editing?.audience ?? (privateNotes || kept?.audience === 'me' ? chosen : 'project')
  const unsaved = unsavedText(draft, editing)

  useKeepsUnsaved(key, unsaved ? { draft, audience, editing } : null)

  return {
    draft,
    setDraft,
    editing,
    setEditing,
    audience,
    setAudience,
    unsaved,
    discard: () => dropUnsavedText(key),
  }
}
