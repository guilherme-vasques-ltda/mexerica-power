import { describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

await import('../../i18n')
const dom = new Window({ url: 'https://elicitation.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { McpElicitationCard } = await import('./McpElicitationCard')
const { createRoot } = await import('react-dom/client')

describe('McpElicitationCard', () => {
  test('renders form fields, validates required fields, and submits validated content', async () => {
    const host = document.createElement('div') as unknown as HTMLElement

    document.body.append(host as never)
    const root = createRoot(host)
    const submitted: Record<string, unknown>[] = []
    let declined = 0

    await act(async () => {
      root.render(
        createElement(McpElicitationCard, {
          card: {
            id: 'elic-form-1',
            version: 1,
            mode: 'form',
            serverId: 'a'.repeat(24),
            serverName: 'github',
            toolName: 'create_release',
            message: 'Configure release parameters',
            fields: [
              { key: 'tag', type: 'string', label: 'Tag', description: '', required: true },
              {
                key: 'env',
                type: 'string',
                label: 'Environment',
                description: '',
                required: true,
                options: [
                  { value: 'staging', label: 'Staging' },
                  { value: 'prod', label: 'Production' },
                ],
              },
              {
                key: 'count',
                type: 'integer',
                label: 'Count',
                description: '',
                required: true,
                defaultValue: 2,
              },
              {
                key: 'draft',
                type: 'boolean',
                label: 'Draft',
                description: '',
                required: false,
                defaultValue: true,
              },
              {
                key: 'targets',
                type: 'array',
                label: 'Targets',
                description: '',
                required: true,
                options: [
                  { value: 'linux', label: 'Linux' },
                  { value: 'mac', label: 'macOS' },
                ],
              },
            ],
            revision: 1,
            createdAt: '2026-12-16T00:00:00.000Z',
            expiresAt: '2026-12-16T00:05:00.000Z',
          },
          more: 1,
          busy: false,
          onSubmitForm: (c) => submitted.push(c),
          onOpenUrlAndAccept: () => undefined,
          onDecline: () => {
            declined++
          },
        }),
      )
    })

    const form = host.querySelector('form')!

    // Submit without required fields -> shows alert, does not call onSubmitForm
    await act(async () => {
      form.dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      )
    })
    expect(submitted).toHaveLength(0)
    expect(host.querySelector('[role="alert"]')?.textContent).toBeTruthy()

    // Fill tag, select env via AppSelect, check Linux target
    const tagInput = host.querySelector('input[type="text"]') as HTMLInputElement
    const selectTrigger = host.querySelector('[role="combobox"]') as HTMLElement
    const checkboxes = [...host.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]
    const linuxCheckbox = checkboxes[1]!

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      setter?.call(tagInput, 'v2.0.0')
      tagInput.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      selectTrigger.click()
    })
    await act(async () => {
      const prodOption = [...document.body.querySelectorAll('[role="option"]')].find((el) =>
        el.textContent?.includes('Production'),
      ) as HTMLElement | undefined

      prodOption?.click()
      linuxCheckbox.click()
    })

    await act(async () => {
      form.dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      )
    })

    expect(submitted).toEqual([
      { tag: 'v2.0.0', env: 'prod', count: 2, draft: true, targets: ['linux'] },
    ])

    const declineBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Decline',
    )!

    await act(async () => {
      declineBtn.click()
    })
    expect(declined).toBe(1)

    await act(async () => root.unmount())
    host.remove()
  })

  test('URL mode never auto-opens on mount and requires explicit user click', async () => {
    const host = document.createElement('div') as unknown as HTMLElement

    document.body.append(host as never)
    const root = createRoot(host)
    const opened: string[] = []

    await act(async () => {
      root.render(
        createElement(McpElicitationCard, {
          card: {
            id: 'elic-url-1',
            version: 1,
            mode: 'url',
            serverId: 'a'.repeat(24),
            serverName: 'slack-mcp',
            message: 'Sign in with OAuth',
            url: 'https://slack.example.com/oauth?state=xyz',
            host: 'slack.example.com',
            revision: 1,
            createdAt: '2026-12-16T00:00:00.000Z',
            expiresAt: '2026-12-16T00:05:00.000Z',
          },
          more: 0,
          busy: false,
          onSubmitForm: () => undefined,
          onOpenUrlAndAccept: (u) => opened.push(u),
          onDecline: () => undefined,
        }),
      )
    })

    expect(opened).toEqual([])
    expect(host.textContent).toContain('slack-mcp')
    expect(host.textContent).toContain('slack.example.com')
    expect(host.textContent).toContain('https://slack.example.com/oauth?state=xyz')

    const openBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Open HTTPS link'),
    )!

    await act(async () => {
      openBtn.click()
    })
    expect(opened).toEqual(['https://slack.example.com/oauth?state=xyz'])

    await act(async () => root.unmount())
    host.remove()
  })

  test('converts format date-time inputs to ISO RFC3339 strings and rejects invalid values', async () => {
    const host = document.createElement('div') as unknown as HTMLElement

    document.body.append(host as never)
    const root = createRoot(host)
    const submitted: Record<string, unknown>[] = []

    await act(async () => {
      root.render(
        createElement(McpElicitationCard, {
          card: {
            id: 'elic-datetime-1',
            version: 1,
            mode: 'form',
            serverId: 'b'.repeat(24),
            serverName: 'calendar',
            message: 'Schedule window',
            fields: [
              {
                key: 'startAt',
                type: 'string',
                label: 'Start time',
                description: '',
                required: true,
                format: 'date-time',
              },
            ],
            revision: 1,
            createdAt: '2026-12-17T00:00:00.000Z',
            expiresAt: '2026-12-17T00:05:00.000Z',
          },
          more: 0,
          busy: false,
          onSubmitForm: (c) => submitted.push(c),
          onOpenUrlAndAccept: () => undefined,
          onDecline: () => undefined,
        }),
      )
    })

    const form = host.querySelector('form')!
    const input = host.querySelector('input[type="datetime-local"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    await act(async () => {
      setter?.call(input, 'not-a-date')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await act(async () => {
      form.dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      )
    })
    expect(submitted).toHaveLength(0)

    await act(async () => {
      setter?.call(input, '2026-12-17T10:30')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await act(async () => {
      form.dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      )
    })
    expect(submitted).toEqual([{ startAt: new Date('2026-12-17T10:30').toISOString() }])

    await act(async () => root.unmount())
    host.remove()
  })
})
