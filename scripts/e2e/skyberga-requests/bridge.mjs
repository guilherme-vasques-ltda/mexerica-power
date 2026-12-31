// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the model that answers the run uses, and all it may use. See README.md.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { get, put } from './agent.mjs'

const [folder, round, verb, ...rest] = process.argv.slice(2)
const root = join(folder, 'requests')
const turns = () => (existsSync(root) ? readdirSync(root).filter((name) => /^\d+-/.test(name)) : [])
const open = () =>
  turns()
    .filter((name) => name.startsWith(`${round}-`))
    .map((name) => join(root, name))
    .find(
      (path) =>
        existsSync(join(path, 'turn.json')) &&
        !existsSync(join(path, 'answer.json')) &&
        !existsSync(join(path, 'closed.json')),
    )

/** Stays under the minute a shell call may take; the caller asks again. */
async function next() {
  for (const until = Date.now() + 50_000; Date.now() < until; await sleep(60)) {
    if (
      existsSync(join(root, 'over')) ||
      turns().some((name) => parseInt(name, 10) > Number(round))
    )
      return console.log('OVER: no more requests.')
    const path = open()

    if (path) return console.log(`REQUEST: ${get(join(path, 'turn.json')).ask}`)
  }
  console.log('WAIT: nothing yet, run next again.')
}

if (verb === 'guide') {
  const turn = get(join(open() ?? '', 'turn.json'))

  console.log(
    turn
      ? `${turn.prompt}\n\n${JSON.stringify(turn.tools)}`
      : 'WAIT: nothing yet, run guide again.',
  )
} else if (verb === 'next') await next()
else if (verb === 'steps' || verb === 'answer') {
  const path = open()

  if (!path) console.log('This request is over. Run next.')
  else if (verb === 'answer') {
    const [outcome, text] = rest

    if (!['done', 'not_done', 'unsure'].includes(outcome) || !text)
      throw new Error('answer <outcome> <text>')
    put(join(path, 'answer.json'), { outcome, text })
    await next()
  } else {
    const number = readdirSync(path).filter((name) => /^call-\d+\.json$/.test(name)).length + 1

    put(join(path, `call-${String(number)}.json`), JSON.parse(rest[0]))
    const result = join(path, `result-${String(number)}.json`)

    while (!existsSync(result) && !existsSync(join(path, 'closed.json'))) await sleep(40)
    const content = get(result)

    console.log(
      Array.isArray(content)
        ? content.map((part) => part.text ?? `[${String(part.type)}]`).join('\n')
        : JSON.stringify(content ?? 'This request is over. Run next.'),
    )
  }
} else {
  console.error('guide | next | steps | answer')
  process.exitCode = 2
}
