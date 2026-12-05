import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { agentInstructions } from '@/models'

import { teamInstruction } from './catalog-team'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId()
const editor = new ObjectId()
const viewer = new ObjectId()
const short = new ObjectId()
const long = new ObjectId()
const personal = new ObjectId()
const now = new Date()
const instruction = (_id: ObjectId, content: string, scope: 'team' | 'personal' = 'team') => ({
  _id,
  teamId: team,
  scope,
  userId: scope === 'team' ? null : editor.toHexString(),
  title: `Rule ${_id.toHexString()}`,
  content,
  enabled: true,
  createdAt: now,
  updatedAt: now,
  createdBy: editor.toHexString(),
  updatedBy: editor.toHexString(),
})
const scopeOf = (user: ObjectId) => ({
  userId: user.toHexString(),
  teamId: team.toHexString(),
  sessionId: 'bot-1',
})

describe.skipIf(!mongoEnabled)("a team's instructions on the card, on a real database", () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: team,
      name: 'Lab',
      avatarUrl: '',
      ownerID: editor,
      contactEmails: [],
      members: [
        { userId: editor, role: 'EDITOR', joinedAt: now },
        { userId: viewer, role: 'VIEWER', joinedAt: now },
      ],
      createdAt: now,
      updatedAt: now,
    })
    await agentInstructions().insertMany([
      instruction(short, 'Answer in Portuguese.'),
      instruction(long, 'x'.repeat(501)),
      instruction(personal, 'Mine only.', 'personal'),
    ])
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: team })
    await agentInstructions().deleteMany({ teamId: team })
    await closeDb()
  })

  test('an editor reads the team instructions, never personal ones, and longer ones without text', async () => {
    const read = await teamInstruction.read(scopeOf(editor))

    expect(read).toEqual({
      instructions: [
        expect.objectContaining({
          instructionId: short.toHexString(),
          current: 'Answer in Portuguese.',
        }),
        expect.objectContaining({ instructionId: long.toHexString(), current: null }),
      ],
    })
  })

  test('one instruction resolves to its current text; a longer or personal one does not', async () => {
    expect(await teamInstruction.resolve(scopeOf(editor), short.toHexString())).toMatchObject({
      value: 'Answer in Portuguese.',
      botId: short.toHexString(),
    })
    expect(typeof (await teamInstruction.resolve(scopeOf(editor), long.toHexString()))).toBe(
      'string',
    )
    expect(typeof (await teamInstruction.resolve(scopeOf(editor), personal.toHexString()))).toBe(
      'string',
    )
  })

  test('a viewer or someone outside the team cannot change them', async () => {
    expect(typeof (await teamInstruction.read(scopeOf(viewer)))).toBe('string')
    expect(
      typeof (await teamInstruction.resolve(scopeOf(new ObjectId()), short.toHexString())),
    ).toBe('string')
  })
})
