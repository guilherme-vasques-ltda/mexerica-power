// The package files are carried whole, and load only when a package is installed or saved.
import { strToU8, zipSync } from 'fflate'

import { packageManifest } from './catalog.ts'

import agendaFiles from './packages/agenda/files.json' with { type: 'json' }
import triagemEmailFiles from './packages/triagem-email/files.json' with { type: 'json' }
import contasEGastosFiles from './packages/contas-e-gastos/files.json' with { type: 'json' }
import treinoFiles from './packages/treino/files.json' with { type: 'json' }
import alimentacaoFiles from './packages/alimentacao/files.json' with { type: 'json' }
import estudosFiles from './packages/estudos/files.json' with { type: 'json' }
import escritaEIdeiasFiles from './packages/escrita-e-ideias/files.json' with { type: 'json' }
import comprasFiles from './packages/compras/files.json' with { type: 'json' }
import casaFiles from './packages/casa/files.json' with { type: 'json' }
import viagensFiles from './packages/viagens/files.json' with { type: 'json' }
import clientesFiles from './packages/clientes/files.json' with { type: 'json' }
import recursosHumanosFiles from './packages/recursos-humanos/files.json' with { type: 'json' }
import contaFiles from './packages/contabilidade-brasil/files.json' with { type: 'json' }
import fiscalFiles from './packages/gestao-tributaria-br/files.json' with { type: 'json' }
import gravatangaFiles from './packages/gravatanga/files.json' with { type: 'json' }
import humananaFiles from './packages/humanana/files.json' with { type: 'json' }
import instaperaFiles from './packages/instapera/files.json' with { type: 'json' }
import gamesFiles from './packages/mexerica-games/files.json' with { type: 'json' }
import motionFiles from './packages/mexerica-motion/files.json' with { type: 'json' }
import tubacateFiles from './packages/tubacate/files.json' with { type: 'json' }
import xuxuFiles from './packages/xuxu/files.json' with { type: 'json' }

const FILES: Record<string, Record<string, string>> = {
  agenda: agendaFiles,
  'triagem-email': triagemEmailFiles,
  'contas-e-gastos': contasEGastosFiles,
  treino: treinoFiles,
  alimentacao: alimentacaoFiles,
  estudos: estudosFiles,
  'escrita-e-ideias': escritaEIdeiasFiles,
  compras: comprasFiles,
  casa: casaFiles,
  viagens: viagensFiles,
  clientes: clientesFiles,
  'recursos-humanos': recursosHumanosFiles,
  'contabilidade-brasil': contaFiles,
  'gestao-tributaria-br': fiscalFiles,
  gravatanga: gravatangaFiles,
  humanana: humananaFiles,
  instapera: instaperaFiles,
  'mexerica-games': gamesFiles,
  'mexerica-motion': motionFiles,
  tubacate: tubacateFiles,
  xuxu: xuxuFiles,
}

/** The whole package as the ZIP the import route reads; undefined when no package has this id. */
export function botPackageBundle(id: string, name?: string): Buffer | undefined {
  const manifest = packageManifest(id)
  const files = FILES[id]

  if (!manifest || !files) return undefined
  const shipped =
    name && manifest.bots[0]
      ? {
          ...manifest,
          bots: manifest.bots.map((bot, index) => (index === 0 ? { ...bot, name } : bot)),
        }
      : manifest

  return Buffer.from(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(shipped)),
      ...Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
    }),
  )
}
