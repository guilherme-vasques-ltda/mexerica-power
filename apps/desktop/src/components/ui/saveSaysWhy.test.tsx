// A save the server never answered says why, once: the real screens, the real toast and a really
// refused connection, worded as the app's main process words it.
import assert from 'node:assert/strict'

import { MutationObserver, onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import { buildAtlasError } from '../../../electron/atlas/error.ts'
import { AccountChangedError } from '../../../electron/auth-session.ts'
import { backendFailure } from '../../../electron/fetch-error.ts'

import type { GoogleCalendarState } from '../../../shared/mexerica/google-calendar'
import type { SupportReport } from '../../../shared/mexerica/support'
import type { UserInfo } from '../../types'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://chat.test/' })
const TRY_AGAIN = 'Check your connection and try again.'

/** How a rejection reaches the window: Electron keeps the message and puts its own words before it. */
const overIpc = (error: unknown) =>
  new Error(`Error invoking remote method 'save': ${String(error as Error)}`)

/** A request to a port nobody listens on. */
async function refusedConnection() {
  const server = Bun.serve({ port: 0, fetch: () => new Response() })
  const { url } = server

  await server.stop(true)
  try {
    await fetch(url)
  } catch (error) {
    return overIpc(backendFailure(error, 'POST /save', 'abcdefgh-1'))
  }
  throw new Error('the connection was not refused')
}
const down = await refusedConnection()
/** A proxy in front of a stopped server: a page, with no code. */
const badGateway = overIpc(buildAtlasError('<html><h1>502 Bad Gateway</h1></html>'))
const accountChanged = overIpc(new AccountChangedError())
const notSignedIn = overIpc(new Error('Not signed in'))
const answered = overIpc(
  new Error('__ATLAS_API_ERROR__{"code":"name_taken","message":"This name is already in use."}'),
)

let failure = down
let saves = 0
const save = () => {
  saves += 1

  // Each request fails with an error of its own, as each IPC call does.
  return Promise.reject(new Error(failure.message))
}
const calls: Record<string, unknown> = {
  agentPostChannelMessage: save,
  agentCancelRuntime: save,
  agentCreateChannel: save,
  agentSetMessageReaction: save,
  atlasAcceptInvitation: save,
  atlasStartPersonalCredential: save,
  atlasUpdateTeamMemberRole: save,
  boxRename: save,
  instructionsSave: save,
  mexericaGoogleCalendarCalendars: () =>
    Promise.resolve([
      { id: 'main', name: 'Ana', color: null, primary: true, accessRole: 'owner', hidden: false },
    ]),
  mexericaGoogleCalendarCreateEvent: save,
  mexericaGoogleCalendarDeleteEvent: save,
  mexericaPostChannelVideo: save,
  mexericaSaveVoiceKey: save,
  mexericaSupportDecide: save,
  vaultPasswordNewKey: save,
  vaultShare: save,
  webhooksSave: save,
  // The main process answers a lost connection with a value here, not a rejection.
  mexericaProjects: () => {
    saves += 1

    return Promise.resolve({ ok: false, status: 0, message: 'Projects unavailable' })
  },
}
const pending = () =>
  new Promise<never>(() => {
    /* Any other request stays unanswered. */
  })
const api = new Proxy({} as Record<string, () => Promise<never>>, {
  get: (_target, key) => calls[String(key)] ?? pending,
})

Object.assign(dom, { api })
Object.defineProperty(dom.HTMLElement.prototype, 'offsetWidth', { get: () => 1200 })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
mock.module('../agent/panel/useVoiceDictation', () => ({
  useVoiceDictation: () => ({ available: false, phase: { kind: 'idle' }, start: () => undefined }),
}))

const { toast, toastManager } = await import('./toast')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { createRoot } = await import('react-dom/client')
const shown: string[] = []

toastManager.add = (options) => {
  shown.push(`${String(options.title)} / ${String(options.description)}`)

  return ''
}

let close = () => Promise.resolve()

afterEach(async () => {
  await close()
  queryClient.clear()
  failure = down
  saves = 0
  shown.length = 0
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function mount(node: ReactNode) {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  close = async () => {
    await act(async () => root.unmount())
    document.body.innerHTML = ''
  }
  await act(async () =>
    root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>),
  )
  await settle()
}
const fields = () =>
  [...document.body.querySelectorAll<HTMLInputElement>('input,textarea')].filter(
    (field) => field.type !== 'checkbox',
  )

async function type(field: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(name: string) {
  const button = [...document.body.querySelectorAll('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent)?.trim() === name,
  )

  assert.ok(button && !button.disabled, `${name} can be pressed`)
  await act(async () => button.click())
  await settle()
}
async function submit() {
  await act(async () => {
    document.body
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await settle()
}

async function saveInstruction() {
  const { InstructionEditorDialog } = await import('../../views/settings/InstructionEditorDialog')

  await mount(
    <InstructionEditorDialog
      target={{ kind: 'create', scope: 'personal' }}
      limits={{ titleChars: 100, contentChars: 8000, snippetsPerScope: 10, totalChars: 20_000 }}
      onClose={() => assert.fail('the dialog stays open')}
      onSubmit={() => api.instructionsSave()}
    />,
  )
  await type(fields()[0], 'My rule')
  await type(fields()[1], 'A long text I wrote')
  await click('Save')
  assert.deepEqual(
    fields().map((field) => field.value),
    ['My rule', 'A long text I wrote'],
  )
}

async function saveWebhook() {
  const { WebhookEditorDialog } = await import('../../views/settings/WebhookEditorDialog')

  await mount(
    <WebhookEditorDialog
      target={
        {
          id: 'w',
          name: 'Before',
          url: 'https://a.example/hook',
          events: ['task.reported'],
          headers: [],
        } as unknown as Parameters<typeof WebhookEditorDialog>[0]['target']
      }
      events={['task.reported']}
      onClose={() => assert.fail('the dialog stays open')}
      onSubmit={() => api.webhooksSave()}
    />,
  )
  await type(fields()[0], 'After')
  await click('Save')
  assert.equal(fields()[0].value, 'After')
}

async function createGroupChat() {
  const { NewGroupChatDialog } = await import('../sidebar/NewGroupChatDialog')

  await mount(
    <NewGroupChatDialog
      teamId="team"
      onClose={() => assert.fail('the dialog stays open')}
      onCreated={() => assert.fail('nothing was created')}
    />,
  )
  await type(fields()[0], 'Launch group')
  await submit()
  assert.equal(fields()[0].value, 'Launch group')
}

async function renameInline() {
  const { InlineRename } = await import('./inline-rename')

  function Name() {
    const [editing, setEditing] = useState(true)

    return (
      <InlineRename
        value="Old name"
        canEdit
        editing={editing}
        onEditingChange={setEditing}
        ariaLabel="Computer name"
        errorTitle="Could not rename computer"
        onSave={() => api.boxRename()}
      />
    )
  }

  await mount(<Name />)
  await type(fields()[0], 'New name')
  await act(async () => {
    fields()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await settle()
}

async function sendInChannel() {
  const { ChannelPane } = await import('../channels/ChannelPane')
  const { insertTextIntoEditor, readEditorText } = await import('../agent/panel/composerSerialize')
  const box = () => document.body.querySelector<HTMLDivElement>('[aria-label="Message"]')!

  localStorage.clear()
  queryClient.setQueryData(queryKeys.channel('team', 'a'), {
    detail: {
      sessionId: 'a',
      kind: 'channel',
      group: true,
      title: 'a',
      isOwner: true,
      faces: [],
      messages: [],
    },
    agents: [],
    revision: '1',
  })
  queryClient.setQueryData(queryKeys.agentSessions('team'), [])
  await mount(
    <ChannelPane
      teamId="team"
      channelId="a"
      user={{ id: 'me', name: 'Me' } as UserInfo}
      dockOpen={false}
      onOpenSession={() => undefined}
    />,
  )
  await act(async () => {
    insertTextIntoEditor(box(), 'Ship it on Friday', { appendToEnd: true })
    box().dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Send')
  assert.equal(readEditorText(box()), 'Ship it on Friday')
}

async function sendVideo() {
  const { armResponsesAttachments } = await import('../../mexerica/responses-attachments/handoff')
  const { postChannelVideo } =
    await import('../../mexerica/responses-attachments/post-channel-video')

  close = () => Promise.resolve()
  armResponsesAttachments(
    'a',
    ['/clip.mp4'],
    {} as never,
    {},
    {
      instanceId: 'i',
      model: 'm',
      botId: 'b',
    },
  )
  assert.equal(
    await postChannelVideo(['/clip.mp4'], { chatId: 'a', teamId: 'team', text: '' }),
    false,
  )
}

async function nameGroup() {
  const { NameDialog } = await import('../../mexerica/projects-area/dialogs')
  const { renameGroup } = await import('../../mexerica/projects/client')

  await mount(
    <NameDialog
      title="Rename group"
      initial="Before"
      onClose={() => assert.fail('the dialog stays open')}
      onSave={(name) => renameGroup('team', 'project', 'group', name)}
    />,
  )
  await type(fields()[0], 'After')
  await submit()
  assert.equal(fields()[0].value, 'After')
}

const googleCalendar = {
  accounts: [{ id: 'a1', email: 'ana@example.com', label: null, status: 'active' }],
} as unknown as GoogleCalendarState

async function saveCalendarEvent() {
  const { NewGoogleEvent } = await import('../../mexerica/calendar/NewGoogleEvent')

  await mount(
    <NewGoogleEvent
      teamId="team"
      day={new Date(2026, 11, 22)}
      state={googleCalendar}
      start={new Date(2026, 11, 22, 9)}
      onStart={() => assert.fail('the form stays open')}
    />,
  )
  const title = () => fields().find((field) => field.maxLength === 300)!

  await type(title(), 'Lunch')
  await submit()
  assert.equal(title().value, 'Lunch')
}

async function deleteCalendarEvent() {
  const { GoogleEventDetails } = await import('../../mexerica/calendar/GoogleEventDetails')
  const row = {
    google: {
      id: 'e1',
      source: 'google',
      accountId: 'a1',
      calendarId: 'main',
      calendarName: 'Ana',
      title: 'Lunch',
      start: '2026-12-22T09:00:00Z',
      end: '2026-12-22T10:00:00Z',
      allDay: false,
      location: null,
      attendees: [],
      recurring: false,
      canEdit: true,
      htmlLink: null,
    },
  } as unknown as Parameters<typeof GoogleEventDetails>[0]['row']

  await mount(
    <GoogleEventDetails
      row={row}
      teamId="team"
      timeZone="UTC"
      onDone={() => assert.fail('the event stays open')}
    />,
  )
  await click('Delete')
  await act(async () =>
    [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')].at(-1)!.click(),
  )
  await settle()
}

async function decideReport(button: string) {
  const { SupportReportCard } = await import('../../mexerica/support/SupportReportCard')

  await mount(
    <SupportReportCard
      report={
        {
          id: '6b140ad20bb2753991bd2a6e',
          kind: 'defect',
          status: 'proposed',
          title: 'Export fails',
          description: 'The export stops at half of the file.',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        } as unknown as SupportReport
      }
      facts={undefined}
      cleaned={false}
      editable
    />,
  )
  await click(button)
}

async function signInToLinear() {
  const { LinearConnect } = await import('../../mexerica/linear/LinearConnect')

  await mount(
    <LinearConnect
      teamId="team"
      capabilities={{ oauth: true, keys: true } as never}
      isAdmin={false}
      onStarted={() => assert.fail('the browser never opened')}
      onConnected={() => assert.fail('nothing was connected')}
    />,
  )
  await click('Sign in')
}

async function stopTurn() {
  const { usePanelQueueWatchdogs } = await import('../agent/panel/usePanelQueueWatchdogs')
  const { STOP_NOTICE_INTERVAL } = await import('../../mexerica/chat/stopAnnouncement')
  const tab = { id: 'a', sessionId: 'a', streaming: true, messages: [] }
  const tabs = { current: [tab] }

  function Panel() {
    const { stopActive } = usePanelQueueWatchdogs({
      activeId: 'a',
      activeTab: tab,
      panelRootRef: { current: null },
      setTabs: (change: (now: unknown[]) => unknown[]) => {
        tabs.current = change(tabs.current) as (typeof tab)[]
      },
      tabsRef: tabs,
      teamIdRef: { current: 'team' },
    } as unknown as Parameters<typeof usePanelQueueWatchdogs>[0])

    return <button onClick={stopActive}>Stop</button>
  }

  await mount(<Panel />)
  await click('Stop')
  assert.equal((tabs.current[0] as { phase?: unknown }).phase, null)
  await new Promise((resolve) => setTimeout(resolve, STOP_NOTICE_INTERVAL))
}

async function changeRole() {
  const { useMemberActions } = await import('../../views/members/useMemberActions')
  const member = { id: 'm', name: 'Ana', email: 'ana@example.com', role: 'VIEWER' }

  function Row() {
    const { buildRowMenu } = useMemberActions({
      teamId: 'team',
      currentUserId: 'me',
      actingRowKey: null,
      setActingRowKey: () => undefined,
      setMembers: () => assert.fail('the role stays as it was'),
    } as unknown as Parameters<typeof useMemberActions>[0])
    const menu = buildRowMenu({ kind: 'member', member } as unknown as Parameters<
      typeof buildRowMenu
    >[0])
    const item = menu.find(({ key }) => key === 'role-EDITOR') as { onSelect: () => void }

    return <button onClick={item.onSelect}>Make editor</button>
  }

  await mount(<Row />)
  await click('Make editor')
}

async function react() {
  const { setReaction, shownReactions } = await import('../reactions/reactionStore')
  const viewer = { id: 'me', name: 'Me', type: 'user' } as unknown as Parameters<
    typeof setReaction
  >[0]['viewer']

  close = () => Promise.resolve()
  await setReaction({ teamId: 'team', sessionId: 'a', viewer }, 'message', [], '👍', true)
  assert.deepEqual(shownReactions('a', 'message', []), [])
}

async function acceptInvitation() {
  const { TeamInvitationsTakeover } = await import('../TeamInvitationsPanel')

  await mount(
    <TeamInvitationsTakeover
      invitations={
        [
          { id: 'i', teamId: 'other', team: { name: 'Pomar' }, role: 'EDITOR' },
        ] as unknown as Parameters<typeof TeamInvitationsTakeover>[0]['invitations']
      }
      onAcceptInvitation={() => api.atlasAcceptInvitation()}
      onRejectInvitation={() => assert.fail('nothing was rejected')}
      onClose={() => assert.fail('the invitations stay open')}
      onContinue={() => assert.fail('no team was joined')}
    />,
  )
  await click('Accept')
}

for (const [press, run, title] of [
  ['stopping a turn', stopTurn, 'Could not send the stop request'],
  ['changing a role', changeRole, 'Role change failed'],
  ['a reaction', react, 'Could not save reaction'],
  ['accepting an invitation', acceptInvitation, 'Could not accept invitation'],
] as const)
  for (const [reason, error, said] of [
    ['without a connection says so, once', down, [`${title} / ${TRY_AGAIN}`]],
    ['behind a stopped server says so, once', badGateway, [`${title} / ${TRY_AGAIN}`]],
    ['stays quiet when the account changed meanwhile', accountChanged, []],
  ] as const)
    test(`${press} ${reason}`, async () => {
      failure = error
      await run()
      assert.equal(saves, 1)
      assert.deepEqual(shown, said)
    })

for (const [place, run, title] of [
  ['an instruction', saveInstruction, 'Couldn’t save the instruction'],
  ['a webhook', saveWebhook, 'Couldn’t save the webhook'],
  ['a group chat', createGroupChat, 'Could not create the group chat'],
  ['a name edited in place', renameInline, 'Could not rename computer'],
  ['a channel message', sendInChannel, 'Could not send the message'],
  ['a channel video', sendVideo, 'Could not send the message'],
  ['a group of a project', nameGroup, 'Could not save the group'],
  ['an event of a calendar', saveCalendarEvent, 'Could not save the event'],
  ['deleting an event of a calendar', deleteCalendarEvent, 'Could not delete the event'],
  ['a report to support', () => decideReport('Send report'), 'Could not send this report'],
  ['signing in to Linear', signInToLinear, 'Could not connect Linear'],
] as const)
  test(`${place} the server never answered says so, once`, async () => {
    await run()
    assert.equal(saves, 1)
    assert.deepEqual(shown, [`${title} / ${TRY_AGAIN}`])
  })

test('a report the person chose not to send does not claim that sending it failed', async () => {
  await decideReport("Don't send")
  assert.equal(saves, 1)
  assert.deepEqual(shown, [])
})

for (const [name, run] of [
  ['instruction', saveInstruction],
  ['channel message', sendInChannel],
] as const)
  test(`the ${name} stays quiet when the account changed or signed out meanwhile`, async () => {
    for (const gone of [accountChanged, notSignedIn]) {
      failure = gone
      await run()
      await close()
    }
    assert.equal(saves, 2)
    assert.deepEqual(shown, [])
  })

test('an answer of the server is still what the person reads', async () => {
  failure = answered
  await saveInstruction()
  assert.deepEqual(shown, ['Couldn’t save the instruction / This name is already in use.'])
})

test('any change says so once without a connection, and a failed read stays quiet', async () => {
  const connection = Object.getOwnPropertyDescriptor(navigator, 'onLine')
  const wifi = (on: boolean) => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => on })
    onlineManager.setOnline(on)
  }
  const change = (fallback?: string) =>
    new MutationObserver(queryClient, {
      mutationFn: async () => {
        saves += 1

        throw await refusedConnection()
      },
      onError: (error) => toast.apiError('Could not save', error, { fallback }),
    })
      .mutate()
      .catch(() => undefined)

  try {
    wifi(false)
    await change()
    await change('Finish your tasks first.')
    assert.deepEqual(shown, Array(2).fill(`Could not save / ${TRY_AGAIN}`))
    wifi(true)
    await settle()
    assert.equal(saves, 2)
    shown.length = 0
    await change('Finish your tasks first.')
    // A read that failed is not a change: it says nothing by itself, as before.
    toast.apiError('Could not load', await refusedConnection())
    assert.deepEqual(shown, ['Could not save / Finish your tasks first.'])
  } finally {
    wifi(true)
    if (connection) Object.defineProperty(navigator, 'onLine', connection)
    else Reflect.deleteProperty(navigator, 'onLine')
  }
})

test('sharing a Vault item says to check the connection, and the item stays as it was', async () => {
  const { VaultItems } = await import('../../views/settings/VaultItems')
  const device = (id: string, name: string) => ({
    id,
    name,
    state: 'enrolled' as const,
    computer: false,
    fingerprint: id,
  })

  calls.vaultItems = () =>
    Promise.resolve([
      { name: 'github-token', updatedAt: '2026-12-01T00:00:00.000Z', deviceIds: ['mac'] },
    ])
  await mount(
    <VaultItems
      userId="me"
      thisDeviceId="mac"
      devices={[device('mac', 'This Mac'), device('studio', 'Studio Mac')]}
    />,
  )
  const pickers = document.body.querySelectorAll<HTMLElement>('[aria-haspopup="dialog"]')

  await act(async () => pickers[pickers.length - 1].click())
  await settle()
  const studio = () =>
    document.body.querySelector<HTMLElement>('[role="checkbox"][aria-label="Studio Mac"]')!

  await act(async () => studio().click())
  await settle()
  assert.equal(saves, 1)
  assert.match(
    document.body.textContent,
    /Could not update sharing: Check your connection and try again\./,
  )
  assert.doesNotMatch(document.body.textContent, /remote method|request failed/i)
  assert.equal(studio().getAttribute('aria-checked'), 'false')
})

test('a confirmation keeps its window open with the reason in plain words', async () => {
  const { AppAlertDialog } = await import('./alert-dialog')
  const remove = () => new MutationObserver(queryClient, { mutationFn: save }).mutate()

  for (const [reason, words] of [
    [down, TRY_AGAIN],
    [answered, 'This name is already in use.'],
  ] as const) {
    failure = reason
    await mount(
      <AppAlertDialog
        open
        title="Delete file"
        description="This cannot be undone."
        confirmLabel="Delete"
        onConfirm={remove}
        onClose={() => assert.fail('the window stays open')}
      />,
    )
    await click('Delete')
    assert.ok(document.body.textContent.includes(words), document.body.textContent)
    assert.doesNotMatch(document.body.textContent, /remote method|request failed/i)
    await close()
  }
})

test('a Vault key this computer could not make says so, and what was typed stays', async () => {
  const { VaultPasswordForm } = await import('../../mexerica/vault-password/VaultPasswordForm')

  await mount(
    <VaultPasswordForm
      changing={false}
      onDone={() => assert.fail('nothing was saved')}
      onCancel={() => undefined}
    />,
  )
  await type(fields()[0], 'typed before')
  await click('Use a generated key instead (more secure)')
  assert.deepEqual(shown, ['Something went wrong. Try again. / undefined'])
  assert.equal(fields()[0].value, 'typed before')
})

test('a typed key stays in its field until it is saved, and nowhere else', async () => {
  const { VoiceKeyRow } = await import('../../mexerica/voice/VoiceKeys')
  const { VOICE_KEY_VAULT } = await import('../../mexerica/voice/use-voice')
  const cached = () =>
    JSON.stringify([
      queryClient
        .getMutationCache()
        .getAll()
        .map(({ state }) => state),
      queryClient
        .getQueryCache()
        .getAll()
        .map(({ state }) => state.data),
      { ...localStorage },
    ])

  await mount(
    <VoiceKeyRow
      userId="me"
      provider="openai"
      vault={VOICE_KEY_VAULT}
      name="OpenAI"
      saved={undefined}
    />,
  )
  await type(fields()[0], ' typed-key ')
  await click('Save')
  assert.equal(saves, 1)
  assert.equal(shown.length, 1)
  assert.equal(fields()[0].value, ' typed-key ')
  assert.doesNotMatch(cached() + shown.join(), /typed-key/)

  const sent: unknown[] = []
  const answer = Promise.withResolvers<unknown>()

  calls.mexericaSaveVoiceKey = (...args: unknown[]) => {
    sent.push(args)

    return answer.promise
  }
  try {
    await click('Save')
    assert.deepEqual(sent, [['openai', 'typed-key']])
    // What is typed while the first key is on its way is another key: it stays.
    await type(fields()[0], 'second-key')
    answer.resolve({ provider: 'openai', last4: '-key', status: 'ok', checkedAt: null })
    await settle()
    assert.equal(fields()[0].value, 'second-key')
    await type(fields()[0], 'typed-key')
    await click('Save')
    assert.equal(fields()[0].value, '')
    assert.doesNotMatch(cached(), /typed-key|second-key/)
  } finally {
    calls.mexericaSaveVoiceKey = save
  }
})
