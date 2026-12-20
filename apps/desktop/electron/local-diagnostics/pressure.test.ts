import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CpuPressure, normalizeThermal, stepCpu, stepThermal } from './pressure.ts'

test('CPU requires sustained pressure, recovers with hysteresis, and rate-limits repeat notices', () => {
  let state = stepCpu(undefined, 100, 0)

  state = stepCpu(state, 30, 5_000)
  assert.equal(state.notice, null)
  for (let time = 10_000; time <= 25_000; time += 5_000) state = stepCpu(state, 85, time)
  assert.equal(state.notice, 25_000)
  state = stepCpu(state, 10, 30_000)
  state = stepCpu(state, 65, 35_000)
  assert.equal(state.notice, 25_000)
  for (let time = 40_000; time <= 50_000; time += 5_000) state = stepCpu(state, 55, time)
  assert.equal(state.notice, null)
  for (let time = 55_000; time < 370_000; time += 5_000) state = stepCpu(state, 95, time)
  assert.equal(state.notice, 70_000)
  assert.equal(stepCpu(state, 95, 370_000).notice, 370_000)
})

test('CPU groups preserve per-core percentages and discard missing or reused PIDs and long gaps', () => {
  const tracker = new CpuPressure()
  const rootId = 'root'
  const first = { pid: 10, ppid: 9, birth: 'a', bornAt: 0, cpuMs: 0, name: 'one' }
  const second = { ...first, pid: 11, birth: 'b', name: 'two' }
  const sample = (time: number) =>
    tracker.sample(
      [
        { rootId, process: { ...first } },
        { rootId, process: { ...second } },
      ],
      time,
    )

  assert.equal(sample(0).size, 0)
  for (let time = 5_000; time < 30_000; time += 5_000) {
    first.cpuMs += 4_000
    second.cpuMs += 5_000
    const notice = sample(time).get(rootId)

    if (time < 25_000) assert.equal(notice, undefined)
    else {
      assert.equal(notice?.cpu, 180)
      assert.equal(notice?.target.pid, 11)
    }
  }
  assert.equal(sample(50_000).size, 0)
  first.birth = 'recycled'
  second.birth = 'recycled'
  assert.equal(sample(55_000).size, 0)
  assert.equal(tracker.sample([], 60_000).size, 0)
})

test('thermal alerts escalate immediately and recover without a fictitious reading', () => {
  const initial = { thermal: 'unknown', thermalNotice: null } as const
  const serious = stepThermal(initial, 'serious', 1000)
  const critical = stepThermal(serious, 'critical', 1001)

  assert.equal(serious.thermalNotice, 1000)
  assert.equal(critical.thermalNotice, 1001)
  assert.equal(stepThermal(critical, 'critical', 100_000).thermalNotice, 1001)
  assert.equal(stepThermal(critical, 'critical', 121_001).thermalNotice, 121_001)
  assert.equal(stepThermal(critical, 'fair', 1002).thermalNotice, null)
  assert.equal(stepThermal(critical, normalizeThermal('bogus'), 1002).thermal, 'unknown')
})
