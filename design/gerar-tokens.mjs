// Gera design/tokens.json a partir das fontes reais do código.
// Uso: node design/gerar-tokens.mjs           (regrava o arquivo)
//      node design/gerar-tokens.mjs --check   (falha se o arquivo estiver desatualizado)
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { format, resolveConfig } from 'prettier'

import { themes } from '../packages/design-tokens/src/tokens.mjs'
import { lightOverrides } from '../apps/desktop/src/mexerica/theme/lightPalette.ts'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'tokens.json')

// O escuro do celular (Grafite, DESIGN.md §3.2), no iOS e no Android. O claro é o de todas as plataformas.
const escuroCelular = {
  'surface.canvas': '#0E0F11',
  'surface.sheet': '#151618',
  'surface.sunken': '#2A2C30',
  'surface.raised': '#1F2124',
  'surface.hover': '#34363B',
  'text.primary': '#F2F3F5',
  'text.secondary': '#B4B7BD',
  'text.tertiary': '#A0A3AA',
  'text.inverse': '#151618',
  'text.link': '#F0A35E',
  'line.control': '#34363B',
  'action.primary': '#F2F3F5',
  'status.success': '#8CC56E',
  'status.attention': '#F0A35E',
}

const tokens = {
  $comentario:
    'Gerado por design/gerar-tokens.mjs. Não edite à mão: mude a fonte e rode o script. As regras de uso estão em DESIGN.md.',
  fontes: {
    cores: 'packages/design-tokens/src/tokens.mjs',
    claroDoDesktop: 'apps/desktop/src/mexerica/theme/lightPalette.ts',
    resto:
      'apps/desktop/src/index.css, apps/desktop/src/components/ui/button.tsx, apps/desktop/tailwind.config.js',
  },
  marca: {
    laranja: '#F58A1F',
    laranjaQueimado: '#B4530A',
    folha: '#5C9B3A',
    espresso: '#2A1C14',
    creme: '#FFF8EE',
  },
  cor: {
    escuro: themes.dark,
    escuroCelular: { ...themes.dark, ...escuroCelular },
    claro: { ...themes.light, ...lightOverrides },
  },
  tipografia: {
    familia: [
      'Nunito Variable',
      '-apple-system',
      'BlinkMacSystemFont',
      'SF Pro Text',
      'Inter',
      'system-ui',
      'sans-serif',
    ],
    mono: ['SF Mono', 'Menlo', 'Monaco', 'monospace'],
    corpoPx: 13,
    alturaDeLinha: 1.45,
    tracking: '-0.005em',
    escalaPx: {
      micro: 11,
      legenda: 12,
      descricao: 12.5,
      corpo: 13,
      controle: 14,
      destaque: 15,
      titulo: 18,
      tituloDePagina: 22,
    },
    legadoPx: [10, 10.5, 11.5, 13.5],
    pesos: { normal: 400, medio: 500, seminegrito: 600, negrito: 700 },
  },
  espaco: { unidadePx: 4, escalaPx: [2, 4, 6, 8, 12, 16, 20, 24, 32] },
  raio: { selo: 4, campo: 6, linha: 8, botao: 10, cartao: 12, folha: 14, modal: 20, pilula: 9999 },
  sombra: {
    folha: 'var(--sheet-shadow)',
    superficie: 'var(--surface-shadow)',
    superficieElevada: 'var(--surface-shadow-raised)',
    compositor: 'var(--composer-shadow)',
  },
  movimento: {
    curva: 'cubic-bezier(0.22, 1, 0.36, 1)',
    curvaMenu: 'cubic-bezier(0.16, 1, 0.3, 1)',
    msResposta: 150,
    msBotao: 160,
    msMenuAbre: 180,
    msMenuFecha: 140,
    msPagina: 280,
    msModalAbre: 340,
    msModalFecha: 160,
  },
  camadas: 'apps/desktop/src/lib/layers.ts',
}

const json = await format(JSON.stringify(tokens), {
  ...(await resolveConfig(out)),
  filepath: out,
})

if (process.argv.includes('--check')) {
  let current = ''
  try {
    current = readFileSync(out, 'utf8')
  } catch {}
  if (current !== json) {
    console.error('design/tokens.json está desatualizado: rode node design/gerar-tokens.mjs')
    process.exit(1)
  }
  console.log('design/tokens.json confere com o código.')
} else {
  writeFileSync(out, json)
  console.log('design/tokens.json gravado.')
}
