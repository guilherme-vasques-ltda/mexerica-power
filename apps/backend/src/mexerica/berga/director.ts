// The Director mode's settings and status for one person in one team: read, change, wake now
// and restart its memory. Every change is logged with what it was before.
import { AppError } from '@/lib/errors'

import { directorOptions, validateDirectorOptions } from './director-options'
import { directorReadiness } from './director-autonomy'
import { localDay, MINUTE } from './brief-policy'
import { readPreferences } from './brief-store'
import { isStopPatch, parseDirectorPatch, patchFields, roleText, wakeText } from './director-policy'
import {
  appendDirectorLog,
  claimDirectorNow,
  countDiscardedModelWake,
  directorKey,
  directors,
  ensureDirector,
  finishDirectorWake,
  weekTokens,
} from './director-store'
import { defaultWakeDeps, runDirectorWake } from './director-wake'

import type { DirectorPatch, DirectorSettings } from './director-policy'
import type { DirectorDoc, DirectorLogDoc } from './director-store'
import type { WakeDeps } from './director-wake'
import type { Scope } from './proposal-store'

export type Via = DirectorLogDoc['via']

export async function directorView(doc: DirectorDoc, now: Date, includeChoices = true) {
  const { settings } = doc
  const day = localDay(now, (await readPreferences(doc)).preferences.timeZone)
  const today = (field: 'wakesToday' | 'modelWakesToday' | 'noticesToday') =>
    doc.day === day ? (doc[field] ?? 0) : 0
  const active = settings.mode !== 'off'

  return {
    revision: doc.revision,
    mode: settings.mode,
    ...(await directorReadiness(doc)),
    intervalMinutes: settings.intervalMinutes,
    dailyModelWakeLimit: settings.dailyModelWakeLimit,
    dailyNoticeLimit: settings.dailyNoticeLimit,
    ...(await directorOptions(doc, settings, includeChoices)),
    focus: settings.focus,
    offerOpenChat: settings.offerOpenChat,
    role: roleText(settings),
    roleIsDefault: settings.role === undefined,
    wakeMessage: wakeText(settings),
    wakeMessageIsDefault: settings.wakeMessage === undefined,
    compactionPercent: settings.compactionPercent,
    limitGuard: settings.limitGuard,
    status: {
      ...(active && doc.nextWakeAt ? { nextWakeAt: doc.nextWakeAt.toISOString() } : {}),
      ...(doc.lastWakeAt ? { lastWakeAt: doc.lastWakeAt.toISOString() } : {}),
      ...(doc.lastOutcome ? { lastOutcome: doc.lastOutcome } : {}),
      ...(doc.lastSkipReason ? { lastSkipReason: doc.lastSkipReason } : {}),
      wakesToday: today('wakesToday'),
      modelWakesToday: today('modelWakesToday'),
      noticesToday: today('noticesToday'),
      tokensThisWeek: await weekTokens(doc, now),
      seenCount: doc.seen?.length ?? 0,
      lessons: doc.lessons?.length ?? 0,
    },
  }
}

export async function readDirectorView(
  scope: Scope,
  now = new Date(),
  locale?: string,
  includeChoices = true,
) {
  return directorView(await ensureDirector(scope, now, locale), now, includeChoices)
}

const conflict = () =>
  new AppError(
    409,
    'berga_director_revision',
    'Director settings changed elsewhere. Refresh and try again.',
  )

const shown = (value: unknown) =>
  typeof value === 'string' ? value : JSON.stringify(value ?? null)

function describeChange(before: DirectorSettings, patch: DirectorPatch): string {
  return Object.entries(patch as Record<string, unknown>)
    .filter(([key, value]) => key !== 'revision' && value !== undefined)
    .map(([key, value]) => {
      if (key === 'decisionConnection') return 'decisionConnection: ' + (value ? 'on' : 'off')

      return `${key}: ${shown(before[key as keyof DirectorSettings])} → ${shown(value)}`
    })
    .join('\n')
    .slice(0, 9000)
}

/** Applies one change under its revision. Turning the Director off always wins. */
export async function updateDirectorSettings(scope: Scope, input: unknown, via: Via = 'window') {
  const now = new Date()
  const patch = parseDirectorPatch(input)

  await validateDirectorOptions(scope, patch, via)
  const current = await ensureDirector(scope, now, patch.locale)
  const { set, unset } = patchFields(patch)
  const stop = isStopPatch(patch)
  const interval = patch.intervalMinutes ?? current.settings.intervalMinutes
  const turningOn =
    current.settings.mode === 'off' && patch.mode !== undefined && patch.mode !== 'off'
  const reschedule = turningOn || patch.intervalMinutes !== undefined

  unset.push('wakeLeaseId')
  if (reschedule || current.wakeLeaseId)
    set.nextWakeAt = new Date(now.getTime() + interval * MINUTE)
  const updated = await directors().findOneAndUpdate(
    { ...directorKey(scope), ...(stop ? {} : { revision: patch.revision }) },
    {
      $set: { ...set, updatedAt: now },
      ...(unset.length ? { $unset: Object.fromEntries(unset.map((field) => [field, ''])) } : {}),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!updated) throw conflict()
  await appendDirectorLog(scope, {
    at: now,
    kind: 'settings',
    via,
    looked: 0,
    items: [],
    note: describeChange(current.settings, patch),
  })

  return directorView(updated, now, via === 'window')
}

/** Acordar agora / Varrer tarefas: one wake under the same lease as the scheduler's. */
export async function wakeDirectorNow(scope: Scope, input: { sweep: boolean }) {
  const now = new Date()
  const current = await ensureDirector(scope, now)

  if (current.settings.mode === 'off')
    throw new AppError(409, 'berga_director_off', 'Turn the Director mode on first.')
  const claim = await claimDirectorNow(scope, now)

  if (!claim) throw new AppError(409, 'berga_director_busy', 'The Director is already awake.')
  await completeWake(scope, claim, input.sweep, 'window', defaultWakeDeps)

  return directorView((await directors().findOne(directorKey(scope))) ?? claim.doc, new Date())
}

export async function completeWake(
  scope: Scope,
  claim: { doc: DirectorDoc; leaseId: string },
  sweep: boolean,
  via: Via,
  deps: WakeDeps,
): Promise<void> {
  // Only a person can request a recheck of an unchanged task.
  const output = await runDirectorWake(scope, claim.doc, { sweep: sweep && via === 'window' }, deps)

  if (!(await finishDirectorWake(scope, claim.leaseId, output))) {
    if (output.usedModel) await countDiscardedModelWake(scope, output.day)
    if (output.tokens)
      await appendDirectorLog(scope, {
        at: output.now,
        kind: 'wake',
        via,
        outcome: 'skipped',
        looked: 0,
        items: [],
        tokens: output.tokens,
        classificationCalls: output.classificationCalls,
        decisionChecks: output.decisionChecks,
      })

    return
  }
  if (!output.outcome && !output.skipReason) return
  await appendDirectorLog(scope, {
    at: output.now,
    kind: 'wake',
    via,
    ...(output.outcome ? { outcome: output.outcome } : { outcome: 'skipped' as const }),
    looked: output.looked,
    items: output.lines,
    ...(output.resumedId ? { resumedId: output.resumedId } : {}),
    ...(output.skipReason ? { note: output.skipReason } : {}),
    tokens: output.tokens,
    classificationCalls: output.classificationCalls,
    decisionChecks: output.decisionChecks,
  })
}

/** Reiniciar conversa: forgets what it saw and its last card; the log stays. */
export async function resetDirector(scope: Scope) {
  const now = new Date()

  await ensureDirector(scope, now)
  const updated = await directors().findOneAndUpdate(
    directorKey(scope),
    {
      $unset: {
        seen: '',
        summary: '',
        wakeLeaseId: '',
        deferred: '',
        lastSkipReason: '',
        lastOutcome: '',
      },
      $set: { wakeCount: 0, learnSince: now, updatedAt: now },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  await appendDirectorLog(scope, { at: now, kind: 'reset', via: 'window', looked: 0, items: [] })
  if (!updated) throw conflict()

  return directorView(updated, now)
}
