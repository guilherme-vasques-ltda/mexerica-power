import { afterEach, expect, test } from 'bun:test'

import { mexericaImagesConfig } from './mexerica-images'

const keys = ['MEXERICA_IMAGES', 'MEXERICA_IMAGES_PER_DAY']
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('images are on by default, with a limit per day', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaImagesConfig()).toEqual({ enabled: true, perDay: 10 })
})

test('the emergency switch and the limit are read from the server', () => {
  process.env.MEXERICA_IMAGES = 'false'
  process.env.MEXERICA_IMAGES_PER_DAY = '4'

  expect(mexericaImagesConfig()).toEqual({ enabled: false, perDay: 4 })
})
