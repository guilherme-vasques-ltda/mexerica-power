// Mexerica (MEP-781): the one write that puts a missed or dropped run in a Trigger's history.
// Whether the occurrence is new, already kept or too old to keep, its entry, its arrival and
// the `missedRunAt` marker are decided on the stored Trigger in a single update, so no other
// write (a sweep, a success, another replica) can land between the decision and the change.
import { ObjectId } from 'mongodb'

import { MAX_RUN_ANOMALIES, droppedFireAnomaly, scheduledAnomalyId } from './trigger-run-anomalies'

import type { AgentTrigger, TriggerRunAnomaly, TriggerRunAnomalyReason } from './trigger-db-types'
import type { DroppedFire } from './trigger-run-anomalies'
import type { Collection, Filter } from 'mongodb'

type Entry = TriggerRunAnomaly
type Triggers = Pick<Collection<AgentTrigger>, 'findOne' | 'findOneAndUpdate'>

/** The history's order, oldest first: by due time, then id, so equal times never tie. */
const later = (a: Pick<Entry, 'at' | 'id'>, b: Pick<Entry, 'at' | 'id'>) =>
  a.at.getTime() > b.at.getTime() || (a.at.getTime() === b.at.getTime() && a.id > b.id)

/**
 * What the write did with `entry`, read from the Trigger as it was just before it: `added` it,
 * found it `kept` already, or left it out as `too-old` for a full history (and with it the
 * marker and the alert). Mirrors the pipeline's `__kept` and `__later` below.
 */
export function anomalyOutcome(
  before: Pick<AgentTrigger, 'runAnomalies'>,
  entry: Pick<Entry, 'at' | 'id'>,
): 'added' | 'kept' | 'too-old' {
  const list = before.runAnomalies ?? []

  if (list.some((anomaly) => anomaly.id === entry.id)) return 'kept'

  return list.filter((anomaly) => later(anomaly, entry)).length < MAX_RUN_ANOMALIES
    ? 'added'
    : 'too-old'
}

const LIST = { $ifNull: ['$runAnomalies', []] }

const losses = (list: unknown) => ({
  $filter: { input: list, as: 'a', cond: { $ne: ['$$a.reason', 'timed-out'] } },
})

/** Every time an entry of `list` is linked to: when it was due and when its fire arrived. */
const linkTimes = (list: unknown) => ({
  $concatArrays: [
    { $map: { input: losses(list), as: 'a', in: '$$a.at' } },
    {
      $map: {
        input: {
          $filter: { input: losses(list), as: 'a', cond: { $gt: ['$$a.firedAt', null] } },
        },
        as: 'a',
        in: '$$a.firedAt',
      },
    },
  ],
})
const names = (marker: string, list: unknown) => ({
  $and: [{ $gt: [marker, null] }, { $in: [marker, linkTimes(list)] }],
})

/** The kept entry gains its fire's arrival once and, when cut off, that stronger reason. */
const updatedKept = (entry: Entry) => ({
  $map: {
    input: '$__list',
    as: 'a',
    in: {
      $cond: [
        { $eq: ['$$a.id', entry.id] },
        {
          $mergeObjects: [
            '$$a',
            entry.firedAt ? { firedAt: { $ifNull: ['$$a.firedAt', entry.firedAt] } } : {},
            entry.reason !== 'did-not-run' ? { reason: entry.reason } : {},
          ],
        },
        '$$a',
      ],
    },
  },
})
const withNew = (entry: Entry) => ({
  $slice: [
    {
      $sortArray: {
        input: { $concatArrays: ['$__list', [{ $literal: entry }]] },
        sortBy: { at: 1, id: 1 },
      },
    },
    -MAX_RUN_ANOMALIES,
  ],
})

/**
 * Adds `entry` to the history of the Trigger `filter` matches, or links it to the one kept for
 * the same occurrence, and returns that Trigger as it was before (see anomalyOutcome).
 *
 * - Only an entry the history keeps moves `missedRunAt`, to `markerAt` if later: one too old for
 *   a full history writes nothing, so no marker stands for a loss nobody can see.
 * - A marker that named an entry this pushed out moves to the newest time the history still
 *   names: the outage it stands for goes on, and the Agenda never reads it as a legacy loss.
 *   A marker that named no entry (one from before the history) is left as it was.
 * - A Trigger that is not cron has no history, only the marker, as before.
 */
export function writeRunAnomaly(
  triggers: Pick<Collection<AgentTrigger>, 'findOneAndUpdate'>,
  filter: Filter<AgentTrigger>,
  entry: Entry,
  markerAt: Date,
  projection?: Record<string, 1>,
) {
  const timedOut = entry.reason === 'timed-out'

  return triggers.findOneAndUpdate(
    filter,
    [
      {
        $set: {
          __list: LIST,
          __history: timedOut ? true : { $eq: ['$triggerType', 'cron'] },
        },
      },
      {
        $set: {
          __kept: { $in: [entry.id, { $map: { input: '$__list', as: 'a', in: '$$a.id' } }] },
          __linked: names('$missedRunAt', '$__list'),
          __later: {
            $size: {
              $filter: {
                input: '$__list',
                as: 'a',
                cond: {
                  $or: [
                    { $gt: ['$$a.at', entry.at] },
                    { $and: [{ $eq: ['$$a.at', entry.at] }, { $gt: ['$$a.id', entry.id] }] },
                  ],
                },
              },
            },
          },
        },
      },
      {
        $set: {
          __add: {
            $and: ['$__history', { $not: ['$__kept'] }, { $lt: ['$__later', MAX_RUN_ANOMALIES] }],
          },
        },
      },
      {
        $set: {
          runAnomalies: {
            $cond: [
              { $and: ['$__history', '$__kept'] },
              updatedKept(entry),
              { $cond: ['$__add', withNew(entry), '$runAnomalies'] },
            ],
          },
          missedRunAt: timedOut
            ? '$missedRunAt'
            : {
                $cond: [
                  '$__history',
                  { $cond: ['$__add', { $max: ['$missedRunAt', markerAt] }, '$missedRunAt'] },
                  markerAt,
                ],
              },
        },
      },
      {
        $set: {
          missedRunAt: {
            $cond: [
              { $and: ['$__linked', { $not: [names('$missedRunAt', LIST)] }] },
              {
                $ifNull: [
                  {
                    $max: {
                      $map: {
                        input: losses(LIST),
                        as: 'a',
                        in: { $ifNull: ['$$a.firedAt', '$$a.at'] },
                      },
                    },
                  },
                  '$$REMOVE',
                ],
              },
              '$missedRunAt',
            ],
          },
        },
      },
      { $unset: ['__list', '__history', '__kept', '__linked', '__later', '__add'] },
    ],
    { returnDocument: 'before', ...(projection ? { projection } : {}) },
  )
}

/**
 * What a fire's run settles in the history, in one update: the sweep's "did not run" of the
 * fire's own slot (`dueAt`) goes; a cut-off there, earlier slots and Run now entries stay.
 * `startedAt` is when the run's fire arrived, not when this is written, so a late proof never
 * ends a loss recorded after it began. The outage marker:
 * - goes if it is no later than `startedAt`;
 * - if it named only the entry this drops, moves to the newest loss left that came after
 *   `startedAt` (by arrival, else due time, as when the history drops an entry), or goes if none;
 * - stays otherwise, a legacy marker that names no entry included.
 */
export function writeRunSettled(
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>,
  triggerId: string,
  startedAt: Date,
  dueAt?: Date,
) {
  const slot = dueAt ? scheduledAnomalyId(dueAt) : null

  return triggers.updateOne({ _id: new ObjectId(triggerId) }, [
    {
      $set: {
        __left: {
          $filter: {
            input: LIST,
            as: 'a',
            cond: {
              $not: [{ $and: [{ $eq: ['$$a.id', slot] }, { $eq: ['$$a.reason', 'did-not-run'] }] }],
            },
          },
        },
      },
    },
    {
      $set: {
        __orphan: {
          $and: [names('$missedRunAt', LIST), { $not: [names('$missedRunAt', '$__left')] }],
        },
        __next: {
          $max: {
            $filter: {
              input: {
                $map: {
                  input: losses('$__left'),
                  as: 'a',
                  in: { $ifNull: ['$$a.firedAt', '$$a.at'] },
                },
              },
              as: 't',
              cond: { $gt: ['$$t', startedAt] },
            },
          },
        },
      },
    },
    {
      $set: {
        runAnomalies: { $cond: [{ $isArray: '$runAnomalies' }, '$__left', '$$REMOVE'] },
        missedRunAt: {
          $cond: [
            { $lte: ['$missedRunAt', startedAt] },
            '$$REMOVE',
            { $cond: ['$__orphan', { $ifNull: ['$__next', '$$REMOVE'] }, '$missedRunAt'] },
          ],
        },
      },
    },
    { $unset: ['__left', '__orphan', '__next'] },
  ])
}

/**
 * Records a delivered fire that was dropped. The Trigger as it was before tells the caller
 * whether this opened an outage: a new entry the history keeps on a Trigger with no marker.
 * An occurrence already kept (by the sweep, another replica or a redelivery) only gains the
 * time its fire arrived and, if cut off after tools, that reason: it never alerts again.
 */
export async function recordDroppedFireOnce(
  triggers: Triggers,
  triggerId: string,
  fire: DroppedFire,
  reason: TriggerRunAnomalyReason,
): Promise<{ before: AgentTrigger | null; entry: Entry; opened: boolean }> {
  const _id = new ObjectId(triggerId)
  const legacy =
    fire.scheduled && !fire.dueAt
      ? await triggers.findOne(
          { _id },
          { projection: { cronExpression: 1, timeZone: 1, updatedAt: 1 } },
        )
      : null
  const entry = droppedFireAnomaly(fire, reason, legacy)
  const before = await writeRunAnomaly(triggers, { _id, enabled: true }, entry, fire.firedAt)
  const opened =
    reason !== 'timed-out' &&
    !!before &&
    !before.missedRunAt &&
    (before.triggerType !== 'cron' || anomalyOutcome(before, entry) === 'added')

  return { before, entry, opened }
}
