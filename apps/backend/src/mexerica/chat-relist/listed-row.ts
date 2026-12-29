// What a chat's row in the Chats list shows beside its activity, which alone brings the row to
// the first page a client polls: its name and face, and where it is filed. Nested paths count
// too ("memberSettledAt.<user>").
const SHOWN_IN_ROW =
  '^(title|avatar|avatarBackground|archivedAt|memberSettledAt|memberSnoozedUntil|memberSnoozeWoke|taskCompletion)(\\.|$)'

/**
 * `restored`: an archived chat came back, so a client's list may not have it at all.
 * `activity`: a turn ended or a post landed, which moves the row up and may leave it unread.
 */
export type ListedRow = 'changed' | 'restored' | 'activity'

const removed = { $ifNull: ['$updateDescription.removedFields', []] }

const shownFieldChanged = {
  $anyElementTrue: {
    $map: {
      input: {
        $concatArrays: [
          {
            $map: {
              input: { $objectToArray: { $ifNull: ['$updateDescription.updatedFields', {}] } },
              in: '$$this.k',
            },
          },
          removed,
        ],
      },
      in: { $regexMatch: { input: '$$this', regex: SHOWN_IN_ROW } },
    },
  },
}

// Written last, after the message it counts, so a list read from here on has both.
const activityMoved = { $gt: ['$updateDescription.updatedFields.activitySeq', null] }

/** The change stream field saying how a listed row changed; null when it did not. */
export const LISTED_ROW = {
  $cond: [
    { $in: ['archivedAt', removed] },
    'restored',
    { $cond: [shownFieldChanged, 'changed', { $cond: [activityMoved, 'activity', null] }] },
  ],
}

/** The change stream clause that lets such a change through. */
export const LISTED_ROW_CHANGE = { $expr: { $or: [shownFieldChanged, activityMoved] } }
