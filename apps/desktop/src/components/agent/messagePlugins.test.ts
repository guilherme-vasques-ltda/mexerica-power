// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasCodeFence, hasMathBlock, hasMermaidFence } from './messagePluginDetectors.ts'

test('hasCodeFence detects backtick and tilde fences including nested blocks', () => {
  assert.equal(hasCodeFence('Plain text with `inline` code.'), false)
  assert.equal(hasCodeFence('```ts\nconst x = 1\n```'), true)
  assert.equal(hasCodeFence('> ~~~bash\n> echo hi\n> ~~~'), true)
})

test('hasMathBlock detects double-dollar math blocks and ignores single currency signs', () => {
  assert.equal(hasMathBlock('Total cost is $10 or $20.'), false)
  assert.equal(hasMathBlock('Inline display $$E = mc^2$$ formula'), true)
  assert.equal(hasMathBlock('$$\n\\sum_{i=1}^n i\n$$'), true)
})

test('hasMermaidFence detects mermaid fenced diagrams case-insensitively', () => {
  assert.equal(hasMermaidFence('Plain text without fences mentioning mermaid.'), false)
  assert.equal(hasMermaidFence('```ts\nconst mermaid = true\n```'), false)
  assert.equal(hasMermaidFence('```mermaid2\ngraph TD\n```'), false)
  assert.equal(hasMermaidFence('```mermaid_v2\ngraph TD\n```'), false)
  assert.equal(hasMermaidFence('```mermaid\ngraph TD\n  A-->B\n```'), true)
  assert.equal(hasMermaidFence('````MERMAID\ngraph TD\n  A-->B\n````'), true)
  assert.equal(hasMermaidFence('~~~  Mermaid\nsequenceDiagram\n~~~'), true)
  assert.equal(
    hasMermaidFence('```ts\nconst x = 1\n```\n\n```Mermaid\nflowchart LR\n  A-->B\n```'),
    true,
  )
})

test('the code plugin highlights a streaming TypeScript fence in the app themes', async () => {
  const { createCodePlugin } = await import('@streamdown/code')
  const plugin = createCodePlugin({ themes: ['github-light', 'night-owl'] })
  const source = 'const value = 42'

  for (const isIncomplete of [true, false]) {
    const result = await new Promise<NonNullable<ReturnType<typeof plugin.highlight>>>(
      (resolve) => {
        const cached = plugin.highlight(
          { code: source, language: 'typescript', themes: plugin.getThemes(), isIncomplete },
          resolve,
        )

        if (cached) resolve(cached)
      },
    )

    assert.equal(
      result.tokens
        .flat()
        .map((token) => token.content)
        .join(''),
      source,
    )
    assert.ok(result.tokens[0].length > 1, 'the fence is tokenized rather than plain text')
  }
})
