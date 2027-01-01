import { describe, expect, test } from 'bun:test'

import { botPackageToolModule } from '@/mexerica/bot-packages/tools'

import { REPLY_IMAGE_PREFIX } from './deliver'
import { screenHandlers } from './tool'

import type { DrawAnswer, DrawingHosts, DrawPlace } from './device'
import type { ScreenDeps } from './tool'
import type { PackageDeps } from '@/mexerica/bot-packages/context'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = { userId: 'u', teamId: 't', sessionId: 'bot' } as PreviewToolContext
const bot = { teamId: 't', sessionId: 'bot', userId: 'u' }
const ready: DrawingHosts = { ready: ['d1'], state: 'ready' }
const drawn: DrawAnswer = { png: Buffer.from('png'), warnings: [] }

function deps(changes: Partial<ScreenDeps> = {}): ScreenDeps {
  let group = 0

  return {
    turn: () => Promise.resolve(true),
    bot: () => Promise.resolve(bot),
    hosts: () => Promise.resolve(ready),
    draw: () => Promise.resolve(drawn),
    photos: () => Promise.resolve([]),
    share: () => Promise.resolve(String(++group).padStart(24, '0')),
    keep: () => Promise.resolve('saved'),
    now: () => 0,
    ...changes,
  }
}

async function run(args: Record<string, unknown>, changes: Partial<ScreenDeps> = {}) {
  const result = await screenHandlers(ctx, deps(changes)).desenhar_telas!(args)
  const { text } = result.content[0] as { text: string }

  return { error: result.isError === true, text }
}
const screens = (count: number) => ({
  tamanho: '1080x1350',
  telas: Array.from({ length: count }, (_, at) => `<p>${String(at + 1)}</p>`),
})

type Drawn = {
  telas: { tela: number; imagem: string; avisos: unknown[] }[]
  falharam: { tela: number; motivo: string }[]
  arquivos: string
}

describe('desenhar_telas', () => {
  test('answers each screen with a reply image the apps recognize', async () => {
    const { telas, falharam } = JSON.parse((await run(screens(20))).text) as Drawn

    expect(telas).toHaveLength(20)
    expect(falharam).toEqual([])
    expect(telas[0]!.imagem).toBe(`![tela 1](${REPLY_IMAGE_PREFIX}${'1'.padStart(24, '0')})`)
    // The form the apps and the server read as a file of this server.
    expect(telas[0]!.imagem).toMatch(
      /^!\[[^\]]*\]\(https:\/\/mexerica\.app\/_reply-images\/[0-9a-f]{24}\)$/u,
    )
  })

  test('shows the Agent each drawn screen after the same text', async () => {
    let call = 0
    const answer = await screenHandlers(
      ctx,
      deps({ draw: () => Promise.resolve({ ...drawn, preview: `jpeg-${String(++call)}` }) }),
    ).desenhar_telas!(screens(2))
    const plain = await screenHandlers(ctx, deps()).desenhar_telas!(screens(2))

    expect(answer.content.slice(1)).toEqual([
      { type: 'image', data: 'jpeg-1', mimeType: 'image/jpeg' },
      { type: 'image', data: 'jpeg-2', mimeType: 'image/jpeg' },
    ])
    expect(answer.content[0]).toEqual(plain.content[0]!)
    expect(answer.structuredContent).toBeUndefined()
    // A computer whose app sends no copy still answers.
    expect(plain.content).toHaveLength(1)
  })

  test('refuses anyone but the owner in their own conversation', async () => {
    for (const changes of [
      { turn: () => Promise.resolve(false) },
      { bot: () => Promise.resolve({ ...bot, userId: 'someone' }) },
    ]) {
      const result = await run(screens(1), changes)

      expect(result.error).toBe(true)
      expect(result.text).toContain('owner_only')
    }
  })

  test('takes 1 to 20 screens of the offered sizes', async () => {
    for (const args of [screens(0), screens(21), { ...screens(1), tamanho: '800x600' }])
      expect((await run(args)).text).toContain('invalid_screen_input')
  })

  test('without a computer that draws, asks for the app and the texts anyway', async () => {
    const off = await run(screens(1), {
      hosts: () => Promise.resolve({ ready: [], state: 'off' }),
    })
    const old = await run(screens(1), {
      hosts: () => Promise.resolve({ ready: [], state: 'outdated' }),
    })

    expect(off.text).toContain('abrir o Mexerica no computador')
    expect(old.text).toContain('atualizar o app')
    expect([off, old].every(({ text }) => text.includes('legenda assim mesmo'))).toBe(true)
  })

  test('a screen that fails leaves the others, and names itself', async () => {
    let call = 0
    const { telas, falharam } = JSON.parse(
      (
        await run(screens(3), {
          draw: () => Promise.resolve(++call === 2 ? { error: 'timeout' } : drawn),
        })
      ).text,
    ) as Drawn

    expect(telas.map(({ tela }) => tela)).toEqual([1, 3])
    expect(falharam).toEqual([{ tela: 2, motivo: 'o desenho passou do tempo' }])
  })

  test('asks the next computer when one is gone', async () => {
    const asked: string[] = []
    const result = await run(screens(1), {
      hosts: () => Promise.resolve({ ready: ['gone', 'there'], state: 'ready' }),
      draw: ({ deviceId }: DrawPlace) => {
        asked.push(deviceId)

        return Promise.resolve(deviceId === 'gone' ? { error: 'offline' } : drawn)
      },
    })

    expect(result.error).toBe(false)
    expect(asked).toEqual(['gone', 'there'])
  })

  test('says what was not kept', async () => {
    for (const [kept, words] of [
      ['off', 'somem em 24 h'],
      ['no_space', 'Sem espaço'],
    ] as const) {
      const { arquivos } = JSON.parse(
        (await run(screens(1), { keep: () => Promise.resolve(kept) })).text,
      ) as Drawn

      expect(arquivos).toContain(words)
    }
  })

  test('starts no new screen past the time budget', async () => {
    let at = 0
    const { telas, falharam } = JSON.parse(
      (
        await run(screens(3), {
          now: () => {
            at += 100_000

            return at
          },
        })
      ).text,
    ) as Drawn

    expect(telas).toHaveLength(1)
    expect(falharam.map(({ tela }) => tela)).toEqual([2, 3])
  })
})

describe('where the tool is offered', () => {
  const packageDeps = (packageId: string) =>
    ({
      source: () => Promise.resolve({ sessionId: 'bot', teamId: 't', userId: 'u' }),
      store: {
        read: () => Promise.resolve({ packageId, skills: [{ key: 'marca' }], commands: [] }),
      },
    }) as unknown as PackageDeps
  const names = async (packageId: string) =>
    (await botPackageToolModule(ctx, packageDeps(packageId))).definitions.map(
      (definition) => (definition as { name: string }).name,
    )

  test('only to the Agents that draw screens', async () => {
    expect(await names('instapera')).toContain('desenhar_telas')
    expect(await names('instapera')).toContain('listar_fotos')
    expect(await names('tubacate')).toContain('desenhar_telas')
    expect(await names('xuxu')).not.toContain('desenhar_telas')
  })
})
