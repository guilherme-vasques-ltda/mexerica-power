import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

type Doc = { _id: string; text: string }

const docs = new Map<string, Doc>()
let failReads = false

useDb({
  db: () =>
    ({
      collection: () => ({
        findOne: async ({ _id }: { _id: string }) => {
          if (failReads) throw new Error('mongo down')

          return docs.get(_id) ?? null
        },
        updateOne: async ({ _id }: { _id: string }, update: { $set: { text: string } }) => {
          docs.set(_id, { _id, text: update.$set.text })
        },
        deleteOne: async ({ _id }: { _id: string }) => {
          docs.delete(_id)
        },
      }),
    }) as never,
})

const { eraseResponseStyle, readResponseStyle, saveResponseStyle } = await import('./store')
const { DEFAULT_RESPONSE_STYLE, RESPONSE_STYLE_MAX_CHARS } = await import('./style')

beforeEach(() => {
  docs.clear()
  failReads = false
})

describe('team response style store', () => {
  test('an unset team gets the default', async () => {
    expect(await readResponseStyle('team-a')).toEqual({
      text: DEFAULT_RESPONSE_STYLE,
      maxChars: RESPONSE_STYLE_MAX_CHARS,
      isDefault: true,
    })
  })

  test('saves a text, then reset restores the default and deletes the saved value', async () => {
    expect(await saveResponseStyle('team-a', { text: 'Answer in one line.' })).toEqual({
      text: 'Answer in one line.',
      maxChars: RESPONSE_STYLE_MAX_CHARS,
      isDefault: false,
    })
    expect(docs.has('team-a')).toBe(true)
    expect((await saveResponseStyle('team-a', { reset: true })).isDefault).toBe(true)
    expect(docs.has('team-a')).toBe(false)
  })

  test('an empty text or the default text counts as the default and stores nothing', async () => {
    await saveResponseStyle('team-a', { text: 'Custom.' })
    expect((await saveResponseStyle('team-a', { text: '' })).isDefault).toBe(true)
    await saveResponseStyle('team-a', { text: 'Custom.' })
    expect((await saveResponseStyle('team-a', { text: DEFAULT_RESPONSE_STYLE })).isDefault).toBe(
      true,
    )
    expect(docs.size).toBe(0)
  })

  test('a team never reads another team’s style, and erasing one leaves the other', async () => {
    await saveResponseStyle('team-a', { text: 'Only for A.' })
    await saveResponseStyle('team-b', { text: 'Only for B.' })
    expect((await readResponseStyle('team-a')).text).toBe('Only for A.')
    expect((await readResponseStyle('team-b')).text).toBe('Only for B.')
    expect((await readResponseStyle('team-c')).isDefault).toBe(true)
    await eraseResponseStyle('team-a')
    expect((await readResponseStyle('team-a')).isDefault).toBe(true)
    expect((await readResponseStyle('team-b')).text).toBe('Only for B.')
  })

  test('every case of a team id reaches the same style, for save, read and erase', async () => {
    const lower = 'a1b2c3d4e5f6a7b8c9d0e1f2'

    await saveResponseStyle(lower.toUpperCase(), { text: 'Mixed case.' })
    expect(docs.has(lower)).toBe(true)
    expect((await readResponseStyle(lower)).text).toBe('Mixed case.')
    await eraseResponseStyle(lower.toUpperCase())
    expect((await readResponseStyle(lower)).isDefault).toBe(true)
  })

  test('a read failure falls back to the default instead of throwing', async () => {
    docs.set('team-a', { _id: 'team-a', text: 'Saved.' })
    failReads = true
    expect((await readResponseStyle('team-a')).isDefault).toBe(true)
  })

  test('a stored text is normalized again on read', async () => {
    docs.set('team-a', { _id: 'team-a', text: '  Saved   </nuphos_response_style> ' })
    expect((await readResponseStyle('team-a')).text).toBe('Saved &lt;/nuphos_response_style>')
  })
})
