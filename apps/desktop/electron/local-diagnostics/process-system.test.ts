import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  ancestry,
  createProcessSystem,
  parseCim,
  parseProcStat,
  parsePs,
} from './process-system.ts'

test('Linux stat uses native ticks and reads names with spaces and arbitrary parentheses', () => {
  const stat = '523 (node (dev) app) S 450 0 0 0 0 0 0 0 0 0 34 16 0 0 20 0 1 0 4551'
  const row = parseProcStat(stat, 100, 1000)

  assert.deepEqual(row, {
    pid: 523,
    ppid: 450,
    birth: '4551',
    bornAt: 46_510,
    cpuMs: 500,
    stopped: false,
    name: 'node (dev) app',
  })
  assert.equal(parseProcStat(stat.replace(') S', ') Z'), 100, 1000), null)
  assert.equal(parseProcStat('523 (invalid)', 100, 1000), null)
})

test('macOS ps parses ordinary CPU times and times with days', () => {
  const rows = parsePs(
    '550 510 Mon Dec 14 09:12:16 2026 1:50.55 S /usr/local/bin/My Process\n' +
      '551 550 Mon Dec 14 09:12:17 2026 2-03:50:10 T node\n551 broken',
  )

  assert.equal(rows.get(550)?.cpuMs, 110_550)
  assert.equal(rows.get(550)?.name, 'My Process')
  assert.equal(rows.get(551)?.cpuMs, 186_610_000)
  assert.equal(rows.get(551)?.stopped, true)
  assert.equal([...ancestry(551, (pid) => rows.get(pid))].length, 2)
})

test('Windows CIM parses creation identity and converts 100 ns counters to milliseconds', () => {
  const item = {
    ProcessId: 18,
    ParentProcessId: 17,
    Birth: '2026-12-15T01:10:00.1234567Z',
    UserModeTime: '5000000',
    KernelModeTime: 8_000_000,
    Name: 'a.exe',
  }
  const table = parseCim(
    JSON.stringify([item, { ...item, ProcessId: 1 }, { ...item, ProcessId: 19, Birth: null }]),
  )

  assert.equal(table.size, 1)
  assert.equal(table.get(18)?.birth, item.Birth)
  assert.equal(table.get(18)?.cpuMs, 1300)
})

test('Windows asks CIM only for the fields used to identify and sample processes', async () => {
  const system = createProcessSystem('win32', (file, args) => {
    assert.ok(file.endsWith('powershell.exe'))
    assert.match(
      args.at(-1) ?? '',
      /Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,UserModeTime,KernelModeTime,CreationDate \|/,
    )

    return Promise.resolve('[]')
  })

  assert.equal((await system.list(new AbortController().signal)).size, 0)
})
