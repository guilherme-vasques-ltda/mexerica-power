import { describe, expect, test } from 'bun:test'

import { contarPost } from './contar-post'
import { installPackage } from './install'
import { fakePackageDeps, OWNER, packageArchive } from './test-support'
import { botPackageToolModule } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

// Expected sizes on X, as the twitter-text library gives them.
const X_CASES: [string, number][] = [
  ['ola mundo', 9],
  ['ação é não café', 15],
  ['cafe\u0301', 4],
  ['https://example.com', 23],
  ['veja https://example.com/a/very/long/path?x=1&y=2 agora', 34],
  ['fim https://example.com.', 28],
  ['(https://example.com)', 25],
  ['exemplo.com.br e loja.io/x', 49],
  ['Node.js e v2.0 ok', 17],
  ['mail a@b.com', 12],
  ['👍', 2],
  ['👍🏽', 2],
  ['👨\u200d👩\u200d👧\u200d👦', 2],
  ['👨\u200d🎤', 2],
  ['🇧🇷🇺🇸', 4],
  ['1\ufe0f\u20e3 #\ufe0f\u20e3', 5],
  ['❤\ufe0f', 2],
  ['❤', 2],
  ['©', 1],
  ['©\ufe0f', 2],
  ['® ™', 4],
  ['✅ feito ⭐', 11],
  ['🏴\udb40\udc67\udb40\udc62\udb40\udc65\udb40\udc6e\udb40\udc67\udb40\udc7f', 2],
  ['🏽', 2],
  ['中文かな한글', 12],
  ['“aspas” — travessão … €', 25],
  ['a\nb\n\nc', 6],
  ['क्\u200dष', 4],
  ['https://pt.wikipedia.org/wiki/Música fim', 27],
  ['preço:https://x.com/abc🎉', 31],
  ['中https://x.com中', 27],
  ['a'.repeat(281), 281],
  ['  com espaços  ', 11],
  ['ver exemplo.com/a, depois', 35],
  ['é https://a.io/b?q=1! sim', 30],
  ['[https://x.com/a]', 25],
  ["'loja.com.br'", 25],
]
const count = (rede: string, posts: string[]) =>
  (contarPost({ rede, posts }).structuredContent as { posts: { tamanho: number; passa: number }[] })
    .posts

describe('contar_post', () => {
  test.each(X_CASES)('counts %j as X does', (post, size) => {
    expect(count('x', [post])[0]?.tamanho).toBe(size)
  })

  test('each post of a thread gets its own limit and excess', () => {
    expect(
      contarPost({ rede: 'x', posts: ['oi', 'a'.repeat(283)] }).structuredContent,
    ).toMatchObject({
      rede: 'x',
      posts: [
        { post: 1, tamanho: 2, limite: 280, passa: 0 },
        { post: 2, tamanho: 283, limite: 280, passa: 3 },
      ],
    })
  })

  test('counts UTF-16 units for LinkedIn, so never fewer than the characters typed', () => {
    const posts = ['👍', '👨\u200d👩\u200d👧', 'cafe\u0301', 'a\r\nb', 'a'.repeat(3001)]

    expect(count('linkedin', posts).map(({ tamanho }) => tamanho)).toEqual([2, 8, 5, 3, 3001])
    expect(count('linkedin', posts).at(-1)).toMatchObject({ limite: 3000, passa: 1 })
  })

  test('refuses anything but a known network and 1 to 10 texts, without echoing them', () => {
    for (const args of [
      { rede: 'mastodon', posts: ['private'] },
      { rede: 'x', posts: [] },
      { rede: 'x', posts: Array.from({ length: 11 }, () => 'private') },
      { rede: 'x', posts: ['private'.repeat(2000)] },
      { rede: 'x', posts: 'private' },
      { rede: 'x', posts: ['private'], extra: 'private' },
    ]) {
      const result = contarPost(args)

      expect(result.isError).toBe(true)
      expect(JSON.stringify(result)).not.toContain('private')
    }
  })

  test('only the social packages have this tool', async () => {
    const deps = fakePackageDeps()
    const archive = packageArchive()
    const ctx = { sessionId: 'bot-a', teamId: 'team-a', userId: 'ana' } as PreviewToolContext

    await installPackage({ ...OWNER, botId: 'bot-b' }, archive, deps)
    const source = {
      application: 'mexerica-package' as const,
      packageId: 'gravatanga',
      version: '1.0.0',
    }

    await installPackage(OWNER, { ...archive, manifest: { ...archive.manifest, source } }, deps)
    const own = await botPackageToolModule(ctx, deps)
    const other = await botPackageToolModule({ ...ctx, sessionId: 'bot-b' }, deps)

    expect(own.definitions).toMatchObject([{ name: 'read_bot_package' }, { name: 'contar_post' }])
    expect(
      (await own.handlers(ctx).contar_post?.({ rede: 'x', posts: ['oi'] }))?.structuredContent,
    ).toMatchObject({ posts: [{ tamanho: 2 }] })
    expect(other.handlers({ ...ctx, sessionId: 'bot-b' })).not.toHaveProperty('contar_post')
    expect(JSON.stringify(other.definitions)).not.toContain('contar_post')
  })
})

test('counts an Instagram caption against 2,200', () => {
  const result = contarPost({ rede: 'instagram', posts: ['a'.repeat(2_201)] })
  const { text } = result.content[0] as { text: string }

  expect(JSON.parse(text)).toMatchObject({ posts: [{ tamanho: 2_201, limite: 2_200, passa: 1 }] })
})

test('counts a YouTube title against 100 and a description against 5,000', () => {
  for (const [rede, limite] of [
    ['youtube_titulo', 100],
    ['youtube_descricao', 5_000],
  ] as const) {
    const result = contarPost({ rede, posts: ['a'.repeat(limite + 1)] })
    const { text } = result.content[0] as { text: string }

    expect(JSON.parse(text)).toMatchObject({ posts: [{ limite, passa: 1 }] })
  }
})

test('measures a script in words and speaking time, with no limit on its length', () => {
  const twentyMinutes = 'palavra '.repeat(2_600)
  const result = contarPost({ rede: 'roteiro', posts: [twentyMinutes, 'Oi — tudo bem?'] })
  const { text } = result.content[0] as { text: string }

  expect(JSON.parse(text)).toEqual({
    rede: 'roteiro',
    posts: [
      { post: 1, palavras: 2_600, segundos: 1_200 },
      { post: 2, palavras: 3, segundos: 1 },
    ],
  })
  expect(contarPost({ rede: 'x', posts: [twentyMinutes] }).isError).toBe(true)
})
