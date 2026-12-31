import { strToU8, zipSync } from 'fflate'

import {
  CONTABILIDADE_BRASIL_ENABLED,
  MEXERICA_FISCAL_BR_ENABLED,
  MEXERICA_GAMES_ENABLED,
  MEXERICA_MOTION_ENABLED,
} from '../../../src/mexerica/availability.ts'

import contaCard from './packages/contabilidade-brasil/card.json' with { type: 'json' }
import contaFiles from './packages/contabilidade-brasil/files.json' with { type: 'json' }
import contaManifest from './packages/contabilidade-brasil/manifest.json' with { type: 'json' }
import fiscalCard from './packages/gestao-tributaria-br/card.json' with { type: 'json' }
import fiscalFiles from './packages/gestao-tributaria-br/files.json' with { type: 'json' }
import fiscalManifest from './packages/gestao-tributaria-br/manifest.json' with { type: 'json' }
import gravatangaCard from './packages/gravatanga/card.json' with { type: 'json' }
import gravatangaFiles from './packages/gravatanga/files.json' with { type: 'json' }
import gravatangaManifest from './packages/gravatanga/manifest.json' with { type: 'json' }
import humananaCard from './packages/humanana/card.json' with { type: 'json' }
import humananaFiles from './packages/humanana/files.json' with { type: 'json' }
import humananaManifest from './packages/humanana/manifest.json' with { type: 'json' }
import instaperaCard from './packages/instapera/card.json' with { type: 'json' }
import instaperaFiles from './packages/instapera/files.json' with { type: 'json' }
import instaperaManifest from './packages/instapera/manifest.json' with { type: 'json' }
import gamesCard from './packages/mexerica-games/card.json' with { type: 'json' }
import gamesFiles from './packages/mexerica-games/files.json' with { type: 'json' }
import gamesManifest from './packages/mexerica-games/manifest.json' with { type: 'json' }
import motionCard from './packages/mexerica-motion/card.json' with { type: 'json' }
import motionFiles from './packages/mexerica-motion/files.json' with { type: 'json' }
import motionManifest from './packages/mexerica-motion/manifest.json' with { type: 'json' }
import tubacateCard from './packages/tubacate/card.json' with { type: 'json' }
import tubacateFiles from './packages/tubacate/files.json' with { type: 'json' }
import tubacateManifest from './packages/tubacate/manifest.json' with { type: 'json' }
import xuxuCard from './packages/xuxu/card.json' with { type: 'json' }
import xuxuFiles from './packages/xuxu/files.json' with { type: 'json' }
import xuxuManifest from './packages/xuxu/manifest.json' with { type: 'json' }

import type { BotPackageCard } from '../../../src/mexerica/bot-packages/contract.ts'

type Card = Pick<
  BotPackageCard,
  'author' | 'category' | 'role' | 'summary' | 'highlights' | 'examples'
>
type Manifest = {
  source: { packageId: string; version: string }
  requirements: BotPackageCard['requirements']
  bots: {
    name: string
    instructions: string
    memories: string[]
    skills: { key: string; directory: string; needs?: string[] }[]
    commands: { key: string; description: string; needs?: string[] }[]
    schedules: BotPackageCard['routines']
  }[]
}
type Source = { manifest: Manifest; card: Card; files: Record<string, string> }

/** Only packages whose every part works today are listed here (README.md). */
const PACKAGES: readonly Source[] = [
  { manifest: humananaManifest, card: humananaCard, files: humananaFiles },
  { manifest: gravatangaManifest, card: gravatangaCard, files: gravatangaFiles },
  { manifest: xuxuManifest, card: xuxuCard, files: xuxuFiles },
  { manifest: instaperaManifest, card: instaperaCard, files: instaperaFiles },
  { manifest: tubacateManifest, card: tubacateCard, files: tubacateFiles },
  ...(CONTABILIDADE_BRASIL_ENABLED
    ? [{ manifest: contaManifest, card: contaCard, files: contaFiles }]
    : []),
  ...(MEXERICA_FISCAL_BR_ENABLED
    ? [{ manifest: fiscalManifest, card: fiscalCard, files: fiscalFiles }]
    : []),
  ...(MEXERICA_MOTION_ENABLED
    ? [{ manifest: motionManifest, card: motionCard, files: motionFiles }]
    : []),
  ...(MEXERICA_GAMES_ENABLED
    ? [{ manifest: gamesManifest, card: gamesCard, files: gamesFiles }]
    : []),
]

/** The skill's one-line description, from its SKILL.md header. */
const describes = (text = '') =>
  text
    .split('\n')
    .find((line) => line.startsWith('description:'))
    ?.slice('description:'.length)
    .trim() ?? ''

function cardOf({ manifest, card, files }: Source): BotPackageCard {
  const bot = manifest.bots[0]!

  return {
    ...card,
    id: manifest.source.packageId,
    version: manifest.source.version,
    name: bot.name,
    instructions: bot.instructions,
    memories: bot.memories,
    routines: bot.schedules.map(({ key, name, connections }) => ({
      key,
      name,
      ...(connections ? { connections } : {}),
    })),
    requirements: manifest.requirements,
    skills: bot.skills.map(({ key, directory, needs = [] }) => ({
      key,
      needs,
      description: describes(files[`${directory}/SKILL.md`]),
    })),
    commands: bot.commands.map(({ key, description, needs = [] }) => ({ key, description, needs })),
  }
}

export const listBotPackages = () => PACKAGES.map(cardOf)

/** The whole package as the ZIP the import route reads; undefined when no package has this id. */
export function botPackageBundle(id: string): Buffer | undefined {
  const found = PACKAGES.find(({ manifest }) => manifest.source.packageId === id)

  if (!found) return undefined

  return Buffer.from(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(found.manifest)),
      ...Object.fromEntries(
        Object.entries(found.files).map(([path, text]) => [path, strToU8(text)]),
      ),
    }),
  )
}
