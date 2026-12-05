import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

const ID = new ObjectId()
let email = 'ana@gmail.com'

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve({ _id: ID, email, name: 'Ana', createdAt: new Date() }),
    }),
  }),
})

const { getNuphosUserForCredential } = await import('@/lib/identity/auth')

test('an account on a temporary address stops authenticating, whatever session it holds', async () => {
  email = 'ana@mailinator.com'
  expect(await getNuphosUserForCredential(ID.toHexString(), new Date())).toBeNull()
})

test.each(['ana@gmail.com', 'ana@outlook.com', 'ana@hotmail.com'])(
  'a personal address (%s) keeps authenticating',
  async (personal) => {
    email = personal
    expect(await getNuphosUserForCredential(ID.toHexString(), new Date())).toMatchObject({
      email: personal,
    })
  },
)
