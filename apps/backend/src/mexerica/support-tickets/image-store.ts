// The screenshots sent with reports (MEP-991, stage 2), apart from the reports themselves so a
// list of tickets never carries them. Each one belongs to its report, person and team. They are
// written pending, gone a day later on their own, and kept only once their report was sent: a send
// cut short in between leaves nothing behind for long, and nothing pending is ever read.
import { Binary, ObjectId } from 'mongodb'

import { db } from '@/lib/db'

type ImageDoc = {
  _id: ObjectId
  reportId: ObjectId
  userId: string
  teamId: string
  index: number
  data: Binary
  createdAt: Date
  /** Set while the report is not confirmed sent: the TTL index removes the screenshot then. */
  purgeAt?: Date
}

const DAY_MS = 86_400_000

export const supportImages = () => db().collection<ImageDoc>('mexerica_support_ticket_images')

let indexed: Promise<unknown> | null = null

function ensureImageIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    supportImages().createIndex({ reportId: 1, index: 1 }, { unique: true }),
    supportImages().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    supportImages().createIndex({ userId: 1 }),
    supportImages().createIndex({ teamId: 1 }),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

const objectId = (id: string) =>
  ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null

/** The report a screenshot belongs to. */
type Owner = { _id: ObjectId; userId: string; teamId: string }

export const mongoImageMethods = {
  /** Writes a send's screenshots pending, in place of any a send cut short left. */
  async saveImages(report: Owner, images: Buffer[], now: Date): Promise<void> {
    if (images.length === 0) return
    await ensureImageIndexes()
    await supportImages().deleteMany({ reportId: report._id })
    await supportImages().insertMany(
      images.map((data, index) => ({
        _id: new ObjectId(),
        reportId: report._id,
        userId: report.userId,
        teamId: report.teamId,
        index,
        data: new Binary(data),
        createdAt: now,
        purgeAt: new Date(now.getTime() + DAY_MS),
      })),
    )
  },
  /** Keeps a sent report's screenshots for as long as the report. */
  async keepImages(id: string): Promise<void> {
    const _id = objectId(id)

    if (_id) await supportImages().updateMany({ reportId: _id }, { $unset: { purgeAt: '' } })
  },
  async dropImages(id: string): Promise<void> {
    const _id = objectId(id)

    if (_id) await supportImages().deleteMany({ reportId: _id })
  },
  async image(id: string, index: number): Promise<Buffer | null> {
    const _id = objectId(id)
    const doc = _id
      ? await supportImages().findOne({ reportId: _id, index, purgeAt: { $exists: false } })
      : null

    return doc ? Buffer.from(doc.data.buffer) : null
  },
}
