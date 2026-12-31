// The package files are carried whole, and load only when a package is installed or saved.
import { strToU8, zipSync } from 'fflate'

import { packageManifest } from './catalog.ts'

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
export function botPackageBundle(id: string): Buffer | undefined {
  const manifest = packageManifest(id)
  const files = FILES[id]

  if (!manifest || !files) return undefined

  return Buffer.from(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      ...Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
    }),
  )
}
