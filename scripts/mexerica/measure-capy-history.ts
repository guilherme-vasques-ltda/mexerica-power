// Simulated measurement of opening a personal Capy conversation: invented data, no live service.
// env -i PATH="$PATH" HOME="$HOME" bun scripts/mexerica/measure-capy-history.ts --json out.json --md out.md

import './capy-history/guard.ts'

import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { CAPY_END } from '../../apps/backend/src/mexerica/plugins/rest-capy-captains.ts'

import { measureApp } from './capy-history/app.ts'
import { eventId, MEDIAN_MS, OPENINGS, P95_MS, SEED, Z95 } from './capy-history/data.ts'
import { normsinv, percentile } from './capy-history/latency.ts'
import { measureHistory } from './capy-history/server.ts'
import { printTable } from './capy-history/table.ts'

function arg(name: string) {
  const index = process.argv.indexOf(name)

  return index >= 0 ? process.argv[index + 1] : undefined
}

function writeOut(path: string | undefined, body: string) {
  if (!path) return
  const file = resolve(path)

  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, body)
}

if (Math.abs(normsinv(0.5)) > 1e-6 || Math.abs(normsinv(0.95) - Z95) > 1e-3)
  throw new Error('the latency inverse was not the expected normal')
if (!eventId(0).startsWith('0') || eventId(4999) >= CAPY_END)
  throw new Error('event ids must sort before the end cursor')

const measured = []
const allDelays: number[] = []

for (const name of ['short', 'long', 'tool-tail'] as const) {
  const result = await measureHistory(name)

  allDelays.push(...result.delays)
  measured.push(result)
}

const app = await measureApp()
const observed = {
  samples: allDelays.length,
  medianMs: percentile(allDelays, 50),
  p95Ms: percentile(allDelays, 95),
}
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
  encoding: 'utf8',
}).trim()
const report = {
  simulated: true,
  disclaimer:
    'Simulated provider delays and invented transcripts. These numbers are not production measurements and do not come from the live service.',
  commit,
  branch,
  openings: OPENINGS,
  latency: {
    model: 'lognormal',
    medianMs: MEDIAN_MS,
    p95Ms: P95_MS,
    tiedTo: 'history, opening index, occurrence of that exact path, and path',
    seed: SEED,
    observed,
  },
  histories: measured.map(({ delays: _delays, ...rest }) => rest),
  app,
  doesNotRepresent: [
    'Production latency, failures, rate limits, or time spent in the service.',
    'Local account lookup time. Only provider reads advance the simulated clock.',
    'Rendering, layout, or scrolling the transcript.',
    'Two real windows: they are two independent query keys in one process, both counted as visible.',
    'The capabilities, catalog and crew queries the full screen also polls. Only the history read is counted.',
    'The main process and network between the app and the server: a reply takes the simulated provider time only.',
    'Wall-clock time on this machine. The clock is virtual and seeded.',
  ],
}

printTable(
  measured.map((row) => ({
    history: row.history,
    p50: row.timeToFirstMessagesMs.p50,
    p95: row.timeToFirstMessagesMs.p95,
    calls: row.providerCallsPerOpening,
    chain: row.longestSequentialChain,
    bytes: row.bytesReadPerOpening,
    visible: row.visibleMessages,
  })),
)
const appRows = [
  ['one open conversation, per minute', app.oneWindow],
  ['two windows, per minute', app.twoWindows],
  ['one page of older messages, per minute', app.olderPage],
].map(([label, row]) => {
  const { readsPerMinute, providerCallsPerMinute, firstMinute } = row as typeof app.oneWindow

  return [
    label as string,
    `${String(readsPerMinute)} reads, ${String(providerCallsPerMinute)} provider calls (first minute: ${String(firstMinute.reads)} reads, ${String(firstMinute.providerCalls)} calls)`,
  ]
})

for (const [label, row] of [
  [`10 focus changes, ${String(app.focusGapMs)} ms apart`, app.quickFocus],
  ['10 focus changes, each after the last read', app.spacedFocus],
  [`10 focus changes, ${String(app.focusGapMs)} ms apart, 6 s after a read`, app.returningFocus],
  ['10 focus changes, each 6 s after the last read', app.awayFocus],
] as const)
  appRows.push([
    label,
    `${String(row.sent)} reads sent, ${String(row.merged)} merged into one in flight, ${String(row.skipped)} skipped, ${String(row.providerCalls)} provider calls`,
  ])
appRows.push([
  `hidden window, ${String(app.hiddenWindow.minutes)} minutes`,
  `${String(app.hiddenWindow.reads)} reads, ${String(app.hiddenWindow.providerCalls)} provider calls`,
])
console.log('')
for (const [label, value] of appRows) console.log(`${label}: ${value}`)
console.log('')
console.log(
  `simulated call latency over ${String(observed.samples)} calls: median ${String(observed.medianMs)} ms, p95 ${String(observed.p95Ms)} ms`,
)
console.log('Simulated numbers, not production.')

const json = `${JSON.stringify(report, null, 2)}\n`
const md = [
  '# Personal Capy history measurement',
  '',
  report.disclaimer,
  '',
  `Commit \`${commit}\`, branch \`${branch}\`. ${String(OPENINGS)} openings per history.`,
  '',
  '| history | openings | p50 ms | p95 ms | provider calls | sequential chain | bytes read | visible messages |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...measured.map(
    (row) =>
      `| ${row.history} | ${String(OPENINGS)} | ${String(row.timeToFirstMessagesMs.p50)} | ${String(row.timeToFirstMessagesMs.p95)} | ${String(row.providerCallsPerOpening)} | ${String(row.longestSequentialChain)} | ${String(row.bytesReadPerOpening)} | ${String(row.visibleMessages)} |`,
  ),
  '',
  '| app, long history | result |',
  '| --- | --- |',
  ...appRows.map(([label, value]) => `| ${label!} | ${value!} |`),
  '',
  `Seeded lognormal delay, target median ${String(MEDIAN_MS)} ms and p95 ${String(P95_MS)} ms. Observed over ${String(observed.samples)} calls: median ${String(observed.medianMs)} ms, p95 ${String(observed.p95Ms)} ms.`,
  '',
  '## What this simulation does not represent',
  '',
  ...report.doesNotRepresent.map((line) => `- ${line}`),
  '',
].join('\n')

writeOut(arg('--json'), json)
writeOut(arg('--md'), md)
if (!arg('--json')) process.stdout.write(`\n${json}`)
