import { expect, test } from 'bun:test'

import { assemblePage } from '../../../../../packages/page-export/src/assemble.ts'

import { offensiveProfileName } from './names'
import { reviewablePage } from './static-page'

test('clear insults are detected across case, accents, separators and character width', () => {
  for (const value of [
    'FÓDA-SE',
    'filho__da—puta',
    'HÍJA.DE.PUTA',
    'ＧＩＬＩＰＯＬＬＡＳ',
    'fuck-you',
    'mother\u200dfucker',
  ])
    expect(offensiveProfileName(value)).toBe(true)
})

test('name filtering does not match fragments or ambiguous surnames', () => {
  for (const value of [
    'Ana da Silva',
    'Dick',
    'Scunthorpe',
    'Cox',
    'Cassiano',
    'Puto',
    'João Pinto',
    'Van der Putt',
    'Dickinson',
    'Matsushita',
    'Bastard',
  ])
    expect(offensiveProfileName(value)).toBe(false)
})

test('a static page preserves its text and embedded still image', async () => {
  const image =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPYVxHwHwAGBAKGanY1AAAAAABJRU5ErkJggg=='
  const body = `<!doctype html><html lang="pt"><meta charset="utf-8"><body><h1>Plano de teste</h1><img alt="Amostra" src="data:image/png;base64,${image}"></body></html>`

  expect(await reviewablePage(body)).toBe(true)
})

test('both snippet and complete-document exports are reviewable without changing their bytes', async () => {
  const sample = '<h1>Amostra</h1><p>Uma página de teste.</p>'
  const full = `<!doctype html><html lang="pt-BR"><head><title>Amostra</title></head><body>${sample}</body></html>`

  for (const content of [sample, full]) {
    const file = await assemblePage({ kind: 'html', title: 'Amostra', content }, async () => null, {
      liveData: 'live',
      remoteModule: 'module',
      importsMore: () => 'imports',
    })

    expect(await reviewablePage(file.content)).toBe(true)
  }
})

test('previews only accept static markup and self-contained decodable photos', async () => {
  for (const html of [
    '<style>p { color: red; }</style><p>Amostra</p>',
    '<script type="application/json">{"example":true}</script>',
    '<img alt="Amostra" src="https://images.example.test/photo.png">',
    '<img src="data:image/png;base64,dGVzdGU=">',
    '<img src="data:image/svg+xml;base64,dGVzdGU=">',
    '<iframe title="Outra página"></iframe>',
    '<details><summary>Leia mais</summary><p>Texto</p></details>',
    '<p hidden>Texto</p>',
    '<p>Amostra</p><!-- comentário do autor -->',
  ])
    expect(await reviewablePage(html)).toBe(false)
})
