import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { onceEach, readOnce } from './reads'

test('a route that opts in asks once for the same thing, and any other asks every time', async () => {
  let asked = 0
  const read = () => Promise.resolve(++asked)
  const app = new Hono()
  const twice = async () => [await readOnce('a', read), await readOnce('a', read)]

  app.get('/once', onceEach, async (c) => c.json(await twice()))
  app.get('/each', async (c) => c.json(await twice()))
  const answer = async (path: string) => (await app.request(path)).json()

  expect(await answer('/once')).toEqual([1, 1])
  expect(await answer('/once')).toEqual([2, 2])
  expect(await answer('/each')).toEqual([3, 4])
})
