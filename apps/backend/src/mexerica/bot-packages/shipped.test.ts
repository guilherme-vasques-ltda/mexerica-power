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

for (const id of readdirSync(root))
  test(`${id} installs whole and the Bot can use every part with no connection it does not need`, async () => {
    const files = JSON.parse(read(`${id}/files.json`)) as Record<string, string>
    const archive = await readBotBundle(
      zipSync({
        'manifest.json': strToU8(read(`${id}/manifest.json`)),
        ...Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
      }),
    )
    const deps = fakePackageDeps([])

    await installPackage(OWNER, archive, deps)
    const own = (await deps.store.read(OWNER))!
    const [bot] = archive.manifest.bots
    const ctx = { ...at, userId: OWNER.ownerId } as PreviewToolContext
    const tool = await botPackageToolModule(ctx, deps, () => Promise.resolve('private'))
    const block = await packageBlock(at, deps)

    await assertNoSecretInInstructions(
      [bot!.instructions, ...bot!.memories, ...Object.values(files)].join('\n'),
    )
    expect(shipsRoutinesOff(archive.manifest)).toBe(true)
    expect(own.memories).toHaveLength(bot!.memories.length)
    const notes = JSON.stringify(
      await tool.handlers(ctx).read_bot_package?.({ name: 'starting-notes' }),
    )

    for (const memory of own.memories) expect(notes).toContain(memory.text.slice(0, 40))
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
