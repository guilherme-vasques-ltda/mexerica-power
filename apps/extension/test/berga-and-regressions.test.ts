// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { MexericaClient } from '../src/api/mexerica-client'
import { assignAttachmentTags } from '../src/panel/attachments'
import {
  applyChatSseFrame,
  createStreamTurnState,
  toChatWireMessage,
} from '../src/panel/chat-stream'
import {
  AVATAR_TINT_HEX,
  resolveBotAvatarSrc,
  resolveMexeriquinhaArt,
} from '../src/shared/bot-avatars'
import {
  enqueuePendingXMention,
  formatXThreadPrompt,
  normalizePendingXMentions,
  readPendingXMentions,
  removePendingXMention,
  sanitizeXMentionPayload,
  X_MENTION_STORAGE_KEY,
} from '../src/shared/x-mentions'

const extRoot = resolve(import.meta.dir, '..')

describe('BERGA end-to-end send & receive flow over real local HTTP server', () => {
  test('opens BERGA chat, sends user prompt, streams SSE reply, and loads generated downloads', async () => {
    const teamId = '65f000000000000000000001'
    const bergaSessionId = 'berga-sess-e2e-1'
    const capturedRequests: {
      method: string
      path: string
      body?: unknown
      headers: Record<string, string>
    }[] = []
    let downloadsReady = false

    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(req) {
        const url = new URL(req.url)
        const headers: Record<string, string> = {}

        req.headers.forEach((v, k) => {
          headers[k.toLowerCase()] = v
        })

        if (req.method === 'POST' && url.pathname === `/teams/${teamId}/berga/chat`) {
          const body = await req.json()

          capturedRequests.push({ method: 'POST', path: url.pathname, body, headers })

          return Response.json({ sessionId: bergaSessionId })
        }

        if (req.method === 'GET' && url.pathname === `/agent/conversations/${bergaSessionId}`) {
          capturedRequests.push({ method: 'GET', path: url.pathname, headers })

          return Response.json({
            title: 'BERGA',
            berga: true,
            activeRun: null,
            approvalCards: [],
            messages: [],
          })
        }

        if (req.method === 'POST' && url.pathname === '/agent/chat') {
          const body = (await req.json()) as { id: string; teamId: string; messages: unknown[] }

          capturedRequests.push({ method: 'POST', path: url.pathname, body, headers })
          downloadsReady = true

          const sse = [
            ': atlas-heartbeat\n\n',
            'data: {"type":"text-start"}\n\n',
            'data: {"type":"text-delta","delta":"Oi! Recebi sua mensagem no "}\n\n',
            'data: {"type":"text-delta","delta":"BERGA e já organizei os próximos passos."}\n\n',
            'data: {"type":"atlas-turn-complete"}\n\n',
            'data: {"type":"atlas-stream-done"}\n\n',
          ].join('')

          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream; charset=utf-8' },
          })
        }

        if (
          req.method === 'GET' &&
          url.pathname ===
            `/agent-sessions/${bergaSessionId}/teams/${teamId}/file-transfers/downloads`
        ) {
          capturedRequests.push({ method: 'GET', path: url.pathname, headers })

          return Response.json({
            groups: downloadsReady
              ? [
                  {
                    groupId: 'grp_berga_1',
                    direction: 'download',
                    status: 'ready',
                    files: [
                      {
                        id: 'f_1',
                        fileName: 'resumo-berga.pdf',
                        size: 24_500,
                        status: 'ready',
                      },
                    ],
                  },
                ]
              : [],
          })
        }

        return new Response('Not found', { status: 404 })
      },
    })

    try {
      const client = new MexericaClient(`http://127.0.0.1:${server.port}`, 'tok_session_1', 'pt-BR')

      // 1. Open BERGA default conversation
      const berga = await client.openBergaChat(teamId)

      expect(berga).toEqual({ sessionId: bergaSessionId })

      // 2. Load initial conversation state
      const conv = await client.getConversation(bergaSessionId, teamId)

      expect(conv.berga).toBe(true)
      expect(conv.messages).toEqual([])

      // 3. Send a user message to BERGA and consume real SSE reply
      const userMsg = toChatWireMessage({
        id: 'u_berga_1',
        role: 'user',
        parts: [{ type: 'text', text: 'Oi Berga, confirma que recebeu?' }],
      })
      let turnState = createStreamTurnState()
      const sendRes = await client.sendChatTurn({
        sessionId: bergaSessionId,
        teamId,
        streamId: 'stream_berga_1',
        messages: [userMsg],
        onFrame: (frame) => {
          turnState = applyChatSseFrame(turnState, frame, 'Aprovar')
        },
      })

      expect(sendRes).toEqual({ status: 'streamed' })
      expect(turnState.terminal).toBe('complete')
      expect(turnState.text).toBe(
        'Oi! Recebi sua mensagem no BERGA e já organizei os próximos passos.',
      )

      // 4. Verify downloads reload after completion
      const downloads = await client.listConversationDownloads(teamId, bergaSessionId)

      expect(downloads).toHaveLength(1)
      expect(downloads[0]!.files[0]!.fileName).toBe('resumo-berga.pdf')

      // 5. Verify exact auth & client headers sent to backend
      const bergaPost = capturedRequests.find((r) => r.path === `/teams/${teamId}/berga/chat`)
      const chatPost = capturedRequests.find((r) => r.path === '/agent/chat')

      expect(bergaPost?.headers['authorization']).toBe('Bearer tok_session_1')
      expect(bergaPost?.headers['x-atlas-client']).toBe('mexerica-chrome-extension')
      expect(bergaPost?.headers['x-atlas-locale']).toBe('pt-BR')
      expect(bergaPost?.body).toEqual({ locale: 'pt-BR' })
      expect((chatPost?.body as { id?: string })?.id).toBe(bergaSessionId)
    } finally {
      server.stop(true)
    }
  })

  test('openBergaChat handles 409 needsComputer and 403/404 gracefully', async () => {
    let nextStatus = 409
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch() {
        return Response.json(
          { error: { code: 'berga_runtime_required', message: 'Needs computer' } },
          { status: nextStatus },
        )
      },
    })

    try {
      const client = new MexericaClient(`http://127.0.0.1:${server.port}`, 'tok_1', 'pt-BR')

      expect(await client.openBergaChat('team_1')).toEqual({ needsComputer: true })
      nextStatus = 403
      expect(await client.openBergaChat('team_1')).toBeNull()
      nextStatus = 404
      expect(await client.openBergaChat('team_1')).toBeNull()
    } finally {
      server.stop(true)
    }
  })
})

describe('Mexeriquinha avatar catalog & security', () => {
  test('all 22 catalog arts exist in dist/brand/mexeriquinhas and unsafe URLs are rejected', () => {
    const catalog = JSON.parse(
      readFileSync(resolve(extRoot, '../../packages/mexeriquinhas/src/catalog.json'), 'utf8'),
    ) as { arts: string[] }

    expect(catalog.arts).toHaveLength(22)
    for (const art of catalog.arts) {
      const distAsset = join(extRoot, 'dist/brand/mexeriquinhas', `${art}.webp`)

      expect(existsSync(distAsset)).toBe(true)
    }
    expect(resolveMexeriquinhaArt({ sessionId: 'x', avatar: 'futurango' })).toBe('ceo')
    expect(resolveMexeriquinhaArt({ sessionId: 'x', avatar: 'ceo' })).toBe('pomarca')
    expect(resolveMexeriquinhaArt({ sessionId: 'x', avatar: 'pomarca' })).toBe('pomarca')
    expect(resolveMexeriquinhaArt({ sessionId: 'x', avatar: 'codaba' })).toBe('developer')
    expect(resolveMexeriquinhaArt({ sessionId: 'x', avatar: 'berga' })).toBe('berga')

    expect(Object.keys(AVATAR_TINT_HEX).sort()).toEqual([
      'lilac',
      'mint',
      'peach',
      'rose',
      'sage',
      'sand',
      'sky',
      'slate',
    ])

    // Must never allow javascript: or data: URLs as uploaded bot avatars
    const badJs = resolveBotAvatarSrc({ sessionId: 'b1', avatar: 'javascript:alert(1)' })
    const badData = resolveBotAvatarSrc({ sessionId: 'b1', avatar: 'data:text/html,<h1>x</h1>' })

    expect(badJs.uploaded).toBe(false)
    expect(badJs.src.startsWith('brand/mexeriquinhas/')).toBe(true)
    expect(badData.uploaded).toBe(false)
  })
})

describe('P1/P2 regressions: stable attachment tags & persistent X mention queue', () => {
  test('removing an earlier attachment preserves existing @img tags instead of shifting references', () => {
    const initial = assignAttachmentTags([
      { name: 'a.png', mimeType: 'image/png' },
      { name: 'b.png', mimeType: 'image/png' },
      { name: 'c.png', mimeType: 'image/png' },
    ])

    expect(initial.map((x) => x.tag)).toEqual(['@img1', '@img2', '@img3'])

    // Remove first image (a.png); b.png must stay @img2 and c.png must stay @img3
    const afterRemove = assignAttachmentTags(initial.slice(1))

    expect(afterRemove.map((x) => x.tag)).toEqual(['@img2', '@img3'])

    // Adding a new image gets @img4 without colliding with @img2 or @img3
    const afterAdd = assignAttachmentTags([
      ...afterRemove,
      { name: 'd.png', mimeType: 'image/png' },
    ])

    expect(afterAdd.map((x) => x.tag)).toEqual(['@img2', '@img3', '@img4'])
  })

  test('persistent X mention queue preserves multiple captures, supports legacy objects, and sanitizes untrusted payloads', async () => {
    const store: Record<string, unknown> = {}
    const g = globalThis as unknown as { chrome?: unknown }
    const prevChrome = g.chrome

    g.chrome = {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: store[key] }),
          set: async (obj: Record<string, unknown>) => {
            Object.assign(store, obj)
          },
          remove: async (key: string) => {
            delete store[key]
          },
        },
      },
    }

    try {
      const p1 = sanitizeXMentionPayload({
        replyText: '@mexerica resume',
        ask: 'resume',
        pageUrl: 'https://x.com/alice/status/1',
        posts: [{ authorHandle: '@alice', text: 'Post 1', url: '/alice/status/1' }],
        capturedAt: 100,
      })
      const p2 = sanitizeXMentionPayload({
        replyText: '@mexerica traduz',
        ask: 'traduz',
        pageUrl: 'https://twitter.com/bob/status/2',
        posts: [{ authorHandle: '@bob', text: 'Post 2', url: '/bob/status/2' }],
        capturedAt: 200,
      })

      expect(p1).not.toBeNull()
      expect(p2).not.toBeNull()
      expect(
        sanitizeXMentionPayload({
          replyText: '@mexerica oi',
          ask: 'oi',
          pageUrl: 'https://evil.example/phish',
          posts: [],
          capturedAt: 300,
        }),
      ).toBeNull()

      await enqueuePendingXMention({ id: 'm1', tabId: 10, payload: p1! })
      await enqueuePendingXMention({ id: 'm2', tabId: 20, payload: p2! })

      const queued = await readPendingXMentions()

      expect(queued.map((m) => m.id)).toEqual(['m1', 'm2'])

      await removePendingXMention('m1')
      const remaining = await readPendingXMentions()

      expect(remaining.map((m) => m.id)).toEqual(['m2'])

      await removePendingXMention('m2')
      expect(store[X_MENTION_STORAGE_KEY]).toBeUndefined()

      // Legacy single-object storage migration
      const legacy = normalizePendingXMentions({ id: 'legacy-1', tabId: 5, payload: p1! })

      expect(legacy).toHaveLength(1)
      expect(legacy[0]!.id).toBe('legacy-1')

      const prompt = formatXThreadPrompt(p1!, 'Resuma')

      expect(prompt).toContain('https://x.com/alice/status/1')
      expect(prompt).toContain('Post 1')
    } finally {
      g.chrome = prevChrome
    }
  })
})
