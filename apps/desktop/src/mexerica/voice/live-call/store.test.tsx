import { expect, test } from 'bun:test'

import { liveCalls } from './store'

import type { RelayCallRequest } from '../relay-contract'

test('a new destination waits for the old slot even after dismissing the ended call', async () => {
  const oldCall = Promise.withResolvers<void>()
  const started: string[] = []
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        mexericaLiveCallStart: (_key: string, request: RelayCallRequest) => {
          started.push(request.sessionId)

          return Promise.resolve()
        },
        mexericaLiveCallHangup: () => (started.length === 1 ? oldCall.promise : Promise.resolve()),
        onMexericaLiveCallEvent: () => () => {},
      },
    },
  })
  const dial = (sessionId: string) =>
    liveCalls.start({ sessionId, provider: 'openai', language: 'pt' })

  try {
    dial('old')
    await Bun.sleep(0)
    liveCalls.end()
    liveCalls.dismiss()
    dial('interim')
    dial('chosen')
    await Bun.sleep(0)
    expect(started).toEqual(['old'])

    oldCall.resolve()
    await Bun.sleep(0)
    expect(started).toEqual(['old', 'chosen'])
  } finally {
    liveCalls.end()
    liveCalls.dismiss()
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
