// Proof of four Desktop features in the installed app, with invented data and scripted agents.
import { writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { startStack } from '../stack.ts'
import { signIn } from '../desktop-sign-in.ts'
import { stopAll, until } from '../processes.ts'
import { newTask, pickAgent } from '../ui.ts'

import { startApp } from './app.ts'

import type { Page } from 'playwright-core'

const out = process.env.SAIDA!

mkdirSync(out, { recursive: true })
type Check = { feature: string; name: string; ok: boolean; detail?: string }
const checks: Check[] = []
let feature = 'setup'
const save = () => writeFileSync(join(out, 'results.json'), JSON.stringify(checks, null, 2))

async function check(name: string, run: () => Promise<string | void>) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(feature)) return
  try {
    const detail = (await run()) ?? undefined

    checks.push({ feature, name, ok: true, detail })
    console.log(`PASS ${feature}: ${name}${detail ? ` (${detail})` : ''}`)
  } catch (error) {
    const detail = String((error as Error).message ?? error).slice(0, 600)

    checks.push({ feature, name, ok: false, detail })
    console.log(`FAIL ${feature}: ${name}: ${detail}`)
    await page?.screenshot({ path: join(out, `fail-${feature}-${String(checks.length)}.png`) }).catch(() => {})
  }
  save()
}
function must(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

let page: Page
const stack = await startStack({ boxes: true })
const app = await startApp(process.env.APP_BIN!, stack.apiUrl)

page = app.page
page.setDefaultTimeout(30_000)
// Hosted machines have small screens; the panels need the room of a usual laptop window.
if ((await page.evaluate(() => innerWidth)) < 1300) await page.setViewportSize({ width: 1440, height: 900 })
console.log('window', await page.evaluate(() => `${String(innerWidth)}x${String(innerHeight)} ${navigator.userAgent}`))
await signIn(page, stack).catch(async (error: unknown) => {
  await page.screenshot({ path: join(out, 'fail-sign-in.png') }).catch(() => {})
  throw error
})
await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
await page.reload()
await page.getByRole('button', { name: 'Conversations', exact: true }).first().waitFor({ timeout: 60_000 })
/** Notices can cover the buttons a check presses. */
const clearNotices = async () => {
  await page.waitForTimeout(1_000)
  for (const close of await page.getByRole('button', { name: /^(Dismiss|Close)( tip| notification)?$/ }).all())
    await close.click({ timeout: 2_000 }).catch(() => {})
}

const openJob = (title: RegExp) => page.getByText(title).first().click()
// By focus, not a click: on a small screen a notice sits over the composer.
const send = async (target: Page, text: string) => {
  await target.getByRole('textbox', { name: 'Message' }).focus()
  await target.keyboard.type(text)
  await target.keyboard.press('Enter')
}
const backToRoot = async () => {
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByText('ACK E2E_DELIVERY:root', { exact: true }).waitFor({ state: 'attached' })
}
const api = async (path: string) =>
  (await fetch(stack.apiUrl + path, { headers: { authorization: `Bearer ${stack.token}` } })).json()
const shot = (name: string) => page.screenshot({ path: join(out, `${name}.png`) })
const wait = (ms: number) => page.waitForTimeout(ms)

// ---- Work tree and who ran each step ----
const esc = (value: string) => JSON.stringify(value).replaceAll('_', '\\u005f')
const call = (title: string, prompt: string, extra = '') =>
  `E2E_CALL create_thread {"label":${esc(title)},"title":${esc(title)},"prompt":${esc(prompt)}${extra}}`
const items = () => page.getByRole('treeitem')
const item = (title: string) => page.getByRole('treeitem', { name: new RegExp(`^${title},`) })
const label = (title: string) => item(title).getAttribute('aria-label')
const openSummary = async () => {
  if (!(await page.getByRole('radio', { name: /^All, / }).count()))
    await page.getByRole('button', { name: 'Toggle job summary' }).click()
  await page.getByRole('radio', { name: /^All, / }).click()
}

feature = 'MEP-2699'
await check('four levels of delegated work and the other states are created', async () => {
  const { runtimes } = (await api(`/teams/${stack.teamId}/agent-runtimes`)) as {
    runtimes: { id: string; label: string }[]
  }
  const second = runtimes.find((runtime) => runtime.label.endsWith('in E2E second agent'))!.id

  await newTask(page)
  await pickAgent(page, 'E2E fixture agent')
  const turn = async (text: string) => {
    await send(page, text)
    await wait(12_000)
  }

  await turn('Organize the product launch E2E_DELIVERY:root')
  await turn(call('Plan the launch', call('Draft the pages', call('Check the links', call('Fix one link', 'Reply E2E_DELIVERY:leaf')))))
  await turn(call('Ask about the date', 'E2E_ASK E2E_DELIVERY:ask'))
  await turn(call('Publish the notes', 'E2E_USAGE_LIMIT E2E_DELIVERY:fail'))
  await turn(call('Review elsewhere', 'Reply E2E_DELIVERY:other', `,"runtimeId":"${second}","model":"fixture"`))
  await turn(call('Measure the usage', 'Reply E2E_DELIVERY:usage'))
  await turn(call('Export the report', 'Hold E2E_HOLD E2E_DELIVERY:hold'))
  await openSummary()
  await until('eight steps and more', async () => (await items().count()) >= 9, 60_000)
  await shot('tree')
})
await check('the tree shows four levels', async () => {
  for (const [title, level] of [['Plan the launch', '1'], ['Draft the pages', '2'], ['Check the links', '3'], ['Fix one link', '4']])
    must((await item(title).getAttribute('aria-level')) === level, `${title} is not at level ${level}`)
})
await check('each state is told apart', async () => {
  const seen: string[] = []

  await until('the held step to read Running', async () => (await label('Export the report'))?.includes(', Running,'), 60_000)
    .catch(() => {})

  for (const [title, status] of [
    ['Fix one link', 'Done'],
    ['Ask about the date', 'Waiting for you'],
    ['Publish the notes', 'Failed'],
    ['Export the report', 'Running'],
  ]) {
    const text = (await label(title)) ?? ''

    must(text.split(', ')[1] === status, `${title}: expected ${status}, got ${text}`)
    seen.push(status)
  }

  return seen.join(', ')
})
await check('a branch folds and unfolds by keyboard and focus moves', async () => {
  const total = await items().count()

  await item('Plan the launch').focus()
  await page.keyboard.press('ArrowLeft')
  await until('the branch to fold', async () => (await items().count()) === total - 3, 5_000)
  await page.keyboard.press('ArrowRight')
  await until('the branch to unfold', async () => (await items().count()) === total, 5_000)
  await page.keyboard.press('ArrowDown')
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))

  must(focused?.startsWith('Draft the pages'), `focus is on ${String(focused)}`)
})
await check('the status filter narrows the list', async () => {
  await page.getByRole('radio', { name: /^Done, / }).click()
  await wait(500)
  must((await item('Fix one link').count()) === 1, 'a finished step is missing')
  must((await item('Export the report').count()) === 0, 'a running step is listed as done')
  await page.getByRole('radio', { name: /^All, / }).click()
})

feature = 'MEP-2700'
await check('a step delegated to another computer names it and what was asked', async () => {
  const text = (await label('Review elsewhere')) ?? ''

  must(text.includes('in E2E second agent'), text)
  await item('Review elsewhere').focus()
  await page.keyboard.press('Shift+F10')
  const details = page.getByRole('dialog').last()

  await details.waitFor()
  const body = await details.innerText()

  must(/Agent: .*E2E second agent \(chosen\)/.test(body), body)
  must(/Model: fixture \(chosen\)/.test(body), body)
  must(/Ran on: .*E2E second agent/.test(body), body)
  await shot('executor-details')
  await page.keyboard.press('Escape')
  await until('focus back on the step', async () =>
    (await page.evaluate(() => document.activeElement?.getAttribute('aria-label')))?.startsWith('Review elsewhere'), 5_000)
})
await check('a reported model reads as Configured, never Confirmed, for Claude Code', async () => {
  await item('Measure the usage').focus()
  await page.keyboard.press('Enter')
  await clearNotices()
  await send(page, 'Count this E2E_TURN_USAGE E2E_DELIVERY:counted')
  await page.getByText('ACK E2E_DELIVERY:counted', { exact: true }).waitFor()
  await wait(4_000)
  await backToRoot()
  await openSummary()
  await item('Measure the usage').waitFor()
  const text = (await label('Measure the usage')) ?? ''

  must(/Configured: /.test(text), text)
  must(!/Confirmed: /.test(text), text)
  await shot('executor-line')

  return text.split(', ').slice(2, -1).join(', ')
})
await check('a step with no reported model says so', async () => {
  const text = (await label('Fix one link')) ?? ''

  must(text.includes('Model not reported'), text)
})

feature = 'MEP-2699'
await check('opening a step and stopping it never reads as Done', async () => {
  await item('Export the report').focus()
  await page.keyboard.press('Enter')
  await clearNotices()
  // By keyboard: a notice can sit over the button.
  await page.getByRole('button', { name: 'Stop', exact: true }).focus()
  await page.keyboard.press('Enter')
  await wait(5_000)
  await backToRoot()
  await openSummary()
  await item('Export the report').waitFor()
  const status = ((await label('Export the report')) ?? '').split(', ')[1]

  await shot('tree-stopped')
  must(status !== 'Done' && status !== 'Running', `a stopped step reads ${String(status)}`)

  return status
})
await page.getByRole('button', { name: 'Toggle job summary' }).click().catch(() => {})

// ---- Covered pictures ----
feature = 'MEP-2701'
const MAGENTA = 'magenta'
const GREEN = 'green'
const count = (png: string, colour: string) =>
  page.evaluate(
    async ([data, wanted]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')!

      context.drawImage(bitmap, 0, 0)
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      let found = 0

      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]

        if (wanted === 'magenta' ? r > 200 && g < 80 && b > 200 : g > 150 && r < 160 && b < 130 && g - r > 40) found++
      }

      return found
    },
    [png, colour],
  )
const visible = async (colour = MAGENTA) => count((await page.screenshot()).toString('base64'), colour)
/** Records every painted frame while `steps` runs, and answers the most magenta any one had. */
async function frames(steps: () => Promise<void>) {
  const session = await page.context().newCDPSession(page)
  const recorded: string[] = []

  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    recorded.push(data)
    void session.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
  await steps()
  await session.send('Page.stopScreencast')
  await session.detach()
  let worst = 0

  for (const data of recorded) worst = Math.max(worst, await count(data, MAGENTA))

  return { total: recorded.length, worst }
}
const broadcast = async (on: boolean) => {
  await page.evaluate((next) => {
    if (next) localStorage.setItem('mexerica.broadcast-mode.v1', '1')
    else localStorage.removeItem('mexerica.broadcast-mode.v1')
  }, on)
  await page.reload()
  await page.getByRole('button', { name: 'Conversations', exact: true }).first().waitFor({ timeout: 60_000 })
  await wait(3_000)
}
const paste = async () => {
  const box = page.getByRole('textbox', { name: 'Message' })

  await box.click()
  await box.evaluate(async (element) => {
    const canvas = new OffscreenCanvas(480, 320)
    const context = canvas.getContext('2d')!

    context.fillStyle = '#ff00ff'
    context.fillRect(0, 0, 480, 320)
    const data = new DataTransfer()

    data.items.add(new File([await canvas.convertToBlob({ type: 'image/png' })], 'invented.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
}
const shows = () => page.locator('button[aria-label^="Show image"]')

await check('a picture in the composer and in the sent message is covered in every painted frame', async () => {
  await broadcast(true)
  await newTask(page)
  const recorded = await frames(async () => {
    await paste()
    await shows().first().waitFor()
    await wait(1_500)
    await shot('images-composer')
    await send(page, 'Here is the invented picture E2E_DELIVERY:pic')
    await page.getByText('ACK E2E_DELIVERY:pic', { exact: true }).waitFor()
    await wait(2_000)
  })

  must((await shows().count()) >= 1, 'the sent picture has no cover')
  must((await visible()) === 0, 'the picture is on screen')
  must(recorded.total > 3, `only ${String(recorded.total)} frames recorded`)
  must(recorded.worst === 0, `a frame showed ${String(recorded.worst)} pixels of the picture`)
  await shot('images-covered')

  return `${String(recorded.total)} frames`
})
await check('showing one picture shows it', async () => {
  await shows().last().click()
  await wait(1_500)
  const pixels = await visible()

  must(pixels > 500, `only ${String(pixels)} pixels shown`)
  await shot('images-shown')
})
await check('switching conversations covers it again, in every painted frame', async () => {
  await newTask(page)
  await send(page, 'Another conversation E2E_DELIVERY:another')
  await page.getByText('ACK E2E_DELIVERY:another', { exact: true }).waitFor()
  await wait(1_000)
  await shot('images-away')
  const recorded = await frames(async () => {
    await openJob(/^Here is the invented picture/)
    await page.getByText('ACK E2E_DELIVERY:pic', { exact: true }).waitFor()
    await wait(3_000)
  })

  await shot('images-back')
  must(recorded.total > 0, 'no frame recorded')
  must(recorded.worst === 0, `a frame showed ${String(recorded.worst)} pixels of the picture`)
  must((await visible()) === 0, 'the picture is on screen')

  return `${String(recorded.total)} frames`
})
await check('a picture shown before going to another existing conversation comes back covered', async () => {
  await shows().last().click()
  await until('the picture shown', async () => (await visible()) > 500, 10_000)
  await openJob(/^Another conversation/)
  await page.getByText('ACK E2E_DELIVERY:another', { exact: true }).waitFor()
  await wait(2_000)
  await openJob(/^Here is the invented picture/)
  await page.getByText('ACK E2E_DELIVERY:pic', { exact: true }).waitFor()
  await wait(3_000)
  await shot('images-back-existing')
  must((await visible()) === 0, 'the picture is still shown')
})
await check('reloading the app starts covered', async () => {
  await page.reload()
  await openJob(/^Here is the invented picture/)
  await shows().first().waitFor()
  await wait(2_000)
  must((await visible()) === 0, 'the picture is on screen')
})
await check('with the mode off the picture is drawn (proves the measure sees it)', async () => {
  await broadcast(false)
  await openJob(/^Here is the invented picture/)
  await until('the picture', async () => (await visible()) > 500, 20_000)
})

// ---- Drawing on a page ----
feature = 'MEP-2702'
const site = createServer((_, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8')
  response.end(
    '<!doctype html><title>Invented shop</title><body style="margin:0;font:24px sans-serif;background:#fff;color:#111"><h1 style="padding:24px;font-size:32px">Invented product page</h1><p style="padding:0 24px">Fictional content for a drawing check.</p><button style="margin:24px;padding:16px">Buy now</button></body>',
  )
})

await new Promise<void>((done) => site.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${String((site.address() as { port: number }).port)}/`
const layer = () => page.getByRole('group', { name: 'Draw on the page' })
const draw = async () => {
  await page.getByRole('button', { name: 'Draw on the page' }).click()
  await layer().locator('[aria-label="Green"]').click()
  const box = (await layer().boundingBox())!

  await page.mouse.move(box.x + 60, box.y + 240)
  await page.mouse.down()
  await page.mouse.move(box.x + 260, box.y + 300, { steps: 12 })
  await page.mouse.move(box.x + 90, box.y + 340, { steps: 12 })
  await page.mouse.up()
  await wait(700)
}
const toolbarColour = async () => {
  await page.getByRole('button', { name: 'Draw on the page' }).click()
  await layer().locator('[aria-label="Green"]').click()
  await wait(500)
  const pixels = await visible(GREEN)

  await layer().getByRole('button', { name: 'Cancel', exact: true }).click()

  return pixels
}
let blank = 0

await check('a page opens in the built-in browser and offers drawing', async () => {
  await newTask(page)
  await send(page, 'Look at the invented shop E2E_DELIVERY:shop')
  await page.getByText('ACK E2E_DELIVERY:shop', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Open workspace panel' }).click()
  await page.getByRole('button', { name: 'Browser', exact: true }).click()
  const address = page.getByPlaceholder('Search or enter URL').last()

  await address.waitFor()
  await wait(5_000)

  await address.fill(url)
  await address.press('Enter')
  await page.getByText('Invented shop', { exact: true }).first().waitFor()
  await until('the drawing button', async () => page.getByRole('button', { name: 'Draw on the page' }).isEnabled(), 30_000)
  await wait(3_000)
  blank = await toolbarColour()
})
await check('a stroke appears on a photo of the page, and undo and clear remove it', async () => {
  await draw()
  const drawn = await visible(GREEN)

  must(drawn > blank + 200, `no stroke: ${String(drawn)} against ${String(blank)}`)
  await shot('drawing')
  await layer().getByRole('button', { name: 'Undo annotation' }).click()
  await wait(700)
  must((await visible(GREEN)) <= blank + 20, 'undo left the stroke')
  const box = (await layer().boundingBox())!

  await page.mouse.move(box.x + 60, box.y + 240)
  await page.mouse.down()
  await page.mouse.move(box.x + 260, box.y + 300, { steps: 12 })
  await page.mouse.up()
  await layer().getByRole('button', { name: 'Clear annotations' }).click()
  await wait(700)
  must((await visible(GREEN)) <= blank + 20, 'clear left the stroke')
})
await check('cancel discards the drawing and attaches nothing', async () => {
  await layer().getByRole('button', { name: 'Cancel', exact: true }).click()
  await layer().waitFor({ state: 'hidden' })
  must((await page.getByRole('textbox', { name: 'Message' }).innerText()).trim() === '', 'the composer changed')
})
await check('done, a note and Comment put the picture and the note in the draft', async () => {
  await draw()
  await layer().getByRole('button', { name: 'Done', exact: true }).click()
  await layer().locator('textarea, [role=textbox]').first().fill('Move the button up')
  await layer().getByRole('button', { name: 'Comment', exact: true }).click()
  await layer().waitFor({ state: 'hidden' })
  const draft = page.getByRole('textbox', { name: 'Message' })

  await until('the note in the draft', async () => /Move the button up/.test(await draft.innerText()), 20_000)
  must(/Drawing over the visible area/.test(await draft.innerText()), await draft.innerText())
  const stroke = async () => {
    for (const image of await page.locator('img').all()) {
      const pixels = await image.evaluate((element: HTMLImageElement) => {
        if (!element.complete || !element.naturalWidth) return 0
        const canvas = new OffscreenCanvas(element.naturalWidth, element.naturalHeight)
        const context = canvas.getContext('2d')!

        context.drawImage(element, 0, 0)
        try {
          const data = context.getImageData(0, 0, canvas.width, canvas.height).data
          let found = 0

          for (let i = 0; i < data.length; i += 4)
            if (data[i + 1] > 150 && data[i] < 160 && data[i + 2] < 130 && data[i + 1] - data[i] > 40) found++

          return found
        } catch {
          return 0
        }
      })

      if (pixels > 100) return pixels
    }

    return 0
  }

  await shot('drawing-draft')
  await until('the attached picture to carry the stroke', async () => (await stroke()) > 100, 20_000)
})

writeFileSync(join(out, 'machine.txt'), `${process.platform} ${process.arch}\n`)
save()
site.close()
await app.browser.close().catch(() => {})
await stopAll()
const failed = checks.filter((c) => !c.ok)

console.log(`${String(checks.length - failed.length)}/${String(checks.length)} checks passed`)
process.exit(failed.length ? 1 : 0)
