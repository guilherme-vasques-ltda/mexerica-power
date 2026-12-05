// What an erasure leaves to someone else, written on its receipt (MEP-180).
/** What an erasure could not reach and who keeps it, kept on the receipt. */
export type ReceiptNote = { receiptNote: string }

export const isReceiptNote = (value: unknown): value is ReceiptNote =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<ReceiptNote>).receiptNote === 'string'

/** A team's or person's own buckets: what we wrote there is gone, the rest is theirs. */
export const ownBucketsNote = (buckets: unknown[]): ReceiptNote | undefined =>
  buckets.length
    ? {
        receiptNote:
          'Files Mexerica wrote to the own buckets were deleted. Older versions, copies and the buckets themselves stay with whoever owns them.',
      }
    : undefined
