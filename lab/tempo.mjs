import processTools from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { createInterface } from 'node:readline'
const launch = processTools.spawn
const nativeTime = () => Number(process.hrtime.bigint()) / 1e6
let best = Infinity
let lag = 0
let sentAt = 0
let left = 0
let early = 0
let acknowledgements = 0
let missed = 0
let clicks = 0
let armed = 0
const stats = () => ({clicks, acknowledgements, early, missed, lag, best: Math.round(best)})
processTools.spawn = function (file, args, options) {
  const child = launch.call(this, file, args, options)
  const name = String(file).split('/').pop()
  if (!child.stdout || !child.stdin || !name?.startsWith('skyberga-')) return child
  if (name === 'skyberga-executor') {
    child.stdout.once('data', (chunk) => {
      const boot = /^ready (\d+)/.exec(String(chunk))
      if (boot) best = Math.min(best, nativeTime() - Number(boot[1]) / 1e6)
    })
    return child
  }
  if (name !== 'skyberga-overlay' && name !== 'skyberga-guard') return child
  const write = child.stdin.write
  child.stdin.write = function (data, ...rest) {
    try {
      const v = JSON.parse(String(data))
      if (v.op === 'preclick') {
        sentAt = performance.now()
        left = Math.round(v.deadlineMs - nativeTime())
        ++clicks
        if (left + best <= 0) ++early
      } else if (v.op === 'arm') armed = performance.now()
      else if (v.op === 'disarm') armed = 0
    } catch {}
    return write.call(this, data, ...rest)
  }
  child.once('exit', (code, signal) => console.log('clock exit', name, code, signal, stats()))
  createInterface({input:child.stdout}).on('line', l => {
    try {
      const v = JSON.parse(l)
      if (v.uptimeMs != null && v.windows) {
        lag = Math.round(nativeTime() - v.uptimeMs)
        console.log('clock ready', lag, v.windows.length)
      }
      if (v.ack && typeof v.completed === 'boolean') {
        ++acknowledgements
        if (!v.completed) ++missed
        if (acknowledgements < 8 || !v.completed) console.log('clock mark', v.completed, 'ms', Math.round(performance.now()-sentAt), 'left', left, 'best', Math.round(best), 'lag', lag)
      }
      if (v.event?.type === 'tapLost') console.log('clock pause', v.event.source, !armed ? '-' : Math.round(performance.now()-armed))
    } catch {}
  })
  return child
}
syncBuiltinESMExports()
process.once('exit', () => console.log('clock results', JSON.stringify(stats())))
