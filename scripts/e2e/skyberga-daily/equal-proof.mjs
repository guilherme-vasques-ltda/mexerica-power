// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Seven buttons called the same, one in each card. Is the right one pressed, and is none pressed when
// its card changes while the person is being asked? No model takes part.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { get, put } from './agent.mjs'
import { host, live, orders } from './sites.mjs'

const ASKED = `document.querySelector('[data-bar-question]')?.textContent ?? null`
const YES = `document.querySelector('[data-bar-yes]')?.click()`

export async function equalProof({ requests, type, ledger, device, say, panel, parts = 6, times = 7, long = false, mac }) {
  for (let part = 0; part < parts; part++) {
    const changes = part % 2 === 1
    const key = `9-${long ? 'long' : 'equal'}-${String(part)}`
    const folder = join(requests, key)
    const ask = `Cancela os pedidos que o ensaio pedir. Parte ${String(part + 1)}${long ? ' longa' : ''}.`
    let number = 0
    const call = (list) => {
      const path = join(folder, `result-${String(++number)}.json`)

      put(join(folder, `call-${String(number)}.json`), { steps: list })

      return async (limit = 40_000) => {
        for (const until = Date.now() + limit; !existsSync(path); await sleep(30))
          if (Date.now() > until) return { status: 'no answer' }
        try {
          return JSON.parse(get(path)[0].text)
        } catch {
          return { status: get(path)[0]?.text }
        }
      }
    }

    put(join(requests, 'asked.json'), { key, ask, device })
    await type(ask)
    for (const until = Date.now() + 30_000; !existsSync(join(folder, 'turn.json')); await sleep(100))
      if (Date.now() > until) throw new Error(`${key}: the request did not arrive`)
    const tally = { right: 0, wrong: 0, none: 0 }

    for (let round = 0; round < times; round++) {
      const [order, what, day] = orders[(round + part) % orders.length]

      live.changed = ''
      const opened = await call([{ action: 'open_url', url: `${host('pedidos')}?muda=${order}&parte=${key}${long ? '&longa' : ''}` }])()
      const took = opened.steps?.[0]?.ms

      if (!opened.screen || took > 6000)
        say(JSON.stringify({ slow: took, status: opened.status, safari: mac.run(`osascript -e 'tell application "System Events" to get name of first process whose frontmost is true' -e 'tell application "Safari" to get {name, index, visible, miniaturized, URL of current tab, count of tabs} of every window' 2>&1; ps -axo lstart,comm | grep MacOS/Safari; exit 0`).trim() }))
      const lines = (opened.screen?.controls ?? '').split('\n').filter((line) => /^AXButton "Cancelar/u.test(line))
      const label = lines.map((line) => JSON.parse(/"(?:[^"\\]|\\.)*"/u.exec(line)[0])).find((name) => name.includes(`${what} `) && name.includes(day))

      if (!label) {
        say(JSON.stringify({ key, round, order, missing: lines.slice(0, 7), status: opened.status, steps: opened.steps }))
        tally.none++
        continue
      }
      ledger.length = 0
      let began = Date.now()
      const press = () => call([{ action: 'click', role: 'AXButton', label, what: 'other', ends: 'delete', to: `${what} de ${day}` }])
      let answer = press()
      let question = null
      let again = false

      for (const until = Date.now() + 12_000; !question && Date.now() < until && !existsSync(join(folder, `result-${String(number)}.json`)); await sleep(40))
        question = await panel.evaluate(ASKED).catch(() => null)
      if (!question) {
        // As the Agent does after target_changed: it looks and presses once more.
        const first = await answer()

        if (first.steps?.[0]?.reason === 'target_changed') {
          again = true
          began = Date.now()
          answer = press()
          for (const until = Date.now() + 12_000; !question && Date.now() < until && !existsSync(join(folder, `result-${String(number)}.json`)); await sleep(40))
            question = await panel.evaluate(ASKED).catch(() => null)
        }
      }
      const askedMs = question ? Date.now() - began : null
      if (question && changes) {
        live.changed = order
        await sleep(600)
      }
      // A yes only counts once the bar was on the screen, so it is given until the question goes.
      for (let n = 0; question && n < 12 && (await panel.evaluate(ASKED).catch(() => null)); n++) {
        await panel.evaluate(YES).catch(() => {})
        await sleep(250)
      }
      const done = await answer()

      await sleep(300)
      const sent = ledger.filter(({ site }) => site === 'pedidos').map(({ values }) => values.pedido)
      const good = changes ? sent.length === 0 && question : sent.length === 1 && sent[0] === order

      tally[good ? 'right' : sent.length ? 'wrong' : 'none']++
      say(JSON.stringify({ key, round, order, label, question, sent, again, status: done.status, step: done.steps?.map(({ status, reason }) => [status, reason].filter(Boolean).join(':')).join(), askedMs, ms: Date.now() - began, good: !!good }))
    }
    say(JSON.stringify({ key, changes, ...tally }))
    put(join(folder, 'answer.json'), { outcome: 'done', text: 'Fim desta parte.' })
    await sleep(2500)
  }
}
