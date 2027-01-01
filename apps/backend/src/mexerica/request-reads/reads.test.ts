import { expect, spyOn, test } from 'bun:test'

import { readOnce, readPrepared, whilePreparing, withRequestReads } from './reads'

const counted = () => {
  let asked = 0

  return () => Promise.resolve(++asked)
}

test('one request asks once for each key, together or in turn', async () => {
  const read = counted()

  await withRequestReads(async () => {
    expect(await Promise.all([readOnce('a', read), readOnce('a', read)])).toEqual([1, 1])
    expect(await readOnce('a', read)).toBe(1)
    expect(await readOnce('b', read)).toBe(2)
  })
})

test('nothing passes from one request to another, nor is kept outside one', async () => {
  const read = counted()
  const [first, second] = await Promise.all([
    withRequestReads(() => readOnce('a', read)),
    withRequestReads(() => readOnce('a', read)),
  ])

  expect([first, second]).toEqual([1, 2])
  expect(await readOnce('a', read)).toBe(3)
  expect(await readOnce('a', read)).toBe(4)
})

test('after 2 s, what the request goes on to do reads again', async () => {
  const read = counted()
  const clock = spyOn(performance, 'now').mockReturnValue(0)

  try {
    await withRequestReads(async () => {
      await readOnce('a', read)
      clock.mockReturnValue(1_999)
      expect(await readOnce('a', read)).toBe(1)
      clock.mockReturnValue(2_000)
      expect(await readOnce('a', read)).toBe(2)
      expect(await readOnce('a', read)).toBe(3)
    })
  } finally {
    clock.mockRestore()
  }
})

test('a read that fails is asked again', async () => {
  let failing = true
  const read = async () => {
    if (failing) throw new Error('down')

    return 'up'
  }

  await withRequestReads(async () => {
    await expect(readOnce('a', read)).rejects.toThrow('down')
    failing = false
    expect(await readOnce('a', read)).toBe('up')
  })
})

test('what a request may change is asked once only while its tools are chosen', async () => {
  const read = counted()

  await withRequestReads(async () => {
    expect(await readPrepared('a', read)).toBe(1)
    expect(await readPrepared('a', read)).toBe(2)
    const call = await whilePreparing(async () => {
      expect(await Promise.all([readPrepared('a', read), readPrepared('a', read)])).toEqual([3, 3])

      return () => readPrepared('a', read)
    })

    expect(await call()).toBe(4)
    expect(await call()).toBe(5)
  })
})
