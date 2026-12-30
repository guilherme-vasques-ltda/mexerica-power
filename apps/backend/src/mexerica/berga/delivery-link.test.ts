import { expect, test } from 'bun:test'

import { deliveryShape } from './delivery-link'
import { parseSteps } from './dispatch-plan'
import { consult, request } from './tools-input'

const step = { botId: 'bot', title: 'Editar vídeo', prompt: 'Cortar o primeiro minuto.' }
const delivery = { id: 'video-1', name: 'Vídeo do lançamento', part: 'edicao' }

test('the delegate schema carries an optional, strict delivery across the dispatch boundary', () => {
  expect(parseSteps(request().parse({ steps: [{ ...step, delivery }] }).steps)).toEqual([
    { ...step, delivery, dependsOn: [] },
  ])
  expect(parseSteps([step])).toEqual([{ ...step, dependsOn: [] }])
  expect(consult.safeParse({ ...step, delivery }).success).toBe(false)
  expect(deliveryShape.safeParse({ name: 'Vídeo sem id' }).success).toBe(false)
  expect(deliveryShape.safeParse({ ...delivery, prompt: 'not a delivery label' }).success).toBe(
    false,
  )
  expect(deliveryShape.safeParse({ ...delivery, id: 'sentences are invalid ids' }).success).toBe(
    false,
  )
  expect(deliveryShape.safeParse({ ...delivery, name: 'two\nlines' }).success).toBe(false)
})
