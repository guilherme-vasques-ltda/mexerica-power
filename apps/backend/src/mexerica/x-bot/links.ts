// Which X account each Mexerica person linked, proven by their own sign-in to X. The bot answers a
// mention only when its author is the X account linked to the person who saved the post.
import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

export type XLink = { _id: string; xUserId: string; username: string; linkedAt: Date }

export type XLinkStore = {
  get(userId: string): Promise<XLink | null>
  /** False when that X account is already linked to another person. */
  save(link: XLink): Promise<boolean>
  remove(userId: string): Promise<void>
}

export const xLinks = () => db().collection<XLink>('mexerica_x_links')

let indexed: Promise<unknown> | null = null

function ready() {
  indexed ??= xLinks()
    .createIndex({ xUserId: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexed = null
      throw error
    })

  return indexed
}

export function mongoXLinkStore(): XLinkStore {
  return {
    get: (userId) => xLinks().findOne({ _id: userId }),
    async save(link) {
      await ready()
      try {
        await xLinks().replaceOne({ _id: link._id }, link, { upsert: true })

        return true
      } catch (error) {
        if (isDuplicateKey(error)) return false
        throw error
      }
    },
    async remove(userId) {
      await xLinks().deleteOne({ _id: userId })
    },
  }
}
