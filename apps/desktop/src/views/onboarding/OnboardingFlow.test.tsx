// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

type Consent = { version: string; accepted: boolean }

// What the backend says about this account's AI consent, and what saving it answers.
let read: () => Promise<Consent> = async () => ({ version: '1', accepted: false })
let save: () => Promise<Consent> = async () => ({ version: '1', accepted: true })
const saved: boolean[] = []

let domainTeams: () => Promise<unknown[]> = async () => []

mock.module('../../api', () => ({
  decideErrorToast: () => ({ action: 'show', description: '' }),
  api: {
    atlasListDiscoverableTeams: () => domainTeams(),
    authAIConsent: () => read(),
    authSetAIConsent: (accepted: boolean) => {
      saved.push(accepted)

      return save()
    },
    appOpenExternal: async () => {},
  },
}))
mock.module('../../app/accounts', () => ({ requestAddAccount: () => {} }))
mock.module('./WakeBergaStep', () => ({
  WakeBergaStep: () => createElement('div', null, 'Wake Berga for Richard Hendricks'),
}))

const { OnboardingFlow } = await import('./OnboardingFlow')
const { createRoot } = await import('react-dom/client')

const TOUR = /Wake Berga for Richard Hendricks/
const NOTICE = /Before you use AI agents/

type Props = Parameters<typeof OnboardingFlow>[0]

async function render(props: Partial<Props> = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  const display = (props: Partial<Props>) =>
    act(async () =>
      root.render(
        createElement(OnboardingFlow, {
          user: { id: 'user-1', name: 'Richard' } as never,
          dismissable: false,
          onClose: () => {},
          onCreateWorkspace: async () => ({ id: 'team-pied-piper' }) as never,
          pendingInvitations: [],
          onAcceptInvitation: async () => '',
          onJoinDiscoverableTeam: async () => {},
          onFinish: () => {},
          ...props,
        }),
      ),
    )

  await display(props)
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(
      (each) => (each as unknown as HTMLElement).textContent === label,
    ) as unknown as HTMLElement | undefined

  return {
    text: () => container.textContent ?? '',
    update: (next: Partial<Props>) => display({ ...props, ...next }),
    click: (label: string) =>
      act(async () => {
        const target = button(label)

        assert.ok(target, `a "${label}" button`)
        target.click()
      }),
    unmount: () => act(() => root.unmount()),
  }
}

test('without consent the AI notice shows and the tour does not', async () => {
  read = async () => ({ version: '1', accepted: false })
  const flow = await render()

  try {
    assert.match(flow.text(), NOTICE)
    assert.doesNotMatch(flow.text(), TOUR)
  } finally {
    await flow.unmount()
  }
})

test('Agree and continue saves consent, and only then opens the tour', async () => {
  read = async () => ({ version: '1', accepted: false })
  save = async () => ({ version: '1', accepted: true })
  saved.length = 0
  const flow = await render()

  try {
    await flow.click('Agree and continue')
    assert.deepEqual(saved, [true])
    assert.match(flow.text(), TOUR)
    assert.doesNotMatch(flow.text(), NOTICE)
  } finally {
    await flow.unmount()
  }
})

test('a save the backend does not accept, or that fails, keeps the notice up', async () => {
  read = async () => ({ version: '1', accepted: false })
  save = async () => ({ version: '2', accepted: false })
  const flow = await render()

  try {
    await flow.click('Agree and continue')
    assert.match(flow.text(), /Please update Mexerica to read the latest AI notice\./)
    assert.doesNotMatch(flow.text(), TOUR)

    save = async () => {
      throw new Error('Hooli firewall said no')
    }
    await flow.click('Agree and continue')
    assert.match(flow.text(), /Hooli firewall said no/)
    assert.doesNotMatch(flow.text(), TOUR)
  } finally {
    await flow.unmount()
  }
})

test('an account that already agreed goes straight to the tour', async () => {
  read = async () => ({ version: '1', accepted: true })
  const flow = await render()

  try {
    assert.match(flow.text(), TOUR)
    assert.doesNotMatch(flow.text(), NOTICE)
  } finally {
    await flow.unmount()
  }
})

test('a failed consent check blocks the tour until a retry succeeds', async () => {
  read = async () => {
    throw new Error('Pied Piper backend unreachable')
  }
  const flow = await render()

  try {
    assert.match(flow.text(), /Pied Piper backend unreachable/)
    assert.doesNotMatch(flow.text(), TOUR)
    assert.doesNotMatch(flow.text(), NOTICE)

    read = async () => ({ version: '1', accepted: false })
    await flow.click('Retry loading consent')
    assert.match(flow.text(), NOTICE)
    assert.doesNotMatch(flow.text(), TOUR)
  } finally {
    await flow.unmount()
  }
})

const invitation = (id: string, teamId: string, name: string) =>
  ({ id, teamId, inviteeEmail: 'nina@pomar.example', team: { id: teamId, name } }) as never
const accepted = async () => ({ version: '1', accepted: true })

test('an invited account joins what it picked and lands there, with no team of its own', async () => {
  read = accepted
  domainTeams = async () => [{ id: 'team-horta', name: 'Horta', memberCount: 3 }]
  const calls: string[] = []
  const flow = await render({
    pendingInvitations: [invitation('inv-1', 'team-feira', 'Feira do Pomar')],
    onAcceptInvitation: async (id) => {
      calls.push(`accept ${id}`)

      return 'team-feira'
    },
    onJoinDiscoverableTeam: async (id) => void calls.push(`join ${id}`),
    onFinish: (id) => calls.push(`finish ${String(id)}`),
  })

  try {
    assert.match(flow.text(), /Feira do Pomar/)
    assert.match(flow.text(), /Horta/)
    assert.doesNotMatch(flow.text(), TOUR)

    // Picking joins nothing yet.
    await flow.click('Join')
    await flow.click('Join')
    assert.deepEqual(calls, [])
    await flow.click('Continue')
    assert.deepEqual(calls, ['accept inv-1', 'join team-horta', 'finish team-feira'])
  } finally {
    await flow.unmount()
  }
})

test('an invitation that fails stays picked, and only a clean pass goes on', async () => {
  read = accepted
  domainTeams = async () => []
  let down = true
  const finished: unknown[] = []
  const flow = await render({
    pendingInvitations: [invitation('inv-1', 'team-feira', 'Feira do Pomar')],
    onAcceptInvitation: async () => {
      if (down) throw new Error('offline')

      return 'team-feira'
    },
    onFinish: (id) => finished.push(id),
  })

  try {
    await flow.click('Join')
    await flow.click('Continue')
    assert.deepEqual(finished, [])
    assert.match(flow.text(), /Selected/)
    down = false
    await flow.click('Continue')
    assert.deepEqual(finished, ['team-feira'])
  } finally {
    await flow.unmount()
  }
})

test('an invited account can still take a team of its own', async () => {
  read = accepted
  domainTeams = async () => {
    throw new Error('offline')
  }
  const flow = await render({
    pendingInvitations: [invitation('inv-1', 'team-feira', 'Feira do Pomar')],
  })

  try {
    await flow.click('Create a new team instead')
    assert.match(flow.text(), TOUR)
  } finally {
    await flow.unmount()
  }
})

test('an invitation takes precedence over discovery for the same team', async () => {
  read = accepted
  domainTeams = async () => [{ id: 't1', name: 'Pomar', memberCount: 3 }]
  const calls: string[] = []
  const flow = await render({
    pendingInvitations: [
      {
        id: 'i1',
        teamId: 't1',
        role: 'VIEWER',
        inviteeEmail: 'ana@pomar.example',
        team: { id: 't1', name: 'Pomar' },
      } as never,
    ],
    onAcceptInvitation: async (id) => {
      calls.push(id)

      return 't1'
    },
    onJoinDiscoverableTeam: async () => {
      calls.push('domain')
    },
  })

  try {
    assert.equal(flow.text().split('Pomar').length - 1, 1)
    assert.match(flow.text(), /Role: Viewer/)
    await flow.click('Join')
    await flow.click('Continue')
    assert.deepEqual(calls, ['i1'])
  } finally {
    await flow.unmount()
  }
})

test('only the invitations displayed before Berga count as seen', async () => {
  read = accepted
  domainTeams = async () => []
  const shown = new Set<string>()
  const first = invitation('i1', 't1', 'Pomar')
  const later = invitation('i2', 't2', 'Horta')
  const ui = await render({
    pendingInvitations: [first],
    onInvitationsShown: (items) => {
      for (const item of items) shown.add(item.id)
    },
  })

  try {
    assert.deepEqual([...shown], ['i1'])
    await ui.click('Create a new team instead')
    await ui.update({ pendingInvitations: [first, later] })
    assert.match(ui.text(), TOUR)
    assert.deepEqual([...shown], ['i1'])
  } finally {
    await ui.unmount()
  }
})

test('a changed path requires an explicit choice, even if the same team is still offered', async () => {
  read = accepted
  domainTeams = async () => [{ id: 't1', name: 'Pomar', memberCount: 3 }]
  const ui = await render()
  const invite = invitation('i1', 't1', 'Pomar')

  try {
    await ui.click('Join')
    await ui.update({ pendingInvitations: [invite] })
    assert.doesNotMatch(ui.text(), /Selected/)
    assert.match(ui.text(), /Invitation for/)
    await ui.click('Join')
    await ui.update({ pendingInvitations: [] })
    assert.doesNotMatch(ui.text(), /Selected|Invitation for/)
    assert.match(ui.text(), /your email domain/)
  } finally {
    await ui.unmount()
  }
})
