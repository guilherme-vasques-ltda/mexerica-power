// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveProvider, liveAccounts } from './live-provider.ts'
import type { Events, Socket } from './live-transport.ts'

class MockSocket extends EventTarget {
  readonly sent: Record<string, unknown>[] = []
  readyState = 1
  bufferedAmount = 0

  send(data: string) {
    const message = JSON.parse(data)

    this.sent.push(message)
    if (message.setup) this.receive({ setupComplete: {} })
    if (message.type === 'session.update') this.receive({ type: 'session.updated' })
  }
  receive(data: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
  }
  close() {
    this.readyState = 3
  }
}

const quiet: Events = {
  audio() {},
  voice() {},
  done() {},
  disconnected() {},
  tool: async () => ({ ok: false, reason: 'failed' }) as const,
}

for (const provider of ['gemini_live', 'openai_realtime'] as const) {
  for (const credentialSource of ['cloud', 'byok'] as const) {
    const config: LiveConfig = {
      provider,
      credentialSource,
      voiceEnabled: true,
      videoEnabled: true,
      maxFps: 1,
    }

    test(
      provider + ' uses only ' + credentialSource + ' and isolates media to its WebSocket',
      async () => {
        const socket = new MockSocket()
        const calls: string[] = []
        const heard: Uint8Array[] = []
        const live = createLiveProvider({
          socket(url, protocols) {
            calls.push('socket')
            if (provider === 'gemini_live') {
              assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com')
              assert.ok(new URL(url).pathname.endsWith('BidiGenerateContentConstrained'))
              assert.equal(
                new URL(url).searchParams.get('access_token'),
                credentialSource === 'cloud' ? 'token-cloud' : 'token-byok',
              )
            } else {
              assert.equal(new URL(url).hostname, 'api.openai.com')
              assert.deepEqual(protocols, [
                'realtime',
                'openai-insecure-api-key.' +
                  (credentialSource === 'cloud' ? 'token-cloud' : 'token-byok'),
              ])
            }
            queueMicrotask(() => socket.dispatchEvent(new Event('open')))

            return socket as unknown as Socket
          },
          cloud: async (selected) => {
            assert.deepEqual(selected, config)
            calls.push('cloud')

            return Response.json({ provider, token: 'token-cloud' })
          },
          key: async (account) => {
            assert.equal(account, liveAccounts[provider])
            calls.push('key')

            return 'key-byok'
          },
          fetch: async (url, init) => {
            const headers = new Headers(init?.headers)

            calls.push('secret')
            if (provider === 'gemini_live') {
              assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens')
              assert.equal(headers.get('x-goog-api-key'), 'key-byok')

              return Response.json({ name: 'token-byok' })
            }
            assert.equal(url, 'https://api.openai.com/v1/realtime/client_secrets')
            assert.equal(headers.get('authorization'), 'Bearer key-byok')

            return Response.json({ value: 'token-byok' })
          },
        })
        const stream = await live(config, new AbortController().signal, {
          ...quiet,
          audio: (bytes) => heard.push(bytes),
        })

        assert.deepEqual(
          calls,
          credentialSource === 'cloud' ? ['cloud', 'socket'] : ['key', 'secret', 'socket'],
        )
        assert.ok(stream.audio(Uint8Array.of(1, 0, 2, 0)))
        assert.ok(stream.frame(Uint8Array.of(3, 0)))
        if (provider === 'gemini_live') {
          assert.match(JSON.stringify(socket.sent[1]), /audio\/pcm;rate=16000/)
          assert.match(JSON.stringify(socket.sent[2]), /image\/jpeg/)
          socket.receive({
            serverContent: {
              modelTurn: {
                parts: [{ inlineData: { data: 'AQACAA==', mimeType: 'audio/pcm;rate=24000' } }],
              },
            },
          })
        } else {
          const chunk = socket.sent[1]

          assert.equal(chunk.type, 'input_audio_buffer.append')
          assert.equal(Buffer.from(String(chunk.audio), 'base64').length, 6)
          assert.match(JSON.stringify(socket.sent[2]), /data:image\/jpeg;base64/)
          socket.receive({ type: 'response.created' })
          socket.receive({ type: 'response.output_audio.delta', delta: 'AQACAA==' })
        }
        assert.equal(heard[0]?.length, 4)
        stream.close()
        assert.equal(socket.readyState, 3)
      },
    )

    test(
      provider + ' fails closed for ' + credentialSource + ' without trying another source',
      async () => {
        const calls: string[] = []
        const live = createLiveProvider({
          socket: () => assert.fail('must not try a WebSocket'),
          cloud: async () => {
            calls.push('cloud')

            return Response.json({ error: provider + '_missing_key' }, { status: 503 })
          },
          key: async () => {
            calls.push('byok')

            return null
          },
        })

        await assert.rejects(live(config, new AbortController().signal, quiet), {
          code: provider + (credentialSource === 'byok' ? '_missing_key' : '_disconnected'),
        })
        assert.deepEqual(calls, [credentialSource])
      },
    )
  }
}

for (const provider of ['gemini_live', 'openai_realtime'] as const) {
  test(provider + ' translates rejected BYOK before WebSocket setup', async () => {
    const live = createLiveProvider({
      cloud: async () => assert.fail('cloud fallback'),
      key: async () => 'invalid-key',
      socket: () => assert.fail('rejected credentials must not open a WebSocket'),
      fetch: async () =>
        provider === 'gemini_live'
          ? Response.json({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 })
          : new Response(null, { status: 401 }),
    })

    await assert.rejects(
      live(
        {
          provider,
          credentialSource: 'byok',
          voiceEnabled: true,
          videoEnabled: false,
          maxFps: 0,
        },
        new AbortController().signal,
        quiet,
      ),
      { code: provider + '_invalid_key' },
    )
  })
}

for (const provider of ['gemini_live', 'openai_realtime'] as const)
  test(provider + ' is told how the steps of the Bot ended, one answer at a time', async () => {
    const socket = new MockSocket()
    const live = createLiveProvider({
      socket: () => {
        queueMicrotask(() => socket.dispatchEvent(new Event('open')))

        return socket as unknown as Socket
      },
      cloud: async () => Response.json({ provider, token: 'token-cloud' }),
      key: async () => null,
      fetch,
    })
    const config: LiveConfig = {
      provider,
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    }
    let dropped = 0
    const transport = await live(config, new AbortController().signal, {
      ...quiet,
      disconnected: () => dropped++,
    })
    const from = socket.sent.length

    if (provider === 'gemini_live') {
      assert.equal(transport.tell!('Status'), true)
      assert.deepEqual(socket.sent.slice(from), [{ realtimeInput: { text: 'Status' } }])
    } else {
      socket.receive({ type: 'response.created' })
      assert.equal(transport.tell!('Status'), true)
      assert.equal(socket.sent.length, from)
      socket.receive({ type: 'response.done' })
      assert.deepEqual(
        socket.sent.slice(from).map(({ type }) => type),
        ['conversation.item.create', 'response.create'],
      )
      assert.ok(JSON.stringify(socket.sent[from]).includes('Status'))
      socket.receive({
        type: 'error',
        error: { code: 'conversation_already_has_active_response' },
      })
    }
    assert.equal(dropped, 0)
    transport.close()
  })
