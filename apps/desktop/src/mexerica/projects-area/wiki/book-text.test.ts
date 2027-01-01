import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  hasHiddenParts,
  partLabel,
  proseOf,
  restoreMarkdown,
  rewriteWikiLinks,
  textOnlyImages,
} from './book-text.ts'

test('Wiki links become app addresses and an unknown page stays as plain label', () => {
  const pages = [{ id: 'comecando' }, { id: 'o-que-e' }]
  const href = (id: string) => `/teams/t/projects/p/book/${id}`
  const text =
    'Leia [Começando](wiki:comecando) e [O que é](wiki:o-que-e), não [fantasma](wiki:sumiu).'

  assert.equal(
    rewriteWikiLinks(text, pages, href),
    'Leia [Começando](/teams/t/projects/p/book/comecando) e [O que é](/teams/t/projects/p/book/o-que-e), não fantasma.',
  )
  assert.equal(rewriteWikiLinks('[Um](wiki:sumiu)', [], href), 'Um')
})

test('the editor opens only the prose, and saving puts links, diagrams and tables back', () => {
  const original = [
    'Olá **mundo**, veja [Guias](wiki:guias).',
    '',
    '```mermaid',
    'flowchart LR',
    '  a --> b',
    '```',
    '',
    '| A | B |',
    '|---|---|',
    '| 1 | 2 |',
  ].join('\n')

  assert.equal(proseOf(original), 'Olá mundo, veja Guias.')
  const saved = restoreMarkdown('Olá mundo, veja Guias.', original)

  assert.match(saved, /^Olá mundo, veja \[Guias\]\(wiki:guias\)\./)
  assert.match(saved, /```mermaid[\s\S]*```/)
  assert.match(saved, /\| A \| B \|\n\|---\|---\|\n\| 1 \| 2 \|/)
  assert.equal(hasHiddenParts(original), true)
  assert.equal(hasHiddenParts('Só texto.'), false)
  assert.equal(
    restoreMarkdown('Texto novo.', 'Texto antigo com [Link](wiki:outro).'),
    'Texto novo.',
  )
  assert.equal(partLabel({ title: 'Página', heading: 'Parte' }), 'Página · Parte')
  assert.equal(partLabel({ title: 'Página' }), 'Página')
})

test('images in the book become only their alt text', () => {
  const text =
    'Antes ![Foto da tela](https://example.invalid/a.png "Título") e <img src="https://example.invalid/b.png" alt="Diagrama"> depois.'
  const out = textOnlyImages(text)

  assert.equal(out, 'Antes Foto da tela e Diagrama depois.')
  assert.doesNotMatch(out, /https?:|<img|!\[/iu)
  assert.equal(textOnlyImages('![](https://example.invalid/c.png)'), '')
  assert.equal(textOnlyImages('![foto][ref]'), 'foto')
  assert.equal(textOnlyImages('<IMG ALT="Foto" SRC="https://example.invalid/d.png">'), 'Foto')
  assert.equal(
    textOnlyImages('```md\n![código](https://example.invalid/e.png)\n```'),
    '```md\n![código](https://example.invalid/e.png)\n```',
  )
})
