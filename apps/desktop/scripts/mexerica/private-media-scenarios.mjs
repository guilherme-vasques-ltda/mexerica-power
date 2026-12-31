// What is done on the page while the frames are recorded.

/** A green square painted in the same frame as the change the step makes. */
const MARK = `document.body.append(Object.assign(document.createElement('div'), {
  className: 'mark',
  style: 'position:fixed;left:0;top:0;width:30px;height:30px;background:#00ff00;z-index:2147483647',
}))`

export const settle = (page, ms = 700) => page.waitForTimeout(ms)
/** How many Web Animations the viewer started since the last call, to prove it really moved. */
const animations = (page) => page.evaluate(() => window.flights.splice(0).length)
const show = (scope) => scope.locator('button[aria-label^="Show "]').first()
const area = async (page, name) => {
  await page.evaluate((next) => window.extras.show(next), name)
  await settle(page, 1500)
}
const openSession = async (page, id) => {
  await page.evaluate(`window.extras.openSession('${id}'); ${MARK}`)
  await settle(page)
}

// `after` scenarios judge only the frames carrying the mark; the others judge every frame.
export const SCENARIOS = [
  { name: 'opens with the mode already on', mode: true, steps: async () => {} },
  {
    name: 'mode turned on over pictures on screen',
    mode: false,
    after: true,
    steps: async (page) => {
      await page.evaluate(`window.harness.setMode(true); ${MARK}`)
    },
  },
  {
    name: 'a new message arrives',
    mode: true,
    steps: async (page) => {
      await page.evaluate(() => window.harness.addMessage())
    },
  },
  {
    name: 'viewer opens and closes, animated',
    mode: true,
    steps: async (page, notes) => {
      await animations(page)
      await page.evaluate(() => window.harness.open(0))
      await settle(page)
      notes.animationsOpening = await animations(page)
      await page.keyboard.press('Escape')
      await settle(page)
      notes.animationsClosing = await animations(page)
    },
  },
  {
    name: 'stepping between pictures, zoomed and back',
    mode: true,
    steps: async (page) => {
      await page.evaluate(() => window.harness.open(0))
      await settle(page)
      for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight', '+', '0']) {
        await page.keyboard.press(key)
        await page.waitForTimeout(250)
      }
    },
  },
  {
    name: 'mode turned on while the viewer shrinks away',
    mode: false,
    after: true,
    steps: async (page, notes) => {
      await page.evaluate(() => window.harness.open(0))
      await settle(page)
      await animations(page)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(50)
      notes.animationsBeforeTurnedOn = await animations(page)
      await page.evaluate(`window.harness.setMode(true); ${MARK}`)
    },
  },
  {
    name: 'account changes with a picture shown',
    mode: true,
    after: true,
    steps: async (page, notes, unprotected) => {
      if (!unprotected) await show(page).click()
      await settle(page)
      await page.evaluate(`window.harness.switchAccount(); ${MARK}`)
    },
  },
  {
    name: 'Bot chat with a picture shown, to a task',
    mode: true,
    after: true,
    steps: async (page, notes, unprotected) => {
      await area(page, 'session')
      const pane = page.getByTestId('pane')

      if (!unprotected) await show(pane).click()
      await settle(page)
      await openSession(page, 'task-1')
    },
  },
  {
    name: 'task with a picture shown, back to the Bot chat',
    mode: true,
    after: true,
    steps: async (page, notes, unprotected) => {
      await area(page, 'session')
      await page.evaluate(() => window.extras.openSession('task-1'))
      await settle(page)
      if (!unprotected) await show(page.getByTestId('pane')).click()
      await settle(page)
      await openSession(page, 'chat-1')
    },
  },
  {
    name: 'pointer over the pictures and the link preview',
    mode: true,
    steps: async (page, notes) => {
      await area(page, 'link')
      await page.getByText('a linked picture').hover()
      await settle(page, 1200)
      notes.hoverCard = await page.locator('img[src*="picture.png"]').count()
      for (const x of [60, 200, 330, 470, 600])
        for (const y of [90, 180, 260]) await page.mouse.move(x, y, { steps: 3 })
    },
  },
  {
    name: 'a long list scrolled fast',
    mode: true,
    steps: async (page) => {
      await area(page, 'list')
      await page.getByTestId('list').evaluate(async (list) => {
        for (let top = 0; top <= list.scrollHeight; top += 190) {
          list.scrollTop = top
          await new Promise(requestAnimationFrame)
        }
        list.scrollTop = 0
      })
    },
  },
  {
    name: 'a video that autoplays',
    mode: true,
    steps: async (page, notes) => {
      await area(page, 'video')
      notes.video = await page.locator('video').evaluate((video) => ({
        loaded: video.readyState > 0,
        playing: !video.paused,
      }))
    },
  },
  { name: 'a real PDF in the viewer', mode: true, steps: (page) => area(page, 'pdf') },
  { name: 'an SVG file', mode: true, steps: (page) => area(page, 'svg') },
  {
    name: 'an ancestor still changing its visibility',
    mode: false,
    after: true,
    steps: async (page) => {
      await page.evaluate(() => (document.getElementById('slow').style.visibility = 'hidden'))
      await settle(page, 900)
      await page.evaluate(`document.getElementById('slow').style.visibility = 'visible'`)
      await page.waitForTimeout(100)
      await page.evaluate(`window.harness.setMode(true); ${MARK}`)
    },
  },
]

/** A public picture at low opacity: recorded to prove the meter sees it. */
export const FAINT = [0.02, 0.05, 0.1].flatMap((opacity) =>
  ['light', 'dark'].map((theme) => ({
    name: `meter sees magenta at ${opacity * 100}% over ${theme}`,
    mode: true,
    after: true,
    theme,
    steps: async (page) => {
      await page.evaluate(`window.harness.faint(${opacity}); ${MARK}`)
    },
  })),
)
