import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import type {
  CornerBrowserAction,
  CornerBrowserState,
} from '../../../../shared/mexerica/skyberga-corner.ts'
import type { CornerCopy } from './CornerBrowserChrome.tsx'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { CornerBrowserChrome } = await import('./CornerBrowserChrome.tsx')
const copy: CornerCopy = {
  title: 'Navegador no canto',
  working: 'Digitando',
  paused: 'Pausado',
  needsYou: 'Preciso de você',
  manual: 'Você está no controle',
  manualHint: 'Só volto a ver a página quando você devolver.',
  loginHint: 'Entre na sua conta.',
  loginAgain: 'Este site pede para entrar de novo sempre que o navegador fecha.',
  handoff: 'Assuma o controle para terminar este passo no site.',
  stopped: 'Parei',
  done: 'Concluído',
  pause: 'Pausar',
  resume: 'Continuar',
  stop: 'Parar',
  close: 'Fechar',
  expand: 'Expandir',
  shrink: 'Recolher',
  take: 'Assumir o controle',
  login: 'Entrar na conta',
  return: 'Devolver',
  yes: 'Sim',
  no: 'Não',
  copy: 'Copiar',
  openPage: 'Abrir página',
}

async function mount(
  state: CornerBrowserState,
  exercise: (
    button: (name: string) => void,
    text: () => string,
    key: (button: string, key: string) => boolean,
  ) => void | Promise<void>,
  focusWarning?: string,
) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const actions: CornerBrowserAction[] = []

  dom.document.body.append(container)

  try {
    await act(() =>
      root.render(
        <CornerBrowserChrome
          view={{ state, site: 'Pousada', host: 'example.org', expanded: true }}
          copy={copy}
          focusWarning={focusWarning}
          onAction={(action) => actions.push(action)}
        />,
      ),
    )
    await exercise(
      (name) => {
        const control = [...container.querySelectorAll('button')].find(
          (button) => (button.getAttribute('aria-label') ?? button.textContent) === name,
        )

        assert.ok(control, name)
        control.click()
      },
      () => container.textContent ?? '',
      (name, key) => {
        const control = [...container.querySelectorAll('button')].find(
          (button) => button.textContent === name,
        )

        assert.ok(control, name)

        return control.dispatchEvent(
          new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        )
      },
    )

    return actions
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
}

test('the question uses its own ticket and retains pause and stop', async () => {
  const actions = await mount(
    {
      mode: 'asking',
      question: {
        id: 'ticket',
        title: 'Enviar para Pousada?',
        timeout: 'Sem resposta, não envio.',
      },
    },
    (button, text) => {
      assert.match(text(), /Enviar para Pousada\?/u)
      button('Não')
      button('Sim')
      button('Pausar')
      button('Parar')
    },
  )

  assert.deepEqual(actions, [
    { type: 'answer', id: 'ticket', yes: false },
    { type: 'answer', id: 'ticket', yes: true },
    { type: 'pause' },
    { type: 'stop' },
  ])
})

test('the focus warning belongs only to the current send question', async () => {
  const state: CornerBrowserState = {
    mode: 'asking',
    question: {
      id: 'current',
      title: 'Send this message?',
      timeout: 'Without an answer in one minute, nothing is sent.',
      send: { site: 'example.org', to: 'Example', message: 'Hello' },
    },
  }
  const warning = /Bring Mexerica to the front and try again/u

  await mount(state, (_button, text) => assert.match(text(), warning), 'current')
  await mount(state, (_button, text) => assert.doesNotMatch(text(), warning), 'previous')
  assert.deepEqual(
    await mount(state, (_button, _text, key) => {
      assert.equal(key('Send message', 'Enter'), false)
      assert.equal(key('Send message', ' '), true)
    }),
    [],
  )
  assert.deepEqual(
    await mount(
      state,
      async (button) => {
        await act(() => new Promise((resolve) => setTimeout(resolve, 720)))
        const send = [...dom.document.querySelectorAll('button')].find(
          (item) => item.textContent === 'Send message',
        )

        assert.ok(send)
        send.focus()
        assert.equal(dom.document.activeElement, send)
        button('Send message')
        assert.notEqual(dom.document.activeElement, send)
      },
      'current',
    ),
    [{ type: 'answer', id: 'current', yes: true }],
  )
})

test('login and manual control do not show an approval or resume button', async () => {
  assert.deepEqual(
    await mount({ mode: 'login' }, (button, text) => {
      assert.match(text(), /Preciso de você/u)
      assert.doesNotMatch(text(), /Continuar|Sim/u)
      button('Entrar na conta')
    }),
    [{ type: 'take' }],
  )
  assert.deepEqual(
    await mount({ mode: 'manual' }, (button, text) => {
      assert.match(text(), /Você está no controle/u)
      assert.doesNotMatch(text(), /Continuar|Sim/u)
      button('Devolver')
    }),
    [{ type: 'return' }],
  )
})

test('a site that did not keep its entry explains why the person is signing in again', async () => {
  await mount({ mode: 'login', again: true }, (button, text) => {
    assert.match(text(), /Este site pede para entrar de novo sempre que o navegador fecha\./u)
    button('Entrar na conta')
  })
})

test('the handoff does not offer approval or say the action finished', async () => {
  const actions = await mount({ mode: 'handoff' }, (button, text) => {
    assert.match(text(), /Assuma o controle para terminar este passo no site/u)
    assert.doesNotMatch(text(), /Concluído|Continuar|Sim/u)
    button('Assumir o controle')
  })

  assert.deepEqual(actions, [{ type: 'take' }])
})

test('a stopped request offers close and opening its existing page without saying it sent', async () => {
  assert.deepEqual(
    await mount(
      { mode: 'stopped', result: 'O pedido não foi enviado.', canOpenPage: true },
      (button, text) => {
        assert.match(text(), /O pedido não foi enviado\./u)
        button('Abrir página')
        button('Fechar')
      },
    ),
    [{ type: 'open-page' }, { type: 'close' }],
  )
})
