// What the periodic tasks did in a long run, and how much memory each server used (MEP-2656).
import { existsSync, readFileSync } from 'node:fs'

import type { ChildProcess } from 'node:child_process'

type Claim = { at: number; key: string; ttlMs: number; won: boolean; pid: number }

/** Runs of each task, how many came before the last one's reservation ended, and the longest wait. */
export function taskRuns(file: string) {
  if (!existsSync(file)) return []
  const claims = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Claim)

  return Object.entries(Object.groupBy(claims, ({ key }) => key)).map(([key, all = []]) => {
    const won = all.filter((claim) => claim.won)
    const gaps = won.slice(1).map((claim, index) => claim.at - won[index]!.at)
    const { ttlMs } = all[0]!

    return {
      key,
      tries: all.length,
      runs: won.length,
      servers: new Set(won.map(({ pid }) => pid)).size,
      everyMs: ttlMs,
      early: gaps.filter((gap) => gap < ttlMs - 1_000).length,
      longestMs: Math.max(0, ...gaps),
    }
  })
}

/** Minutes of a routine that ran twice, and minutes between the first and last run with none. */
export function minutesOf(times: Date[]) {
  const minutes = times.map((time) => Math.floor(time.getTime() / 60_000)).toSorted((a, b) => a - b)
  const seen = new Set(minutes)
  const span = minutes.length ? minutes.at(-1)! - minutes[0]! + 1 : 0

  return { ran: minutes.length, twice: minutes.length - seen.size, missed: span - seen.size }
}

/** The most memory each server has used so far, in MB. */
export function watchMemory(servers: () => ChildProcess[]) {
  const most = new Map<number, number>()
  const timer = setInterval(() => {
    for (const { pid } of servers()) {
      const status = `/proc/${String(pid)}/status`

      if (!pid || !existsSync(status)) continue
      const kb = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(status, 'utf8'))?.[1] ?? 0)

      most.set(pid, Math.max(most.get(pid) ?? 0, Math.round(kb / 1024)))
    }
  }, 5_000)

  return () => {
    clearInterval(timer)

    return Object.fromEntries(most)
  }
}
