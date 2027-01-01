import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { ensureMermaidPlugin, useMessagePlugins } from '../../components/agent/messagePlugins'

import { needsOutsideFile, selfContained, SELF_CONTAINED_CONFIG } from './selfContainedDiagrams'
import { buildMermaidConfig } from './mermaidTheme'

import type { DiagramPlugin, PluginConfig } from 'streamdown'

const address = 'https://example.com/a.png'

const outside = {
  'a picture in a node': `flowchart TD\n A@{ img: "${address}" }`,
  'a picture whose key is written apart': `flowchart TD\n A@{\n ? img\n : "${address}"\n }`,
  'a CSS address': `block-beta\n a["a"]\n style a background-image:url(//example.com/a.png)`,
  'a CSS address in a directive': `%%{init: {"themeCSS": ".node { filter: url(${address}) }"}}%%\nflowchart TD\n A`,
  'a letter as a character reference': `block-beta\n a["a"]\n style a fill:u#114;l(//example.com/a.svg)`,
  'a parenthesis by name': `block-beta\n a["a"]\n style a fill:url#lpar;//example.com/a.svg)`,
  'a CSS escape': `block-beta\n a["a"]\n style a fill:u\\72l(//example.com/a.svg)`,
  'an imported sheet': `stateDiagram-v2\n classDef k @import "//example.com/a.css"`,
  'a semicolon Mermaid drops from a class': `stateDiagram-v2\n [*] --> A:::k\n classDef k background-image:u;rl(//example.com/a.svg)`,
  'a semicolon Mermaid drops from a style': `gantt\n todayMarker font-style:#a,filter:u;rl(//example.com/a.svg#a)`,
  'a comment in a class': `block-beta\n a["a"]\n classDef k --x:u/**/rl(//example.com/a.svg),background-image:var(--x)`,
  'a directive in the middle of a word': `sequenceDiagram\n rect u%%{wrap}%%rl(//example.com/a.svg)\n A->>B: x\n end`,
  'a backslash by name': `sequenceDiagram\n rect u#bsol;72l(//example.com/a.svg)\n A->>B: x\n end`,
  'the marks Mermaid leaves for a character': `sequenceDiagram\n rect urlﬂ°°40¶ß//example.com/a.svg)\n A->>B: x\n end`,
}

const inside = {
  'styles and classes': `flowchart LR\n A --> B\n style A fill:#f96,stroke:#333\n classDef k fill:#bbf\n B:::k`,
  'line breaks and generics': `classDiagram\n class Animal~T~ {\n  <<interface>>\n }\n note "one\\ntwo<br/>three"`,
  'quoted characters': `flowchart TD\n A["#quot;curl(x)#quot; #35;1 url"]`,
  'node shapes': `flowchart TD\n A@{ shape: rect, label: "one" }`,
  'colour functions': `stateDiagram-v2\n classDef k fill:rgb(1, 2, 3),stroke:rgba(1, 2, 3, 0.4),color:var(--x)`,
  'a directive before the diagram': `%%{init: {"theme": "base"}}%% sequenceDiagram\n rect rgb(200, 220, 240)\n A->>B: one; two\n end`,
}

test('a diagram that needs an outside file is not drawn', async () => {
  const drawn: string[] = []
  const plugin = selfContained({
    name: 'mermaid',
    type: 'diagram',
    language: 'mermaid',
    getMermaid: () => ({
      initialize: () => {},
      render: async (_id, source) => {
        drawn.push(source)

        return { svg: '<svg />' }
      },
    }),
  } satisfies DiagramPlugin)

  for (const [name, source] of Object.entries(outside)) {
    assert.equal(needsOutsideFile(source), true, name)
    await assert.rejects(plugin.getMermaid().render('d', source), name)
  }
  assert.deepEqual(drawn, [])
  for (const [name, source] of Object.entries(inside)) {
    assert.equal(needsOutsideFile(source), false, name)
    await plugin.getMermaid().render('d', source)
  }
  assert.deepEqual(drawn, Object.values(inside))
})

test('the drawing settings keep labels and directives from asking for a file', () => {
  for (const mode of ['light', 'dark'] as const) {
    const config = buildMermaidConfig(mode)

    assert.deepEqual(config.dompurifyConfig, SELF_CONTAINED_CONFIG.dompurifyConfig)
    for (const tag of ['img', 'image', 'video', 'source', 'style'])
      assert.ok(config.dompurifyConfig?.FORBID_TAGS?.includes(tag), tag)
    for (const key of ['dompurifyConfig', 'themeCSS', 'themeVariables', 'securityLevel'])
      assert.ok(config.secure?.includes(key), key)
  }
})

test('the diagrams of a message go through that check', async () => {
  let plugins: PluginConfig | undefined
  const Probe = () => {
    plugins = useMessagePlugins('```mermaid\nflowchart TD\n```', false)

    return null
  }

  ensureMermaidPlugin()
  for (let tries = 0; !plugins?.mermaid && tries < 500; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    renderToStaticMarkup(createElement(Probe))
  }
  await assert.rejects(
    plugins!.mermaid!.getMermaid().render('d', outside['a picture in a node']),
    /outside file/,
  )
})
