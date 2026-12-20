// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createCredentialFlow } from './credential-flow.ts'
import { credentialPage, credentialSlots, credentialTitle } from './credential-page.ts'
import { readFileSync } from 'node:fs'
import { setActiveLocale, setMessages } from '../../i18n.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

test('only the exact tested key can be saved, and a failed test invalidates the previous test', async () => {
  const writes: string[] = []
  const flow = createCredentialFlow({
    current: () => true,
    test: async (key) => key === 'fixture-good',
    save: async (key) => {
      writes.push(key)

      return true
    },
  })

  assert.equal(await flow.run('save', 'fixture-good'), 'untested')
  assert.equal(await flow.run('test', 'x'.repeat(2049)), 'invalid')
  assert.equal(await flow.run('test', '  fixture-good\n'), 'tested')
  assert.equal(await flow.run('save', 'fixture-changed'), 'untested')
  assert.equal(await flow.run('test', 'fixture-bad'), 'failed')
  assert.equal(await flow.run('save', 'fixture-good'), 'untested')
  assert.equal(await flow.run('test', 'fixture-good'), 'tested')
  assert.equal(await flow.run('save', 'fixture-good'), 'saved')
  assert.equal(await flow.run('save', 'fixture-good'), 'untested')
  assert.deepEqual(writes, ['fixture-good'])
})

test('cancel aborts the probe, rejects concurrent requests and blocks writes after reopening the account', async () => {
  let allowed = true
  let probeSignal: AbortSignal | undefined
  const probe = deferred<boolean>()
  const flow = createCredentialFlow({
    current: () => allowed,
    test: (_key, signal) => {
      probeSignal = signal

      return probe.promise
    },
    save: async () => assert.fail('no write'),
    remove: async () => assert.fail('no removal'),
  })
  const pending = flow.run('test', 'fixture-good')

  assert.equal(await flow.run('save', 'fixture-good'), 'denied')
  assert.equal(await flow.run('remove'), 'denied')
  allowed = false
  flow.close()
  assert.equal(probeSignal?.aborted, true)
  allowed = true
  probe.resolve(true)
  assert.equal(await pending, 'failed')
  assert.equal(await flow.run('save', 'fixture-good'), 'denied')
})

test('closing while revocation is pending prevents the eventual commit', async () => {
  const revocation = deferred<void>()
  const flow = createCredentialFlow({
    current: () => true,
    test: async () => true,
    save: async (_key, current) => {
      await revocation.promise
      if (current()) assert.fail('closed window did not revoke the write')

      return false
    },
  })

  assert.equal(await flow.run('test', 'fixture-good'), 'tested')
  const pending = flow.run('save', 'fixture-good')

  flow.close()
  revocation.resolve()
  assert.equal(await pending, 'failed')
})

test('six destinations use the same isolated page without a stored credential or page script', (t) => {
  const pt = JSON.parse(
    readFileSync(new URL('../../../../src/i18n/locales/pt-BR.json', import.meta.url), 'utf8'),
  )

  setMessages(pt)
  setActiveLocale('pt-BR')
  t.after(() => {
    setMessages({})
    setActiveLocale('en')
  })
  assert.equal(credentialSlots.length, 6)
  const titles = {
    byok: 'Chave da TypeSafe',
    openrouter: 'Chave do OpenRouter',
    gemini: 'Chave do Google',
    openai: 'Chave da OpenAI',
    gemini_live: 'Chave do Google',
    openai_realtime: 'Chave da OpenAI',
  }

  for (const slot of credentialSlots) {
    const html = decodeURIComponent(credentialPage(slot, true, true).split(',')[1])
    const actions = ['remove', 'test', 'cancel', 'save'].map((id) => html.indexOf(`id="${id}"`))

    assert.equal(credentialTitle(slot), titles[slot])
    assert.ok(html.includes(`<h1>${credentialTitle(slot)}</h1>`))
    assert.match(html, /lang="pt-BR"/)
    assert.match(html, /type="password"/)
    assert.match(html, /default-src 'none'/)
    assert.match(html, />Salvar</)
    assert.match(html, /aria-label="Colar"/)
    assert.match(html, /id="keys">Onde consigo a chave\?</)
    assert.match(html, /data-working="Chave funcionando\."/)
    assert.match(html, /id="test" disabled>Testar</)
    assert.ok(actions.every((index, at) => index > (actions[at - 1] ?? -1)))
    assert.doesNotMatch(html, /id="reuse"/)
    assert.doesNotMatch(html, /Jev|Realtime|Decisions|Credenciais|https?:\/\//)
    assert.match(html, /Chaveiro deste Mac/)
    if (slot === 'gemini_live' || slot === 'openai_realtime')
      assert.doesNotMatch(html, /Usada nas decisões rápidas do Skyberga\./)
    else assert.match(html, /Usada nas decisões rápidas do Skyberga\./)
    const markup = html.toLowerCase()

    assert.equal(markup.includes('<script'), false)
    assert.equal(markup.includes('<img'), false)
    assert.doesNotMatch(markup, /<input[^>]*value=/)
    // The colors come from the design tokens, for light and for dark.
    assert.match(html, /--action-primary:#B4530A/)
    assert.match(
      html,
      /prefers-color-scheme:dark\)\{:root\{color-scheme:dark;[^}]*--action-primary:#F58A1F/,
    )
  }
  const offer = decodeURIComponent(
    credentialPage('openai_realtime', false, false, true).split(',')[1],
  )

  assert.match(offer, /id="reuse"[^>]*>Usar a chave já salva</)
  assert.match(offer, /Conecte sua IA/)
})

test('reusing the saved key goes through main only, once, and never with a value from the page', async () => {
  let reads = 0
  let allowed = true
  const flow = createCredentialFlow({
    current: () => allowed,
    test: async () => true,
    save: async () => assert.fail('no typed key'),
    reuse: async (current) => {
      reads++

      return current()
    },
  })

  assert.equal(await flow.run('reuse', 'fixture-from-page'), 'denied')
  assert.equal(await flow.run('reuse'), 'saved')
  allowed = false
  assert.equal(await flow.run('reuse'), 'denied')
  assert.equal(reads, 1)
  const without = createCredentialFlow({
    current: () => true,
    test: async () => true,
    save: async () => true,
  })

  assert.equal(await without.run('reuse'), 'denied')
})
