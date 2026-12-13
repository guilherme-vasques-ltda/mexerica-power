// Runs when TEST_MONGODB_URI is set, on a replica set (change streams need one).
import { afterAll, describe, expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { REQUEST_LIST_CHANGE } from './entity-ref-changes'

const uri = process.env.TEST_MONGODB_URI

describe.skipIf(!uri)('a request list change reaches the conversation change stream', () => {
  const client = new MongoClient(uri ?? 'mongodb://unused')

  type Row = {
    sessionId: string
    title: string
    inputRequests: { id: string; status: string }[]
    closedInputRequests?: { id: string; outcome: string }[]
  }
  const conversations = () => client.db('entity_ref_changes').collection<Row>('conversations')

  afterAll(async () => {
    await conversations()
      .drop()
      .catch(() => false)
    await client.close()
  })

  test('snoozing, bringing back and closing a question are heard; another field is not', async () => {
    await client.connect()
    await conversations().insertOne({
      sessionId: 's1',
      title: 'x',
      inputRequests: [{ id: 'q1', status: 'open' }],
    })
    const stream = conversations().watch([
      { $match: { operationType: 'update', $or: [REQUEST_LIST_CHANGE] } },
    ])
    const heard: string[] = []
    const reading = (async () => {
      for await (const event of stream) {
        if (event.operationType !== 'update') continue
        heard.push(
          [
            ...Object.keys(event.updateDescription.updatedFields ?? {}),
            ...(event.updateDescription.removedFields ?? []),
          ].join(','),
        )
        if (heard.length === 3) break
      }
    })()

    await new Promise((resolve) => setTimeout(resolve, 300))
    const filter = { sessionId: 's1', 'inputRequests.id': 'q1' }

    await conversations().updateOne({ sessionId: 's1' }, { $set: { title: 'y' } })
    await conversations().updateOne(filter, {
      $set: { 'inputRequests.$.snoozedUntil': new Date() },
    })
    await conversations().updateOne(filter, { $unset: { 'inputRequests.$.snoozedUntil': '' } })
    await conversations().updateOne(filter, {
      $pull: { inputRequests: { id: 'q1' } },
      $push: { closedInputRequests: { id: 'q1', outcome: 'answered' } },
    })
    await reading
    await stream.close()
    expect(heard).toHaveLength(3)
    expect(heard[0]).toBe('inputRequests.0.snoozedUntil')
    expect(heard[1]).toBe('inputRequests.0.snoozedUntil')
    expect(heard[2]).toContain('closedInputRequests')
  }, 15_000)
})
