import assert from 'node:assert/strict'
import { createServer } from 'node:http'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect, useRef } from 'react'

import { AccountChangedError } from '../../electron/auth-session.ts'
import { backendFailure } from '../../electron/fetch-error.ts'

import type { AddressInfo } from 'node:net'

// Run with: cd apps/desktop && bun test src/mexerica/key-saves-offline.test.tsx
// The real screens and the real toast. The failure is a connection this computer really refused,
// worded by the main process and carried over IPC as in the app. Every key here is made up.

const { t } = await import('../i18n')
const dom = new Window({ url: 'https://chat.test/' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

async function refusedConnection(): Promise<Error> {
  const server = createServer()

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  await new Promise((resolve) => server.close(resolve))
  const warn = console.warn

  console.warn = () => {}
  try {
    await fetch(`http://127.0.0.1:${String(port)}/teams`)
  } catch (error) {
    return backendFailure(error, 'POST /teams', 'abcdefgh-1') as Error
  } finally {
    console.warn = warn
  }
  throw new Error('the connection was not refused')
}

const CHECK = 'Check your connection and try again.'
const SERVER_SAYS = 'The server says no to this one.'
const failures = {
  refused: await refusedConnection(),
  /** What a proxy answers while the server restarts: no code, and not a network error. */
  restarting: new Error('error code: 502'),
  server: new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ message: SERVER_SAYS, code: 'made_up_refusal' })}`,
  ),
  account: new AccountChangedError(),
  confirm: new Error('mexerica-vault-confirm-declined'),
}
let failure: Error = failures.refused
// What each bridge call answers; one not here fails with `failure`.
let answers: Record<string, unknown> = {}
const called: string[] = []

Object.assign(dom, {
  api: new Proxy(
    {},
    {
      has: () => true,
      get: (_target, name: string) => () => {
        called.push(name)
        // A listener answers with the way to stop it.
        if (/^on[A-Z]/u.test(name)) return () => {}
        if (name in answers) return Promise.resolve(answers[name])

        // Only the message crosses IPC, behind Electron's prefix.
        return Promise.reject(
          new Error(`Error invoking remote method '${name}': ${String(failure)}`),
        )
      },
    },
  ),
})

const { toastManager } = await import('../components/ui/toast')
const { queryClient } = await import('../lib/query/client')
const { CurrentUserContext } = await import('../hooks/useCurrentUser')
const { queryKeys } = await import('../lib/query/keys')
const { createRoot } = await import('react-dom/client')
const shown: string[] = []
const logged: string[] = []
const add = toastManager.add

toastManager.add = ((options: Parameters<typeof add>[0]) => {
  shown.push(`${String(options.title)} / ${String(options.description)}`)

  return add(options)
}) as typeof add
console.warn = (...args: unknown[]) => void logged.push(args.map(String).join(' '))

const mounted: { unmount: () => void }[] = []
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)))

afterEach(async () => {
  await act(async () => {
    for (const root of mounted.splice(0)) root.unmount()
  })
  document.body.innerHTML = ''
  queryClient.clear()
  shown.length = 0
  logged.length = 0
  called.length = 0
  answers = {}
  failure = failures.refused
})

async function mount(node: React.ReactNode) {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  mounted.push(root)
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext value={{ id: 'u1' } as never}>{node}</CurrentUserContext>
      </QueryClientProvider>,
    ),
  )
  await settle()
}

const fields = () => [...document.body.querySelectorAll('input')]

async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function submit() {
  await act(async () => {
    document.body
      .querySelector('form')!
      .dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      )
  })
  await settle()
}

async function press(label: string) {
  const button = [...document.body.querySelectorAll('button')].find((b) => b.textContent === label)

  assert.ok(button, `no "${label}" in: ${document.body.textContent ?? ''}`)
  assert.equal(button.disabled, false, `"${label}" is disabled`)
  await act(async () => button.click())
  await settle()
}

const KEY = 'sk-proj-SYNTHETICfixture0123456789abcdef'
const team = { id: 't1', name: 'Pomar', role: 'ADMINISTRATOR' } as never
const nothing = () => {}
const off = { thisDeviceId: null, devices: [] }
const on = { thisDeviceId: 'd1', devices: [{ id: 'd1', name: 'Mac', state: 'enrolled' }] }
const bridge = () => (window as unknown as { api: Record<string, () => Promise<never>> }).api

const { usePastedSecretGuard } = await import('./paste-secret/usePastedSecretGuard')

/** The composer's part of the guard: a paste becomes chips, a typed key is held at send. */
function Guard({ from }: { from: 'paste' | 'send' }) {
  const editor = useRef<HTMLDivElement>(null)
  const guard = usePastedSecretGuard(editor, nothing, 'draft')

  useEffect(() => {
    if (from === 'paste') guard.onPaste(KEY)
    else guard.hold(KEY, nothing)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div ref={editor} />
      {guard.chips}
      {guard.dialog}
    </>
  )
}

type Place = { name: string; title: string; offlineTitle?: string; save: () => Promise<void> }

const places: Place[] = [
  {
    name: 'API key',
    title: 'Could not use the API key',
    save: async () => {
      const { ApiKeyEntry } = await import('../views/settings/ApiKeyEntry')

      await mount(
        <ApiKeyEntry provider="codex" onSubmit={() => bridge().atlasSubmitRuntimeLoginCode()} />,
      )
      await type(fields()[0], KEY)
      await submit()
      assert.equal(fields()[0].value, '', 'the key is still cleared on purpose')
    },
  },
  {
    name: 'Vault item',
    title: 'Could not save the item',
    save: async () => {
      const { EntryForm } = await import('./vault-entries/EntryForm')

      await mount(<EntryForm type="login" onSaved={nothing} onCancel={nothing} />)
      await type(fields()[0], 'Banca do Caju')
      await submit()
      assert.equal(fields()[0].value, 'Banca do Caju', 'what was typed stays')
    },
  },
  {
    name: 'new team',
    title: 'Could not create team',
    save: async () => {
      const { CreateOrJoinTeamView } = await import('../views/CreateOrJoinTeamView')
      const { api } = await import('../api')

      await mount(
        <CreateOrJoinTeamView
          user={{ id: 'u1', name: 'Nina', email: 'nina@pomar.example' } as never}
          onClose={nothing}
          onJoin={async () => {}}
          onCreate={async (name) => {
            await api.atlasCreateTeam(name)
          }}
        />,
      )
      await type(fields()[0], 'Pomar')
      await submit()
    },
  },
  {
    name: 'new team in the first run',
    title: 'Could not create team',
    save: async () => {
      const { useWorkspaceActions } = await import('../views/onboarding/flow/use-join-options')
      const { api } = await import('../api')

      function FirstRun() {
        const { handleCreate } = useWorkspaceActions({
          workspaceName: 'Pomar',
          setCreating: nothing,
          setChatStep: nothing,
          onCreateWorkspace: (name: string) => api.atlasCreateTeam(name),
        } as never)

        return <button onClick={() => void handleCreate()}>Create</button>
      }
      await mount(<FirstRun />)
      await press('Create')
    },
  },
  {
    name: 'invitation',
    title: 'Invite failed',
    save: async () => {
      const { useMemberActions: memberActions } = await import('../views/members/useMemberActions')

      await memberActions({
        teamId: 't1',
        inviteEmail: 'leo@pomar.example',
        inviteRole: 'EDITOR',
        setInviteSubmitting: nothing,
      } as never).submitInvite({ preventDefault: nothing } as never)
    },
  },
  {
    name: 'instabox key',
    title: 'Could not replace the API key',
    save: async () => {
      const { ReplaceInstaboxKeyDialog } = await import('../views/ReplaceInstaboxKeyDialog')

      await mount(
        <ReplaceInstaboxKeyDialog
          teamId="t1"
          account={{ id: 'a1', name: 'Feira' }}
          onClose={nothing}
          onSaved={nothing}
        />,
      )
      await type(fields()[0], KEY)
      await submit()
    },
  },
  {
    name: 'Upstash account',
    title: 'Could not connect Upstash',
    save: async () => {
      const { submitUpstash } = await import('../views/bind-account/submit-saas')

      await submitUpstash(
        {
          upstashLabel: 'Feira',
          upstashEmail: 'nina@pomar.example',
          upstashApiKey: KEY,
          setSubmitting: nothing,
          reset: nothing,
        } as never,
        { teamId: 't1', onBound: nothing, onClose: nothing } as never,
      )
    },
  },
  {
    name: 'MCP server',
    title: 'Couldn’t save the MCP server',
    save: async () => {
      const { McpServerEditorDialog } =
        await import('../views/connector-info/McpServerEditorDialog')

      await mount(<McpServerEditorDialog teamId="t1" target="new" onClose={nothing} />)
      await type(fields()[0], 'feira-mcp')
      await type(fields()[1], 'https://feira.example/mcp')
      await press('Save')
    },
  },
  {
    name: 'sign-in step',
    title: 'Could not continue sign-in',
    save: async () => {
      const { RuntimeLoginStep } = await import('../views/settings/RuntimeLoginStep')

      await mount(
        <RuntimeLoginStep
          step={{ kind: 'input', message: 'Paste the key', secret: true } as never}
          submitted={false}
          onSubmit={() => bridge().atlasSubmitRuntimeLoginCode()}
        />,
      )
      await type(fields()[0], KEY)
      await submit()
    },
  },
  {
    name: 'sign-in code',
    title: 'Could not send the code',
    save: async () => {
      const { BrowserCodeEntry } = await import('../views/settings/BrowserCodeEntry')

      await mount(
        <BrowserCodeEntry
          provider="claude-code"
          url="https://claude.ai/oauth/authorize"
          submitted={false}
          onSubmit={() => bridge().atlasSubmitRuntimeLoginCode()}
        />,
      )
      await type(fields()[0], 'SYNTHETICcode0123456789#SYNTHETICstate')
      await submit()
    },
  },
  {
    name: 'Google client',
    title: 'Could not save the Google OAuth client',
    save: async () => {
      const { GoogleOAuthClientCard } = await import('../views/settings/GoogleOAuthClientCard')

      queryClient.setQueryData(queryKeys.teamGoogleClient('t1'), {
        clientId: null,
        composio: false,
        directOAuth: true,
      })
      await mount(<GoogleOAuthClientCard team={team} />)
      await type(fields()[0], 'feira.apps.googleusercontent.com')
      await type(fields()[1], KEY)
      await submit()
    },
  },
  {
    name: 'Recall.ai key',
    title: 'Could not save Recall.ai account',
    save: async () => {
      const { RecallByokCard } = await import('./meetings/RecallByokCard')
      const { recallAccountQueryKey } = await import('./meetings/recall-byok-types')

      queryClient.setQueryData(recallAccountQueryKey('t1'), { configured: false })
      await mount(<RecallByokCard team={team} />)
      await type(document.body.querySelector('input[type="password"]')!, KEY)
      await submit()
    },
  },
  {
    name: 'Grok routine key',
    title: 'Could not save the routine. Check the address and key.',
    save: async () => {
      const { GrokBell } = await import('./bot-bridge/GrokBell')

      await mount(
        <GrokBell
          bell={{ configured: false }}
          ready
          missed={false}
          teamId="t1"
          id="b1"
          refresh={async () => {}}
        />,
      )
      await type(fields()[0], 'https://grok.example/hook')
      await type(fields()[1], KEY)
      await submit()
      assert.equal(fields()[1].value, KEY, 'the key stays to try again')
    },
  },
  {
    name: 'authenticator code',
    title: 'That code didn’t work',
    // Nothing checked the digits, so the title does not blame them.
    offlineTitle: 'Could not send the code',
    save: async () => {
      const { TotpSetup } = await import('../views/settings/TotpSetup')

      await mount(
        <TotpSetup
          setup={{ secret: 'SYNTHETIC', otpauthUrl: 'otpauth://totp/Pomar' } as never}
          onEnabled={nothing}
          onCancel={nothing}
        />,
      )
      await type(fields()[0], '123456')
      await submit()
    },
  },
  {
    name: 'pasted key',
    title: 'Could not save it to the Vault',
    save: async () => {
      await mount(<Guard from="paste" />)
      await press('Save to Vault')
    },
  },
  {
    name: 'pasted key refused while saving',
    title: 'Could not save it to the Vault',
    save: async () => {
      answers = { vaultStatus: on, vaultItems: [] }
      await mount(<Guard from="paste" />)
      await press('Save to Vault')
      assert.ok(called.includes('vaultSet'))
    },
  },
  {
    name: 'key held at send',
    title: 'Could not save it to the Vault',
    save: async () => {
      await mount(<Guard from="send" />)
      await press('Save to Vault')
    },
  },
  {
    name: 'secret the Bot asked for',
    title: 'Could not save it to the Vault',
    save: () => secretCard(),
  },
]

async function secretCard(beforeSave = nothing) {
  const { VaultSecretCard } = await import('./vault-card/VaultSecretCard')
  const { ConnectCardContext } = await import('../components/agent/panel/connectCardContext')

  await mount(
    <ConnectCardContext value={{ send: nothing } as never}>
      <VaultSecretCard toolCallId="c1" name="FEIRA_KEY" reason="for the fair" state="open" />
    </ConnectCardContext>,
  )
  await type(fields()[0], KEY)
  beforeSave()
  await submit()
}

const noSecret = () => {
  assert.doesNotMatch([...shown, ...logged].join('\n'), /SYNTHETIC/u)
}

for (const { name, title, offlineTitle, save } of places) {
  test(`${name}: a refused connection says so once`, async () => {
    await save()
    assert.deepEqual(shown, [`${t(offlineTitle ?? title)} / ${CHECK}`])
    noSecret()
  })

  test(`${name}: the server's own reason still shows, once`, async () => {
    failure = failures.server
    await save()
    assert.deepEqual(shown, [`${t(title)} / ${SERVER_SAYS}`])
    noSecret()
  })

  test(`${name}: an account change stays quiet`, async () => {
    failure = failures.account
    await save()
    assert.deepEqual(shown, [])
    noSecret()
  })

  // This computer's own Codex rejects without a code too, and its sign-in already says why.
  const quiet = name === 'API key'

  test(`${name}: an answer without a code ${quiet ? 'is left to its sign-in' : 'says so once'}`, async () => {
    failure = failures.restarting
    await save()
    assert.deepEqual(shown, quiet ? [] : [`${t(offlineTitle ?? title)} / ${CHECK}`])
    noSecret()
  })
}

const TURN_ON = 'Turn on the Vault on this computer in Settings first.'
const TAKEN = 'A secret with this name already exists. Pick another name.'
const existing = [{ name: 'OPENAI_API_KEY', deviceIds: ['d1'], updatedAt: '2026-01-01' }]
const guards: [string, () => Promise<void>][] = [
  ['pasted key', places.find((p) => p.name === 'pasted key')!.save],
  ['key held at send', places.find((p) => p.name === 'key held at send')!.save],
]

for (const [name, save] of guards) {
  test(`${name}: with the Vault off, the message says to turn it on`, async () => {
    answers = { vaultStatus: off, vaultItems: [] }
    await save()
    assert.deepEqual(shown, [`Could not save it to the Vault / ${TURN_ON}`])
    noSecret()
  })

  test(`${name}: refusing this computer's confirmation stays quiet`, async () => {
    answers = { vaultStatus: on, vaultItems: [] }
    failure = failures.confirm
    await save()
    assert.ok(called.includes('vaultSet'))
    assert.deepEqual(shown, [])
  })
}

test('key held at send: a taken name is named as the reason', async () => {
  answers = { vaultStatus: on, vaultItems: existing }
  await guards[1][1]()
  assert.deepEqual(shown, [`Could not save it to the Vault / ${TAKEN}`])
  noSecret()
})

test('secret the Bot asked for: the Vault turned off since says to turn it on', async () => {
  // Whether it is on was not known yet when the card opened.
  await secretCard(() => {
    answers = { vaultStatus: off, vaultItems: [] }
  })
  assert.deepEqual(shown, [`Could not save it to the Vault / ${TURN_ON}`])
  noSecret()
})
