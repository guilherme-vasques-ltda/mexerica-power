import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { cases } from './cases.mjs'
import { events } from './pages.mjs'

const script = await readFile(new URL('compiled.js', import.meta.url), 'utf8')
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', headless: true })
const context = await browser.newContext({ viewport: { width: 1250, height: 800 } })
const rows = []
for (const [i, test] of cases.entries()) {
  const page = await context.newPage()
  const url = `http://127.0.0.1:8765/${test.page}?c=${i}`
  await page.goto(url)
  const frames = page.frames().filter(f => new URL(f.url()).origin === new URL(url).origin)
  const time = performance.now()
  const selections = []
  for (const frame of frames) {
    await frame.addScriptTag({content: script})
    const result = await frame.evaluate(() => {
      globalThis.seen = globalThis.readPageTarget(document, () => false)
      return globalThis.seen?.controls ?? []
    })
    selections.push({ frame, result })
  }
  const reading = performance.now() - time
  const steps = []
  for (const item of test.ext) {
    const [name, beside] = item.pick
    const matches = selections.flatMap(({ frame, result }) => result
      .filter(c => c.name.startsWith(name) && (!beside || c.beside.includes(beside)))
      .map(control => ({ frame, control })))
    if (matches.length !== 1) {
      steps.push(`matches:${matches.length}`)
      break
    }
    const {frame, control} = matches[0]
    if (item.scroll || test.name.startsWith('destino')) {
      await frame.getByText(control.shown, {exact:true}).scrollIntoViewIfNeeded()
    }
    const action = item.fill ? {kind:'type',value:item.fill} : item.select ?
      {kind:'select',index:control.options.indexOf(item.select)} : {kind:'click'}
    const status = await frame.evaluate(({ref, action}) =>
      globalThis.seen.attempt(ref, action, () => true), {ref:control.ref,action})
    steps.push(status)
    if (status !== 'unconfirmed') break
  }
  await page.waitForTimeout(120)
  const got = events.filter(e => e[0] === String(i))
  const relevant = got.filter((e, at) => !got.slice(at + 1).some(a => a[1] === e[1]))
  const right = test.want.every(([k,v]) => relevant.some(e => e[1]===k && e[2]===v))
  const wrong = relevant.filter(e => !test.want.some(([k,v])=>e[1]===k && e[2]===v))
  const row = {name:test.name,right,wrong,steps,reading:Math.round(reading)}
  rows.push(row)
  console.log(JSON.stringify(row))
  await page.close()
}
await browser.close()
await writeFile(new URL('prototype-rows.json',import.meta.url),JSON.stringify(rows,null,2))
process.exit(0)
