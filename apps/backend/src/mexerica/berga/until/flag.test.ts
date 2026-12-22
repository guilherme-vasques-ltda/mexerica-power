import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { request } from '../tools-input'

const initial = config.mexericaBergaUntil
const offered = () => 'until' in request().shape.steps.element.shape

afterEach(() => {
  config.mexericaBergaUntil = initial
})

test('delegation offers the condition by default, and not when the option is off', () => {
  expect(process.env.MEXERICA_BERGA_UNTIL).toBeUndefined()
  expect(initial).toBe(true)
  expect(offered()).toBe(true)
  config.mexericaBergaUntil = false
  expect(offered()).toBe(false)
})
