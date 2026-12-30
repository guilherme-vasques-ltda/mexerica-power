import { ObjectId } from 'mongodb'

import { config } from '@/config'

import { notFound } from './brief-digest'
import { briefSignals, readPreferences } from './brief-store'

import type { BriefWords } from './brief-copy'
import type { BriefAgendaChange } from './brief-policy'
import type { BriefScope, BriefSignal } from './brief-store'
import type { BergaBriefItem, BriefAgendaDraft, BriefDeps } from './brief-types'

type Meeting = BriefSignal & { startsAt: Date; connectedAccountId: string }

function canPrepare(signal: BriefSignal): signal is Meeting {
  return (
    config.mexericaBergaMeetingAgenda &&
    signal.source === 'calendar' &&
    signal.kind === 'meeting' &&
    Boolean(signal.startsAt && signal.connectedAccountId)
  )
}

// The id belongs to this purpose and announced time, across both alert phases and their triggers.
// receivedAt marks a newly announced start even if a reschedule returns to the old clock time.
const versionOf = (signal: Meeting) =>
  `s.${String(signal._id)}.agenda.${signal.startsAt.getTime()}.${signal.receivedAt.getTime()}.${signal.consentRevision}`

const currentAgenda = (signal: Meeting) =>
  signal.agenda?.version === versionOf(signal) ? signal.agenda : undefined

export function agendaOffer(
  signal: BriefSignal,
  words: BriefWords,
): BergaBriefItem['meetingAgenda'] {
  if (!canPrepare(signal)) return undefined
  const ready = Boolean(currentAgenda(signal))

  return { id: versionOf(signal), ready, label: words.say(ready ? 'agendaOpen' : 'agendaPrepare') }
}

export async function actOnMeetingAgenda(
  scope: BriefScope,
  change: BriefAgendaChange,
  { now, deps, words }: { now: Date; deps: BriefDeps; words: BriefWords },
): Promise<BriefAgendaDraft> {
  const filter = { ...scope, _id: new ObjectId(change.id.split('.')[1]), expiresAt: { $gt: now } }
  const live = async () => {
    const { preferences, revisions } = await readPreferences(scope)
    const signal = preferences.calendar && (await briefSignals().findOne(filter))

    if (
      !signal ||
      !canPrepare(signal) ||
      signal.consentRevision !== revisions.calendar ||
      versionOf(signal) !== change.id ||
      (await deps.trigger(signal, scope))?.status !== 'ok'
    )
      throw notFound()

    return { signal, preferences }
  }
  const { signal } = await live()
  const occurrence = {
    ...filter,
    kind: signal.kind,
    startsAt: signal.startsAt,
    receivedAt: signal.receivedAt,
    consentRevision: signal.consentRevision,
  }
  const agenda = currentAgenda(signal)

  if (change.intent === 'prepare' && !agenda) {
    if (signal.startsAt <= now) throw notFound()
    const prep = await deps.meetingPrep?.(scope)

    await briefSignals().updateOne(
      { ...occurrence, 'agenda.version': { $ne: change.id } },
      {
        $set: {
          agenda: {
            version: change.id,
            revision: 1,
            body: (prep?.bullets ?? []).map((bullet) => `• ${bullet}`).join('\n'),
          },
        },
      },
    )
  } else if (change.intent === 'save' && agenda) {
    await briefSignals().updateOne(
      { ...occurrence, 'agenda.version': change.id, 'agenda.revision': change.revision },
      { $set: { 'agenda.body': change.body }, $inc: { 'agenda.revision': 1 } },
    )
  }

  // A concurrent calendar update, cancellation or revocation may have invalidated the draft.
  const current = await live()
  const result = currentAgenda(current.signal)

  if (!result) throw notFound()

  return {
    id: change.id,
    title: words.say('agendaTitle'),
    estimate: words.say('agendaEstimate', {
      time: words.dateTime(signal.startsAt, current.preferences.timeZone),
    }),
    body: result.body,
    revision: result.revision,
    ...(change.intent === 'save' && result.body !== change.body
      ? { conflict: words.say('agendaConflict') }
      : {}),
  }
}
