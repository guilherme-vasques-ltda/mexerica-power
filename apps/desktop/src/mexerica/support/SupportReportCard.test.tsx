import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SupportReport } from '../../../shared/mexerica/support'

const ID = '6b140ad20bb2753991bd2a6e'
const calls: { name: string; args: unknown[] }[] = []
let capabilities = { supportTickets: 1 }
let report: SupportReport
let failing = false

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: () => {},
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

mock.module('./screenshots', () => ({
  screenshotBudget: () => 300_000,
  prepareScreenshot: async (file: { name: string }) =>
    file.name.endsWith('.sh') ? null : { base64: `jpeg-${file.name}`, url: 'blob:shot', bytes: 9 },
}))

const windowApi = {
  mexericaSupportCapabilities: async () => capabilities,
  mexericaSupportFacts: async () => ({ client: 'mexerica-desktop/0.172.0', platform: 'macos' }),
  mexericaSupportReport: async () => report,
  mexericaSupportDecide: async (...args: unknown[]) => {
    calls.push({ name: 'decide', args })
    if (failing) throw new Error('too soon')

    return {
      ...report,
      status: args[1] === 'send' ? 'sent' : 'dismissed',
      ...(args[1] === 'send' && capabilities.supportTickets > 1
        ? {
            progress: { state: 'received' },
            ...(args[2] ? { images: (args[2] as []).length } : {}),
          }
        : {}),
    }
  },
}

const { SupportReportToolPart } = await import('./SupportReportCard')
const { appName } = await import('../../../shared/mexerica/support')
const { queryClient } = await import('../../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

async function render() {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(SupportReportToolPart, {
        part: { input: { mexericaSupportReport: { reportId: ID } } },
      }),
    ),
  )
  await settle()
  const button = (label: string) => {
    const found = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(label),
    )

    assert.ok(found, label)

    return found as unknown as HTMLButtonElement
  }
  const click = async (label: string) => {
    const target = button(label)

    await act(async () => {
      target.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
  const type = async (selector: string, value: string, index = 0) => {
    const field = container.querySelectorAll(selector)[index] as unknown as
      HTMLInputElement | HTMLTextAreaElement

    assert.ok(field, selector)
    const setter = Object.getOwnPropertyDescriptor(
      field.tagName === 'TEXTAREA'
        ? dom.HTMLTextAreaElement.prototype
        : dom.HTMLInputElement.prototype,
      'value',
    )?.set

    await act(async () => {
      setter?.call(field, value)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }

  const pick = async (...names: string[]) => {
    const input = container.querySelector('input[type="file"]') as unknown as HTMLInputElement

    assert.ok(input, 'file input')
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: names.map((name) => ({ name })),
    })
    await act(async () => {
      input.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
  const toggle = async (index: number) => {
    const box = container.querySelectorAll('input[type="checkbox"]')[
      index
    ] as unknown as HTMLInputElement

    await act(async () => {
      box.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }

  return { text: () => container.textContent ?? '', click, type, pick, toggle, button, container }
}

beforeEach(() => {
  queryClient.clear()
  calls.length = 0
  capabilities = { supportTickets: 1 }
  failing = false
  report = {
    id: ID,
    sessionId: 'chat-1',
    kind: 'bug',
    title: 'The chat froze',
    description: 'After sending, the chat stopped scrolling. Contact: [e-mail]',
    steps: '1. Open 2. Send',
    runtime: 'claude-code',
    status: 'proposed',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
})

test('shows exactly what leaves, with the app facts, and only Send sends it', async () => {
  const card = await render()

  assert.match(card.text(), /Send to the Mexerica team/)
  assert.match(card.text(), /The chat froze.*hidden e-mail.*1\. Open 2\. Send/)
  assert.match(card.text(), /Mexerica Desktop 0\.172\.0 · macOS/)
  assert.doesNotMatch(card.text(), /nuphos|composio/i)
  assert.equal(calls.length, 0)
  await card.click('Send report')
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [ID, 'send'])
  assert.match(card.text(), /Sent to the Mexerica team\./)
})

test('dismissing sends nothing', async () => {
  const card = await render()

  await card.click("Don't send")
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [ID, 'dismiss'])
  assert.match(card.text(), /Nothing was sent/)
})

test('a refused send says so and keeps the card', async () => {
  failing = true
  const card = await render()

  await card.click('Send report')
  assert.ok(calls.some((c) => c.name === 'apiError'))
})

test('an expired card offers nothing to press', async () => {
  report = { ...report, expiresAt: new Date(Date.now() - 1000).toISOString() }
  const card = await render()

  assert.match(card.text(), /This card expired/)
  assert.equal(card.text().includes("Don't send"), false)
})

test('a server that does not take reports shows nothing', async () => {
  capabilities = { supportTickets: 0 }
  const card = await render()

  assert.equal(card.text(), '')
})

test('the app name reads as people say it', () => {
  assert.equal(appName('mexerica-desktop/0.172.0'), 'Mexerica Desktop 0.172.0')
  assert.equal(appName(null), null)
})

test('an older server takes no screenshots: the card offers none', async () => {
  const card = await render()

  assert.equal(card.text().includes('Add screenshot'), false)
})

test('a server that cleans reports with the shared rules says what it removed', async () => {
  capabilities = { supportTickets: 3 }
  const card = await render()

  assert.match(
    card.text(),
    /This is exactly what will be sent\. Your name in folders, passwords in links and keys were already removed\./,
  )
  assert.equal(card.text().includes('Secrets and personal data were hidden'), false)
})

test('an older server makes no promise about folders and links', async () => {
  capabilities = { supportTickets: 2 }
  const card = await render()

  assert.match(card.text(), /Secrets and personal data were hidden\./)
  assert.equal(card.text().includes('Your name in folders'), false)
})

test('only the screenshots the person marks go with the send', async () => {
  capabilities = { supportTickets: 2 }
  const card = await render()

  assert.match(card.text(), /Only the images you mark are sent/)
  await card.pick('a.png', 'run.sh', 'b.png')
  assert.ok(calls.length === 0)
  await card.toggle(0)
  await card.click('Send report')
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [ID, 'send', ['jpeg-b.png']])
  assert.match(card.text(), /Screenshots sent: 1\./)
  assert.match(card.text(), /Received by the Mexerica team\./)
})

test('the person follows the report until the fix reaches their app', async () => {
  capabilities = { supportTickets: 2 }
  report = { ...report, status: 'sent', progress: { state: 'in_review' } }
  assert.match((await render()).text(), /looking into it/)
  queryClient.clear()
  report = { ...report, progress: { state: 'resolved', fixedIn: '0.173.0' } }
  assert.match((await render()).text(), /Fixed in version 0\.173\.0\. Update the app/)
  queryClient.clear()
  report = { ...report, progress: { state: 'resolved', fixedIn: '0.172.0' } }
  assert.match((await render()).text(), /Your app already has it: try again/)
})

test('a sent report is read again at most once an hour, never on focus', async () => {
  const { supportReportQuery } = await import('./use-support')
  const query = supportReportQuery(ID, true)
  const state = (data: SupportReport) => ({ state: { data } })
  const sent = { ...report, status: 'sent' as const, progress: { state: 'received' as const } }
  const hour = 60 * 60 * 1000

  assert.equal(query.refetchOnWindowFocus, false)
  assert.equal(query.refetchOnReconnect, false)
  assert.equal(query.staleTime(state(sent)), hour)
  assert.equal(query.refetchInterval(state(sent)), hour)
  assert.equal(
    query.refetchInterval(state({ ...sent, progress: { state: 'resolved', fixedIn: '1.0.0' } })),
    false,
  )
  assert.equal(query.refetchInterval(state(report)), false)
})

test('an editable card lets the person cancel without sending and restores the server text', async () => {
  capabilities = { supportTickets: 4 }
  const card = await render()

  await card.click('Edit')
  assert.match(
    card.text(),
    /Edit the text\. Before sending, Mexerica hides passwords, keys and personal data again\./,
  )
  assert.match(card.text(), /Text in brackets marks what was hidden\. You can leave it as is\./)
  assert.equal(card.text().includes('hidden part is marked'), false)
  await card.type('input:not([type="file"])', 'A different title')
  await card.type('textarea', 'A different description long enough to send.', 0)
  await card.click('Cancel editing')
  assert.equal(calls.length, 0)
  assert.match(card.text(), /The chat froze/)
  assert.match(card.text(), /After sending, the chat stopped scrolling/)
  assert.equal(card.text().includes('A different'), false)
  assert.match(card.text(), /1 hidden part is marked in the text\./)
})

test('edit mode has no dismiss; cancelling then Don’t send sends nothing', async () => {
  capabilities = { supportTickets: 4 }
  const card = await render()

  await card.click('Edit')
  assert.equal(card.text().includes("Don't send"), false)
  assert.equal(card.text().includes('Cancel editing'), true)
  assert.equal(card.text().includes('Send report'), true)
  await card.type('textarea', 'A different description long enough to send.', 0)
  await card.click('Cancel editing')
  await card.click("Don't send")
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [ID, 'dismiss'])
})

test('editing then sending sends the edited text', async () => {
  capabilities = { supportTickets: 4 }
  const card = await render()

  await card.click('Edit')
  await card.type('input:not([type="file"])', 'New title here')
  await card.type('textarea', 'New description long enough to send.', 0)
  await card.type('textarea', '1. Do this', 1)
  await card.click('Send report')
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [
    ID,
    'send',
    undefined,
    {
      title: 'New title here',
      description: 'New description long enough to send.',
      steps: '1. Do this',
    },
  ])
})

test('send is disabled with the reason below the invalid field', async () => {
  capabilities = { supportTickets: 4 }
  const card = await render()

  await card.click('Edit')
  const title = card.container.querySelector(
    'input:not([type="file"])',
  ) as unknown as HTMLInputElement
  const description = card.container.querySelectorAll(
    'textarea',
  )[0] as unknown as HTMLTextAreaElement

  assert.equal(title.getAttribute('aria-invalid'), null)
  await card.type('textarea', 'Too short', 0)
  assert.equal(card.button('Send report').disabled, true)
  assert.equal(description.getAttribute('aria-invalid'), 'true')
  assert.match(description.className, /border-status-warning/)
  const descriptionReason = card.container.querySelector(
    `[id="${description.getAttribute('aria-describedby')}"]`,
  )

  assert.equal(descriptionReason?.textContent, 'Write at least 20 characters in the description.')
  assert.match(String(descriptionReason?.className), /text-\[12px\]/)
  assert.match(String(descriptionReason?.className), /text-status-warning/)
  await card.type('input:not([type="file"])', 'abc')
  assert.equal(title.getAttribute('aria-invalid'), 'true')
  assert.match(title.className, /border-status-warning/)
  const titleReason = card.container.querySelector(
    `[id="${title.getAttribute('aria-describedby')}"]`,
  )

  assert.equal(titleReason?.textContent, 'Write at least 5 characters in the title.')
})

test('an older server shows no edit button', async () => {
  capabilities = { supportTickets: 3 }
  const card = await render()

  assert.equal(card.text().includes('Edit'), false)
})

test('the card counts hidden parts and shows friendly chips in the read-only view', async () => {
  capabilities = { supportTickets: 4 }
  let card = await render()

  assert.match(card.text(), /1 hidden part is marked in the text\./)
  const chip = [...card.container.querySelectorAll('span')].find(
    (span) => span.textContent === 'hidden e-mail',
  )

  assert.ok(chip)
  assert.equal(chip.getAttribute('title'), 'hidden e-mail')
  assert.match(String(chip.className), /border-line-control/)
  assert.match(String(chip.className), /bg-surface-sunken/)
  assert.match(String(chip.className), /px-0\.5/)
  assert.equal(card.text().includes('[e-mail]'), false)
  queryClient.clear()
  report = { ...report, steps: 'Call [phone] or [CPF]' }
  card = await render()
  assert.match(card.text(), /3 hidden parts are marked in the text\./)
  queryClient.clear()
  report = { ...report, description: 'Nothing hidden in this text at all.', steps: '' }
  card = await render()
  assert.equal(card.text().includes('hidden part'), false)
  assert.equal(card.text().includes('hidden parts'), false)
})

test('each hidden kind reads as its friendly label', async () => {
  capabilities = { supportTickets: 4 }
  report = {
    ...report,
    title: 'Secret [REDACTED:github-token]',
    description:
      'Mail [e-mail] at [IP address], [phone], [CPF], [CNPJ], [card number], [•••], [hidden], [link with sign-in].',
    steps: '',
  }
  const card = await render()

  for (const label of [
    'hidden key',
    'hidden e-mail',
    'hidden address',
    'hidden phone',
    'hidden CPF',
    'hidden CNPJ',
    'hidden card',
    'hidden data',
    'hidden sign-in link',
  ])
    assert.ok(card.text().includes(label), label)
})

test('the bracket hint is shown only in edit mode and only when the server text has a placeholder', async () => {
  capabilities = { supportTickets: 4 }
  report = { ...report, description: 'Nothing hidden in this text at all.', steps: '' }
  const card = await render()

  assert.equal(card.text().includes('Text in brackets'), false)
  await card.click('Edit')
  assert.equal(card.text().includes('Text in brackets'), false)
})
