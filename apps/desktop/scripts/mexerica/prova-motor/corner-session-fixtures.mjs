import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const origin = 'https://corner-session.example'
const scenarios = {
  'persistent-host': 'proof=fixture; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600',
  'persistent-domain': 'proof=fixture; Domain=corner-session.example; Path=/; Secure; Max-Age=3600',
  session: 'proof=fixture; Path=/; Secure; HttpOnly; SameSite=Lax',
  localStorage: '',
}

async function site(context, scenario) {
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const local = scenario === 'localStorage'
    const login = path === '/login'
    const headers = { 'Content-Type': 'text/html' }

    if (login && !local) headers['Set-Cookie'] = scenarios[scenario]
    const admitted = (await request.headerValue('cookie'))?.includes('proof=fixture')
    const body = local
      ? `<body data-login="no"><script>
          if (${JSON.stringify(login)}) localStorage.setItem('demo', 'fixture')
          if (localStorage.getItem('demo') === 'fixture') document.body.dataset.login = 'yes'
        </script></body>`
      : `<body data-login="${admitted ? 'yes' : 'no'}"></body>`

    await route.fulfill({ status: 200, headers, body })
  })
}

async function check(browser, scenario, state) {
  const context = await browser.newContext({ storageState: state })
  try {
    await site(context, scenario)
    const page = await context.newPage()

    await page.goto(`${origin}/account`)

    return (await page.locator('body').getAttribute('data-login')) === 'yes'
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch(
  process.argv[2] ? { executablePath: process.argv[2], headless: true } : { headless: true },
)
try {
  for (const name of Object.keys(scenarios)) {
    const original = await browser.newContext()
    let state

    try {
      await site(original, name)
      const page = await original.newPage()

      await page.goto(`${origin}/login`)
      await page.goto(`${origin}/account`)
      assert.equal(await page.locator('body').getAttribute('data-login'), 'yes')
      state = await original.storageState()
    } finally {
      await original.close()
    }
    const now = Date.now() / 1000
    const persistent = state.cookies.filter((cookie) => cookie.expires > now)

    assert.equal(await check(browser, name, { cookies: [], origins: [] }), false)
    const reopened = await check(browser, name, { cookies: persistent, origins: [] })
    const cookieSession = await check(browser, name, { cookies: state.cookies, origins: [] })
    const siteStorage = await check(browser, name, state)

    assert.equal(reopened, name.startsWith('persistent'))
    assert.equal(cookieSession, name !== 'localStorage')
    assert.equal(siteStorage, true)
    process.stdout.write(
      `${JSON.stringify({ fixture: name, reopened, cookieSession, siteStorage })}\n`,
    )
  }
} finally {
  await browser.close()
}
