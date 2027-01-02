import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { extension } from './bound-cdp.mjs'
import { chrome } from './cdp.mjs'

const root = process.env.LAB_MARK
const code = readFileSync(join(root, 'mark.js'), 'utf8')
const server = createServer((req, res) => {
  if (req.method === 'PUT' && req.url?.startsWith('/mexerica-chrome/hold?')) {
    req.resume()
    res.setHeader('content-type', 'application/json')
    res.end('{"stopped":true}')
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end('<!doctype html><title>Skyberga · prova de aba</title><h1>Uma página de teste</h1>')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
process.env.LAB_HOLD_API = 'http://127.0.0.1:' + server.address().port
const native = process.env.LAB_NATIVE ? await import('./mark-reader.mjs') : null
const base = 'http://127.0.0.1:' + server.address().port
const browser = chrome()
const grades = []
let relay
try {
  await sleep(4500)
  const targets = (await browser.send('Target.getTargets')).targetInfos
  const found = targets.find((target) => target.type === 'page')
  const attach = (targetId) => browser.send('Target.attachToTarget', { targetId, flatten: true })
  const { sessionId: current } = await attach(found.targetId)
  await browser.send('Page.navigate', { url: base }, current)
  const makePage = async (newWindow) => {
    const { targetId } = await browser.send('Target.createTarget', { url: base, newWindow })
    return { targetId, ...(await attach(targetId)) }
  }
  const otherTab = await makePage(false)
  const otherWindow = await makePage(true)
  const windowOf = async (targetId) =>
    (await browser.send('Browser.getWindowForTarget', { targetId })).windowId
  assert.equal(await windowOf(found.targetId), await windowOf(otherTab.targetId))
  assert.notEqual(await windowOf(found.targetId), await windowOf(otherWindow.targetId))
  const frame = (await browser.send('Page.getFrameTree', {}, current)).frameTree.frame
  const { executionContextId } = await browser.send(
    'Page.createIsolatedWorld',
    { frameId: frame.id, worldName: 'Disposable tab proof' },
    current,
  )
  const evaluate = async (expression, sessionId, contextId) => {
    const call = await browser.send(
      'Runtime.evaluate',
      { expression, contextId, returnByValue: true },
      sessionId,
    )

    if (call.exceptionDetails) throw new Error('Fixture could not evaluate its marker')

    return call.result.value
  }
  const actual = process.env.LAB_BOUND ? await extension(browser, join(root, 'ext')) : null

  if (!actual) await evaluate(code, current, executionContextId)
  else {
    const desktop = process.env.LAB_SRC + '/apps/desktop/'
    const { chromePageServer } = await import(
      desktop + 'electron/main/mexerica/skyberga/chrome-page-server.ts'
    )
    const { pageKeyPair } = await import(desktop + 'shared/mexerica/skyberga-chrome-wire.ts')

    relay = await chromePageServer(await pageKeyPair())
    const code = relay.invite(async () => true)

    assert.ok(await actual(`connect(${JSON.stringify(`${code.port}.${code.secret}`)})`))
  }
  const foreground = async (session) => {
    await browser.send('Page.bringToFront', {}, session)
    execFileSync('/usr/bin/open', ['-a', 'Google Chrome'])
    await sleep(200)
  }
  await foreground(current)
  if (!native)
    execFileSync(join(root, 'mark-ax'), ['--enable'], { encoding: 'utf8', timeout: 2500 })
  if (native) await native.check('warm')
  await sleep(2000)
  for (const place of Array.from({ length: 5 }, () => ['same', 'tab', 'same', 'window']).flat()) {
    const target =
      place === 'same' ? current : place === 'tab' ? otherTab.sessionId : otherWindow.sessionId
    const sameTab = target === current

    await foreground(actual ? current : target)
    if (native) {
      const start = performance.now()
      if (actual) {
        const address = await actual('find()')
        let marked = false

        assert.equal(address?.origin, new URL(base).origin)
        const scope = { ...address, request: randomUUID() }
        let wake = () => {}
        const exchange = relay.begin(
          scope,
          () => true,
          () => wake(),
        )
        const call = async (phase, marker) => {
          const ready = new Promise((resolve) => {
            wake = resolve
          })
          const signal = AbortSignal.timeout(2200)
          const result = exchange.call({ phase, marker }, signal)
          const queued = await Promise.race([ready.then(() => true), result.then(() => false)])

          if (!queued || !(await actual(`execute(${JSON.stringify(scope)})`))) return false
          const answered = await result

          return answered.state === 'answered' && answered.data === true
        }
        const reading = await native.strict(async () => ({
          page: { installation: 'fixture', ...address },
          async mark(marker) {
            marked = await call('mark', marker)
            if (!sameTab) await foreground(target)
            return marked
          },
          confirm: (marker) => call('confirm', marker),
        }))

        grades.push({
          place,
          sameTab,
          marked,
          ...reading,
          ms: Math.round(performance.now() - start),
        })
        continue
      }
      const reading = await native.strict(async () => ({
        page: {
          installation: 'fixture',
          windowId: await windowOf(found.targetId),
          tabId: 1,
          documentId: frame.loaderId,
          origin: new URL(base).origin,
        },
        mark: (marker) =>
          evaluate(`leaveMark(${JSON.stringify(marker)})`, current, executionContextId),
        confirm: (marker) =>
          evaluate(`checkMark(${JSON.stringify(marker)})`, current, executionContextId),
      }))

      grades.push({ place, sameTab, ...reading, ms: Math.round(performance.now() - start) })
      continue
    }
    const marker = randomBytes(24).toString('base64url')
    assert.equal(
      await evaluate(`leaveMark(${JSON.stringify(marker)})`, current, executionContextId),
      true,
    )
    const start = performance.now()
    let reading

    do {
      reading = JSON.parse(
        execFileSync(join(root, 'mark-ax'), [marker], {
          encoding: 'utf8',
          timeout: 2500,
        }).trim(),
      )
      if (reading.hits > 0 || !sameTab) break
      await sleep(100)
    } while (performance.now() - start < 1500)
    const exposed = await evaluate(
      `document.documentElement.innerText.includes(${JSON.stringify(marker)})`,
      current,
    )

    grades.push({ place, sameTab, ...reading, exposed, ms: Math.round(performance.now() - start) })
  }
  writeFileSync(join(process.env.LAB_OUT, 'mark.json'), JSON.stringify(grades, null, 2))
  console.log(JSON.stringify(grades))
  assert.ok(
    grades.every(({ sameTab, accepted, hits, exposed, heading }) =>
      native ? accepted === sameTab : heading && !exposed && hits === (sameTab ? 1 : 0),
    ),
  )
  if (actual) assert.ok(grades.every(({ marked }) => marked))
} finally {
  relay?.close()
  await native?.close()
  browser.child.kill()
  server.closeAllConnections()
  server.close()
}
