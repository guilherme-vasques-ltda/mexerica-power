import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { GoogleAccessState } from './googleAccessContract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { GoogleAccess, GoogleAccessFor } = await import('./GoogleAccess')
const { countryOptions, googleAccessView, validProjectId } = await import('./googleAccessContract')

const base: GoogleAccessState = {
  status: 'missing',
  termsVersion: 'v1',
  billing: 'unknown',
  privateAllowed: false,
}

async function mount(api: Record<string, unknown>, disabled = false) {
  queryClient.clear()
  Object.assign(dom, { api })
  const element = dom.document.createElement('div')
  const root = createRoot(element as unknown as HTMLElement)

  dom.document.body.append(element)
  await act(async () =>
    root.render(<GoogleAccess teamId="team" connectionId="conn" disabled={disabled} />),
  )
  await act(async () => new Promise((done) => setTimeout(done, 10)))
  const button = (text: string) =>
    [...element.querySelectorAll('button')].find((row) => row.textContent === text) as
      HTMLButtonElement | undefined

  return {
    element,
    button,
    click: async (text: string) => {
      const target = button(text)

      assert.ok(target, `no button ${text}`)
      await act(async () => target.click())
      await act(async () => new Promise((done) => setTimeout(done, 10)))
    },
    unmount: () => act(async () => root.unmount()),
  }
}

test('the view hides the block when the server lacks the feature and asks until declared', () => {
  assert.equal(googleAccessView(undefined), 'hidden')
  assert.equal(googleAccessView({ ...base, status: 'unavailable' }), 'hidden')
  assert.equal(googleAccessView(base), 'ask')
  assert.equal(googleAccessView({ ...base, status: 'revoked' }), 'ask')
  assert.equal(googleAccessView({ ...base, status: 'outdated' }), 'ask')
  assert.equal(googleAccessView({ ...base, status: 'declared' }), 'declared')
})

test('project IDs follow the Google Cloud rule and countries skip old aliases', () => {
  assert.ok(validProjectId('my-project-01'))
  assert.ok(!validProjectId('short'))
  assert.ok(!validProjectId('Upper-Case-1'))
  assert.ok(!validProjectId('1starts-with-digit'))
  assert.ok(!validProjectId('ends-with-hyphen-'))
  const codes = new Set(countryOptions('en').map((option) => option.value))

  assert.ok(codes.has('BR'))
  assert.ok(codes.has('GB'))
  for (const old of ['SU', 'UK', 'YU', 'UN', 'EU', 'ZZ']) assert.ok(!codes.has(old), old)
})

test('an unavailable server or a failed read keeps the legacy connection page', async () => {
  for (const read of [
    async () => ({ ...base, status: 'unavailable' }),
    async () => {
      throw new Error('offline')
    },
  ]) {
    const page = await mount({ googleAccessRead: read })

    assert.equal(page.element.textContent, '')
    await page.unmount()
  }
})

test('declaring sends the read revision and terms version with the answers', async () => {
  const sent: unknown[] = []
  const page = await mount({
    googleAccessRead: async (teamId: string, connectionId: string) => {
      assert.deepEqual([teamId, connectionId], ['team', 'conn'])

      return { ...base, status: 'outdated', revision: 'r7', termsVersion: 'v2' }
    },
    googleAccessDeclare: async (_team: string, _conn: string, declaration: unknown) => {
      sent.push(declaration)

      return {
        ...base,
        status: 'declared',
        revision: 'r8',
        termsVersion: 'v2',
        declaredAt: '2026-12-20T12:00:00Z',
        billing: 'declared-active',
        privateAllowed: true,
      }
    },
  })

  try {
    assert.match(page.element.textContent ?? '', /declaration text changed/)
    await page.click('Declare professional use')
    assert.equal(page.button('Declare')?.disabled, true)
    const boxes = [
      ...page.element.querySelectorAll<HTMLInputElement>('input[type=checkbox]'),
    ] as HTMLInputElement[]

    assert.equal(boxes.length, 4)
    for (const box of boxes) await act(async () => box.click())
    const project = page.element.querySelector('input[maxlength="30"]') as HTMLInputElement

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(project), 'value')?.set

      setter?.call(project, 'Bad')
      project.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    assert.ok(page.element.querySelector('[role="alert"]'))
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(project), 'value')?.set

      setter?.call(project, 'acme-research')
      project.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    assert.equal(page.element.querySelector('[role="alert"]'), null)
    assert.equal(page.button('Declare')?.disabled, true, 'country still missing')
    const country = page.element.querySelector('input[role="combobox"]') as HTMLInputElement

    await act(async () => {
      country.focus()
      country.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }) as unknown as Event,
      )
    })
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(country), 'value')?.set

      setter?.call(country, 'Brazil')
      country.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await act(async () => new Promise((done) => setTimeout(done, 20)))
    const brazil = [...dom.document.querySelectorAll('[role="option"]')].find(
      (item) => item.textContent === 'Brazil',
    ) as HTMLElement | undefined

    assert.ok(brazil, 'Brazil is offered')
    await act(async () => brazil.click())
    await page.click('Declare')
  } finally {
    await page.unmount()
  }
  assert.deepEqual(sent, [
    {
      revision: 'r7',
      termsVersion: 'v2',
      professional: true,
      adult: true,
      regionEligible: true,
      projectId: 'acme-research',
      countryCode: 'BR',
      billingActive: true,
    },
  ])
})

test('a declared connection shows the date and billing, and revoking sends the revision', async () => {
  const sent: unknown[] = []
  const page = await mount({
    googleAccessRead: async () => ({
      ...base,
      status: 'declared',
      revision: 'r3',
      declaredAt: '2026-12-20T12:00:00Z',
      billing: 'verified-inactive',
    }),
    googleAccessRevoke: async (_team: string, _conn: string, change: unknown) => {
      sent.push(change)

      return { ...base, status: 'revoked', revision: 'r4', revokedAt: '2026-12-21T12:00:00Z' }
    },
  })

  try {
    const text = page.element.textContent ?? ''

    assert.match(text, /Professional use declared on/)
    assert.match(text, /Billing on the project is off/)
    assert.match(text, /stay off for now/)
    await page.click('Revoke declaration')
    assert.deepEqual(sent, [{ revision: 'r3' }])
    assert.match(page.element.textContent ?? '', /You revoked the declaration on/)
    assert.ok(page.button('Declare professional use'))
  } finally {
    await page.unmount()
  }
})

const profile = (card: string, kind: 'card' | 'managed', instanceId: string) =>
  ({ card, kind, instanceId, runtimeId: `runtime-${instanceId}` }) as Parameters<
    typeof GoogleAccessFor
  >[0]['profile']

test('only a saved direct Google key connection with a team asks the server', async () => {
  const reads: string[] = []

  Object.assign(dom, {
    api: {
      googleAccessRead: async (_team: string, connectionId: string) => {
        reads.push(connectionId)

        return base
      },
    },
  })
  queryClient.clear()
  const element = dom.document.createElement('div')
  const root = createRoot(element as unknown as HTMLElement)

  dom.document.body.append(element)
  await act(async () =>
    root.render(
      <>
        <GoogleAccessFor profile={profile('openai', 'card', 'a')} teamId="team" disabled={false} />
        <GoogleAccessFor
          profile={profile('google', 'managed', 'b')}
          teamId="team"
          disabled={false}
        />
        <GoogleAccessFor profile={profile('google', 'card', 'c')} disabled={false} />
        <GoogleAccessFor profile={profile('google', 'card', 'd')} teamId="team" disabled={false} />
      </>,
    ),
  )
  await act(async () => new Promise((done) => setTimeout(done, 10)))
  assert.deepEqual(reads, ['d'])
  assert.match(element.textContent ?? '', /Declare professional use/)
  await act(async () => root.unmount())
})
