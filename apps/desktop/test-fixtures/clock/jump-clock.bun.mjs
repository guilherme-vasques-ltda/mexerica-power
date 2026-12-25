import { jest, setDefaultTimeout, setSystemTime } from 'bun:test'

import { jumpClock } from './jump-clock.ts'

const real = {
  setTimeout,
  setInterval,
  clearTimeout,
  clearInterval,
  now: performance.now.bind(performance),
}
const { useFakeTimers, useRealTimers } = jest

function start() {
  setSystemTime(Date.now())
  jumpClock((ms) => setSystemTime(Date.now() + ms))
}

/** The computer's own clock again, for a test that waits on files or on another program. */
export function realClock() {
  const { now, ...timers } = real

  Object.assign(globalThis, timers)
  performance.now = now
  setSystemTime()
}

// A test that moves the time by hand gets Bun's own timers meanwhile.
jest.useFakeTimers = (...args) => {
  realClock()

  return useFakeTimers.apply(jest, args)
}
jest.useRealTimers = () => {
  const result = useRealTimers.call(jest)

  start()

  return result
}
Bun.sleep = (until) =>
  new Promise((resolve) =>
    setTimeout(resolve, typeof until === 'number' ? until : until.getTime() - Date.now()),
  )
// Waits cost nothing here, so the limit is spent on work alone, and a busy computer does it slower.
setDefaultTimeout(20_000)
start()
