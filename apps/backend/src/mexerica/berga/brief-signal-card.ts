// Turns one stored signal into its card, asking its source again and adding what the person said.
import { agendaOffer } from './brief-agenda'
import { gitDraft, mailDraft, meetingDraft } from './brief-cards'
import { answersFor } from './brief-learning'

import type { BriefWords } from './brief-copy'
import type { BriefPreferences, BriefSource } from './brief-policy'
import type { BriefScope, BriefSignal } from './brief-store'
import type { BriefDeps, Draft, Listed } from './brief-types'

/** One signal's card, read again from its source; null when the source no longer vouches. */
type Reading = {
  scope: BriefScope
  preferences: BriefPreferences
  revisions: Record<BriefSource, number>
  deps: BriefDeps
  now: Date
  words: BriefWords
}

export async function signalDraft(
  signal: BriefSignal,
  { scope, preferences, revisions, deps, now, words }: Reading,
): Promise<Listed | null> {
  // Consent is checked again: a source turned off shows nothing, even before its cleanup,
  // and a card written before the last revocation of its source never shows again.
  if (!preferences[signal.source] || signal.consentRevision !== revisions[signal.source])
    return null
  let draft: Draft | null
  let filter: string | undefined
  let meetingAgenda: Draft['meetingAgenda']

  if (signal.source === 'git') {
    const resource = await deps.gitResource(signal, scope)

    draft = resource && gitDraft(signal, resource, words)
  } else {
    const check = await deps.trigger(signal, scope)

    filter = check?.filter

    if (check && signal.source === 'calendar') {
      const agenda = check.status === 'ok' ? agendaOffer(signal, words) : undefined
      const prep =
        signal.kind === 'meeting' && signal.startsAt && !agenda?.ready && deps.meetingPrep
          ? await deps.meetingPrep(scope).catch(() => undefined)
          : undefined

      draft = meetingDraft(signal, check, preferences, now, words, prep)
      if (draft) meetingAgenda = agenda
    } else {
      draft = check && mailDraft(signal, check, words)
    }
  }
  if (!draft) return null

  return {
    ...draft,
    ...(meetingAgenda ? { meetingAgenda } : {}),
    ...(signal.sessionId ? { sessionId: signal.sessionId } : {}),
    dismissed: Boolean(signal.dismissedIds?.includes(draft.id)),
    ...(signal.answered?.id === draft.id ? { answered: signal.answered.answer } : {}),
    ...(answersFor(draft.kind).length > 0 && {
      ruleKey: filter ? `${draft.kind}:${String(signal.triggerId)}:${filter}` : draft.kind,
      // New mail is a new notice; the alerts of one meeting or pull request are the same one.
      subject: draft.kind === 'mail' ? draft.id : String(signal._id),
    }),
  }
}
