import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chrome } from './cdp.mjs'

const root = process.env.LAB_MARK
const code = readFileSync(join(root, 'mark.js'), 'utf8')
const native = process.env.LAB_NATIVE ? await import('./mark-reader.mjs') : null
const server = createServer((_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end('<!doctype html><title>Skyberga · prova de aba</title><h1>Uma página de teste</h1>')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = chrome()
const grades = []
try {
  await sleep(4500)
  const targets = (await browser.send('Target.getTargets')).targetInfos
  const found = targets.find((target) => target.type === 'page')
  const attach = (targetId) => browser.send('Target.attachToTarget', { targetId, flatten: true })
  const { sessionId: current } = await attach(found.targetId)
  await browser.send('Page.navigate', { url: base }, current)
  const { targetId } = await browser.send('Target.createTarget', { url: base })
  const { sessionId: other } = await attach(targetId)
  const frame = (await browser.send('Page.getFrameTree', {}, current)).frameTree.frame
  const { executionContextId } = await browser.send(
    'Page.createIsolatedWorld',
    { frameId: frame.id, worldName: 'Disposable tab proof' },
    current,
  )
  const evaluate = async (expression, sessionId, contextId) => {
    const call = await browser.send('Runtime.evaluate', { expression, contextId, returnByValue: true }, sessionId)

    if (call.exceptionDetails) throw new Error('Fixture could not evaluate its marker')

    return call.result.value
  }
  await evaluate(code, current, executionContextId)
  const foreground = async (session) => {
    await browser.send('Page.bringToFront', {}, session)
    execFileSync('/usr/bin/open', ['-a', 'Google Chrome'])
    await sleep(200)
  }
  await foreground(current)
  if (!native) execFileSync(join(root, 'mark-ax'), ['--enable'], { encoding: 'utf8', timeout: 2500 })
  if (native) await native.check('warm')
  await sleep(2000)
  for (let i = 0; i < 10; i++) {
    const marker = randomBytes(24).toString('base64url')
    const target = i % 2 === 0 ? current : other
    const sameTab = target === current

    await foreground(target)
    assert.equal(await evaluate(`leaveMark(${JSON.stringify(marker)})`, current, executionContextId), true)
    const start = performance.now()
    let reading

    do {
      reading = native
        ? await native.check(marker)
        : JSON.parse(execFileSync(join(root, 'mark-ax'), [marker], { encoding: 'utf8', timeout: 2500 }).trim())
      if (reading.hits > 0 || !sameTab) break
      await sleep(100)
    } while (performance.now() - start < 1500)
    const exposed = await evaluate(`document.documentElement.innerText.includes(${JSON.stringify(marker)})`, current)

    grades.push({ sameTab, ...reading, exposed, ms: Math.round(performance.now() - start) })
  }
  writeFileSync(join(process.env.LAB_OUT, 'mark.json'), JSON.stringify(grades, null, 2))
  console.log(JSON.stringify(grades))
  assert.ok(grades.every(({ sameTab, hits, exposed }) => !exposed && hits === (sameTab ? 1 : 0)))
} finally {
  browser.child.kill()
  server.close()
  await native?.close()
}
