// An Inbox question snoozed, brought back, answered or withdrawn changes only its conversation's
// request lists. A post naming it (#6602) reads it again when that conversation is reported
// changed, so these lists count as a change too, as nested paths ("inputRequests.0.snoozedUntil").
const REQUEST_LISTS = '^(inputRequests|closedInputRequests|approvalCards)(\\.|$)'

/** The change stream clause that lets a request list change through. */
export const REQUEST_LIST_CHANGE = {
  $expr: {
    $gt: [
      {
        $size: {
          $filter: {
            input: {
              $concatArrays: [
                {
                  $map: {
                    input: {
                      $objectToArray: { $ifNull: ['$updateDescription.updatedFields', {}] },
                    },
                    in: '$$this.k',
                  },
                },
                { $ifNull: ['$updateDescription.removedFields', []] },
              ],
            },
            cond: { $regexMatch: { input: '$$this', regex: REQUEST_LISTS } },
          },
        },
      },
      0,
    ],
  },
}
