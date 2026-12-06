import { describe, expect, test } from 'bun:test'

import { endLiveCallsOf, holdLiveCall } from './live-calls'

describe('live calls by person', () => {
  test("ends every call of the person at once, and only that person's", () => {
    const ended: string[] = []

    holdLiveCall('ana', () => ended.push('ana 1'))
    holdLiveCall('ana', () => ended.push('ana 2'))
    const releaseBia = holdLiveCall('bia', () => ended.push('bia'))

    endLiveCallsOf('ana')
    expect(ended).toEqual(['ana 1', 'ana 2'])
    endLiveCallsOf('ana')
    expect(ended).toEqual(['ana 1', 'ana 2'])
    releaseBia()
    endLiveCallsOf('bia')
    expect(ended).toEqual(['ana 1', 'ana 2'])
  })

  test('a released call is not ended; a later call of the same person is', () => {
    const ended: string[] = []
    const first = holdLiveCall('caio', () => ended.push('first'))

    first()
    holdLiveCall('caio', () => ended.push('second'))
    first()
    endLiveCallsOf('caio')
    expect(ended).toEqual(['second'])
  })
})
