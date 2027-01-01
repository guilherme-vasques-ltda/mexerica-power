// Every package the Desktop app ships, through this server's own rules: read from its ZIP, checked,
// installed in a clean Bot and used by it.
import { readdirSync, readFileSync } from 'node:fs'

import { expect, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'

import { readBotBundle } from '@/lib/agent/bot-import/archive'
import { shipsRoutinesOff } from '@/lib/agent/bot-import/manifest'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'

import { packageBlock, withPackageCommand } from './context'
import { installPackage } from './install'
import { fakePackageDeps, OWNER } from './test-support'
import { botPackageToolModule } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const root = new URL(
  '../../../../desktop/electron/mexerica/bot-packages/packages/',
  import.meta.url,
)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const at = { sessionId: OWNER.botId, teamId: OWNER.teamId }

async function shippedPackage(id: string) {
  const files = JSON.parse(read(`${id}/files.json`)) as Record<string, string>

  const archive = await readBotBundle(
    zipSync({
      'manifest.json': strToU8(read(`${id}/manifest.json`)),
      ...Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
    }),
  )

  return { files, archive }
}

for (const id of readdirSync(root))
  test(`${id} installs whole and the Bot can use every part with no connection it does not need`, async () => {
    const { files, archive } = await shippedPackage(id)
    const deps = fakePackageDeps([])

    await installPackage(OWNER, archive, deps)
    const own = (await deps.store.read(OWNER))!
    const [bot] = archive.manifest.bots
    const ctx = { ...at, userId: OWNER.ownerId } as PreviewToolContext
    const tool = await botPackageToolModule(ctx, deps)
    const block = await packageBlock(at, deps)

    await assertNoSecretInInstructions(
      [bot!.instructions, ...bot!.memories, ...Object.values(files)].join('\n'),
    )
    expect(shipsRoutinesOff(archive.manifest)).toBe(true)
    expect(own.memories).toHaveLength(bot!.memories.length)
    for (const memory of own.memories) expect(block).not.toContain(memory.text)
    for (const skill of own.skills) {
      const result = JSON.stringify(
        await tool.handlers(ctx).read_bot_package?.({ name: skill.key }),
      )

      expect(block).toContain(`- ${skill.key}: `)
      expect(result.includes('connection_missing')).toBe(skill.needs.length > 0)
    }
    for (const command of own.commands) {
      const sent = await withPackageCommand(`/${command.key} some text`, at, deps)

      expect(sent.startsWith(command.prompt)).toBe(command.needs.length === 0)
    }
  })

test('Gestão Tributária BR exposes every reference and command in the installed package', async () => {
  const deps = fakePackageDeps([])
  const { files, archive } = await shippedPackage('gestao-tributaria-br')

  await installPackage(OWNER, archive, deps)
  const installed = (await deps.store.read(OWNER))!
  const ctx = { ...at, userId: OWNER.ownerId } as PreviewToolContext
  const tool = (await botPackageToolModule(ctx, deps)).handlers(ctx).read_bot_package!
  const paths = []

  expect(installed.skills).toHaveLength(11)
  expect(installed.commands).toHaveLength(28)
  for (const skill of installed.skills) {
    for (const file of skill.files) {
      const path = `skills/${skill.key}/${file.path}`

      paths.push(path)
      expect((await tool({ name: skill.key, file: file.path })).structuredContent).toMatchObject({
        skill: skill.key,
        file: file.path,
        text: files[path]!,
      })
    }
  }
  expect(new Set(paths)).toEqual(new Set(Object.keys(files)))
  for (const command of installed.commands) {
    const name = `/${command.key}`
    const input = 'Caso fictício de homologação'

    expect((await tool({ name })).structuredContent).toMatchObject({
      command: command.key,
      prompt: command.prompt,
    })
    expect(await withPackageCommand(`${name} ${input}`, at, deps)).toContain(input)
  }
  expect(deps.reads()).toBe(0)
})

test('Conta and its delegated reviewer can run the shipped demo without private data', async () => {
  const deps = fakePackageDeps([])

  const { archive } = await shippedPackage('contabilidade-brasil')

  await installPackage(OWNER, archive, deps)
  for (const sessionId of [OWNER.botId, 'task-of-bot-a']) {
    const ctx = { ...at, sessionId, userId: OWNER.ownerId } as PreviewToolContext
    const module = await botPackageToolModule(ctx, deps)
    const handlers = module.handlers(ctx)
    const prompt = await withPackageCommand('/demo', ctx, deps)

    expect(prompt).toContain('demo.md')
    const demo = await handlers.read_bot_package?.({ name: 'conferir', file: 'demo.md' })
    const { text } = demo?.structuredContent as { text: string }
    const results = []

    for (const line of text.split('\n').filter((line) => line.startsWith('{'))) {
      const result = await handlers.conferir_conta?.(JSON.parse(line))

      results.push(result?.structuredContent)
    }
    expect(results).toMatchObject([
      { tipo: 'marketplace', repasseEsperado: 70000, bancoMenosEsperado: -2000 },
      { tipo: 'dre', depois: { resultadoLiquido: 35000 }, variacaoResultadoLiquido: 15000 },
      { tipo: 'tributo', declaradoMenosDevido: -1000, pagoMenosDevido: -2000 },
    ])
  }
  expect(deps.reads()).toBe(0)
})
