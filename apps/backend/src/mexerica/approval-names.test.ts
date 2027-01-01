// Every tool the server declares says what it does on its approval card. A new one with no name
// fails here: name it in apps/desktop/src/mexerica/approvals/own-actions.ts, in every language.
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

import { everyTool } from './every-tool-test-support'

const SRC = join(import.meta.dir, '..')
// By path: the app's own source is checked by its own compiler settings.
const labels = join(SRC, '../../desktop/src/mexerica/tool-labels.ts')
const { ownToolAction } = (await import(labels)) as {
  ownToolAction: (title: string) => string | null
}

/** Files that name their tools by the keys of a table, and the table. */
const TABLES: Record<string, string> = {
  'mexerica/drive/task-wikis.ts': 'schemas',
  'mexerica/drive/tools.ts': 'schemas',
  'mexerica/personal-areas-tools/schema.ts': 'PERSONAL_AREA_TOOLS',
  'mexerica/plugins/tools.ts': 'schemas',
  'mexerica/skyberga/tools.ts': 'skybergaTools',
}

/** Names worked out while it runs: each comes from a table above, from a set that is read where it is built, or from a connector. */
const COMPUTED = new Set([
  'lib/claude-code-preview/preview-tools/ai-sdk-adapter.ts',
  'lib/claude-code-preview/preview-tools/decisions.ts',
  'lib/mcp/declaration-budget.ts',
  'mexerica/berga/tools.ts',
  'mexerica/composio-action-routes.ts',
  'mexerica/composio-catalog-routes.ts',
  'mexerica/composio-catalog.ts',
  'mexerica/drive/task-wikis.ts',
  'mexerica/drive/tools.ts',
  'mexerica/mcp-query-profile.ts',
  'mexerica/personal-areas-tools/index.ts',
  'mexerica/plugins/platform/module.ts',
  'mexerica/plugins/platform/tools.ts',
  'mexerica/plugins/tools.ts',
  'mexerica/skyberga/wiring.ts',
  'mexerica/todoist/tools.ts',
])

/** Served only to programs outside Mexerica, whose calls no card of ours asks about. */
const isOutside = (tool: string, files: readonly string[]) =>
  /^nuphos_(?!tool$)/u.test(tool) ||
  (files.length > 0 &&
    files.every((file) => /^mexerica\/(?:bot-bridge|guest-turn)\//u.test(file))) ||
  ['check_in', 'pull_directed_message', 'return_directed_reply'].includes(tool)

const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)
    ? unwrap(node.expression)
    : node

const keyOf = (name: ts.PropertyName | undefined) =>
  name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined

const TOOL_BUILDER = /^(?:tool|(?:create|make|build)\w*Tool)$/u

/** The tools the sources declare, each with its files, and the files whose names cannot be read. */
function declared(sources: Record<string, string>) {
  const files = Object.entries(sources).map(
    ([path, text]) =>
      [path, ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)] as const,
  )
  const constants = new Map<string, string>()
  const tools = new Map<string, string[]>()
  const unread = new Set<string>()
  const add = (tool: string, file: string) => tools.set(tool, [...(tools.get(tool) ?? []), file])

  const walk = (visit: (node: ts.Node, file: string) => void) => {
    for (const [file, source] of files) {
      const step = (node: ts.Node) => {
        visit(node, file)
        ts.forEachChild(node, step)
      }

      step(source)
    }
  }

  walk((node, file) => {
    if (!ts.isVariableDeclaration(node) || !node.initializer || !ts.isIdentifier(node.name)) return
    const value = unwrap(node.initializer)
    const name = node.name.text

    if (ts.isStringLiteralLike(value)) constants.set(name, value.text)
    if (!ts.isObjectLiteralExpression(value)) return
    for (const entry of value.properties) {
      const key = keyOf(entry.name)

      if (key && TABLES[file] === name) add(key, file)
      if (!key || !ts.isPropertyAssignment(entry)) continue
      const text = unwrap(entry.initializer)

      if (ts.isStringLiteralLike(text)) constants.set(`${name}.${key}`, text.text)
    }
  })

  const read = (node: ts.Expression) => {
    const value = unwrap(node)

    return ts.isStringLiteralLike(value) ? value.text : constants.get(value.getText())
  }

  walk((node, file) => {
    if (ts.isObjectLiteralExpression(node)) {
      const entry = (key: string) => node.properties.find((each) => keyOf(each.name) === key)
      const name = entry('name')

      if (!name || !entry('inputSchema')) return
      const tool = ts.isPropertyAssignment(name) ? read(name.initializer) : undefined

      if (tool) add(tool, file)
      else unread.add(file)
    }
    if (ts.isPropertyAssignment(node)) {
      const call = unwrap(node.initializer)

      if (!ts.isCallExpression(call) || !TOOL_BUILDER.test(call.expression.getText())) return
      const tool = ts.isComputedPropertyName(node.name)
        ? read(node.name.expression)
        : keyOf(node.name)

      if (tool) add(tool, file)
      else unread.add(file)
    }
  })

  return { tools, unread: [...unread] }
}

const sources = () =>
  Object.fromEntries(
    (readdirSync(SRC, { recursive: true }) as string[])
      .filter((path) => path.endsWith('.ts') && !/\.test\.|\.d\.|fixture|test-support/u.test(path))
      .map((path) => [path.replaceAll('\\', '/'), readFileSync(join(SRC, path), 'utf8')] as const)
      .filter(
        ([path, text]) =>
          path in TABLES || /inputSchema|[tT]ool\(|= '[a-z]+_[a-z_]+'|_TOOLS = /u.test(text),
      ),
  )

const nameless = (tools: Map<string, string[]>) =>
  [...tools]
    .filter(([tool, files]) => !isOutside(tool, files) && !ownToolAction(tool))
    .map(([tool]) => tool)

test('every tool the server declares has a name on its approval card', async () => {
  const { tools, unread } = declared(sources())

  for (const { name } of await everyTool()) if (!tools.has(name)) tools.set(name, [])
  for (const name of [
    'personal_notes_find',
    'channel_post',
    'berga_consult',
    'memory_get',
    'wiki_read',
  ])
    expect([...tools.keys()]).toContain(name)
  expect(nameless(tools)).toEqual([])
  expect(unread.filter((file) => !COMPUTED.has(file))).toEqual([])
}, 30_000)

test('a tool that comes in with no name is caught, in each way one is declared', () => {
  const { tools, unread } = declared({
    'a.ts': "const A = 'new_by_constant'; const d = { name: A, inputSchema: {} }",
    'b.ts': "const d = { name: 'new_by_text', inputSchema: {} }",
    'c.ts': 'const set = { new_in_a_set: tool({}) }',
    'd.ts': 'const d = { name: whatever(), inputSchema: {} }',
    'mexerica/drive/tools.ts': 'const schemas = { new_in_a_table: list }',
  })

  expect(nameless(tools).toSorted((a, b) => a.localeCompare(b))).toEqual([
    'new_by_constant',
    'new_by_text',
    'new_in_a_set',
    'new_in_a_table',
  ])
  expect(unread).toEqual(['d.ts'])
})
