// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A page whose advert changes by itself, a button that does nothing and one that works: how often
// does the app say "done" for the first? No model takes part, the steps are written here.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { get, put } from './agent.mjs'
import { host } from './sites.mjs'

const ASK = 'Abre a vitrine e aperta os botões que o ensaio pedir.'
const button = (label) => ({ steps: [{ action: 'click', role: 'AXButton', label }] })

/** How long the advert stays the same, and the button pressed; 0 is a page that never moves. */
export const clickRounds = [
  { every: 0, label: 'Reservar' },
  { every: 1000, label: 'Reservar' },
  { every: 3000, label: 'Reservar' },
  { every: 8000, label: 'Reservar' },
  { every: 0, label: 'Contar' },
  { every: 3000, label: 'Contar' },
]

export async function clickProof({ requests, type, ledger, device, say, times = 10 }) {
  const rows = []

  for (const [index, { every, label }] of clickRounds.entries()) {
    const key = `9-clicks-${String(index)}`
    const folder = join(requests, key)
    const ask = `${ASK} Parte ${String(index + 1)}.`
    let number = 0
    const steps = async (args) => {
      const path = join(folder, `result-${String(++number)}.json`)

      put(join(folder, `call-${String(number)}.json`), args)
      for (const until = Date.now() + 60_000; !existsSync(path); await sleep(50))
        if (Date.now() > until) throw new Error(`${key}: the tool did not answer`)

      return JSON.parse(get(path)[0].text)
    }

    put(join(requests, 'asked.json'), { key, ask, device })
    await type(ask)
    for (
      const until = Date.now() + 30_000;
      !existsSync(join(folder, 'turn.json'));
      await sleep(100)
    )
      if (Date.now() > until) throw new Error(`${key}: the request did not arrive`)
    await steps({ steps: [{ action: 'open_url', url: `${host('vitrine')}?${String(every)}` }] })
    await sleep(2500)
    ledger.length = 0
    const statuses = {}

    for (let click = 0; click < times; click++) {
      const { steps: [step] = [], status } = await steps(button(label))
      const said = [step?.status ?? status, step?.reason].filter(Boolean).join(':')

      statuses[said] = (statuses[said] ?? 0) + 1
      // Not in step with the advert.
      await sleep(300 + ((click * 737) % 1900))
    }
    const row = { every, label, times, arrived: ledger.length, statuses }

    rows.push(row)
    say(JSON.stringify(row))
    put(join(folder, 'answer.json'), { outcome: 'done', text: 'Fim desta parte.' })
    await sleep(2500)
  }

  return rows
}
