import { storageSpaces } from '../bot-storage/store'
import { deleteForever, trashFile } from '../bot-storage/trash'
import { prototypes } from '../prototypes/store'
import { writePrototype } from '../prototypes/write'
import { dropEmptySpaces } from '../team-data/storage-data'

import { linkedPageFiles } from './delete'

import type { BotStorageContext } from '../bot-storage/files'

export async function markAccountPages(userId: string) {
  const lines = await prototypes()
    .find({ userId }, { projection: { _id: 1 } })
    .toArray()

  for (const { _id } of lines)
    await writePrototype(_id, async (verify) => {
      await verify()
      await prototypes().updateOne(
        { _id, userId, erasingAccountSpaces: { $exists: false } },
        { $set: { erasingAccountSpaces: [] } },
      )
    })

  return lines.map(({ _id }) => _id)
}

export async function eraseAccountPageFiles(
  userId: string,
  lines: string[],
  storage: () => BotStorageContext,
) {
  const key = (_id: string) => ({ _id, userId, erasingAccountSpaces: { $exists: true } })

  for (const _id of lines)
    await writePrototype(_id, async (verify) => {
      const line = await prototypes().findOne(key(_id))

      if (!line) return
      const files = await linkedPageFiles(line)

      if (!files.length) return
      const ctx = storage()

      await verify()
      await prototypes().updateOne(key(_id), {
        $addToSet: { erasingAccountSpaces: { $each: files.map(({ spaceId }) => spaceId) } },
      })
      for (const file of files) {
        await verify()
        await deleteForever(ctx, await trashFile(ctx, file))
      }
    })

  for (const _id of lines)
    await writePrototype(_id, async (verify) => {
      const line = await prototypes().findOne(key(_id))

      if (!line) return
      if ((await linkedPageFiles(line)).length)
        throw new Error('A page still has files in the Drive')
      const scope = {
        _id: { $in: line.erasingAccountSpaces ?? [] },
        teamId: line.teamId,
        kind: 'bot' as const,
        payerUserId: userId,
      }

      await verify()
      await dropEmptySpaces(scope)
      if (await storageSpaces().findOne(scope, { projection: { _id: 1 } }))
        throw new Error('A linked Bot space still holds files')
      await verify()
      await prototypes().deleteOne(key(_id))
    })

  if (await prototypes().findOne({ userId }, { projection: { _id: 1 } }))
    throw new Error('A page was saved during account erasure')
}
