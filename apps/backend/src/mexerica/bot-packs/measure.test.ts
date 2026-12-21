// Fixture measurement for MEP-1574, in BYTES of tool declarations and prompt text. It is not a
// token count and not a production measurement: a synthetic Bot with 12 connected servers of 20
// tools each and 30 team skills, every one with a 300-character description and a 5-field schema.
import { expect, test } from 'bun:test'

import { declarationBytes } from '@/lib/mcp/declaration-budget'

import { renderCatalog } from './model'
import { fakePackDeps } from './test-support'
import { botPacksToolModule } from './tools'

import type { PackItem } from './model'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const SERVERS = 12
const TOOLS = 20
const SKILLS = 30
const hex = (n: number) => n.toString(16).padStart(24, '0')
const description = 'Does something useful for the team. '.repeat(9).slice(0, 300)
const schema = {
  type: 'object',
  properties: Object.fromEntries(
    ['a', 'b', 'c', 'd', 'e'].map((k) => [k, { type: 'string', description: 'a field' }]),
  ),
}

test('bytes with every pack always versus every pack in the catalog', async () => {
  const declarations = Array.from({ length: SERVERS * TOOLS }, (_, i) => ({
    name: `server${String(Math.floor(i / TOOLS))}__tool_${String(i % TOOLS)}`,
    description,
    inputSchema: schema,
  }))
  const always = declarationBytes(declarations)
  const items: PackItem[] = [
    ...Array.from({ length: SERVERS }, (_, i) => ({
      id: `mcp:${hex(i + 1)}`,
      kind: 'mcp' as const,
      name: `server${String(i)}`,
      description: 'Tools from a server connected to this Bot.',
    })),
    ...Array.from({ length: SKILLS }, (_, i) => ({
      id: `skill:skill-${String(i)}`,
      kind: 'skill' as const,
      name: `skill-${String(i)}`,
      description,
    })),
  ]
  const states = Object.fromEntries(items.map((item) => [item.id, 'catalog' as const]))
  const deps = fakePackDeps({
    sources: {
      bot: {
        sessionId: 'bot',
        userId: 'o',
        teamId: 'team',
        mcpServerIds: items.filter((i) => i.kind === 'mcp').map((i) => i.id.slice(4)),
      },
    },
    servers: items
      .filter((i) => i.kind === 'mcp')
      .map((i) => ({ id: i.id.slice(4), name: i.name })),
    skills: items
      .filter((i) => i.kind === 'skill')
      .map((i) => ({ name: i.name, description: i.description })),
    states: { bot: states },
  })
  const module = await botPacksToolModule(
    { sessionId: 'bot', teamId: 'team', userId: 'o' } as PreviewToolContext,
    deps,
  )
  const packTools = declarationBytes(module.definitions as never)
  const catalog = Buffer.byteLength(renderCatalog(items))
  const skillText = SKILLS * Buffer.byteLength(description)

  process.stdout.write(
    `${JSON.stringify({
      unit: 'bytes (not tokens, fixture only)',
      fixture: {
        servers: SERVERS,
        toolsPerServer: TOOLS,
        skills: SKILLS,
        descriptionChars: 300,
        schemaFields: 5,
      },
      always: { toolDeclarations: always, skillDescriptions: skillText, total: always + skillText },
      catalog: { toolDeclarations: packTools, catalogBlock: catalog, total: packTools + catalog },
    })}\n`,
  )
  expect(packTools + catalog).toBeLessThan(always + skillText)
})
