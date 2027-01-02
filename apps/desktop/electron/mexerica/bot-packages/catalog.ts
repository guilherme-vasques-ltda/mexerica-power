import {
  CONTABILIDADE_BRASIL_ENABLED,
  EVERYDAY_AGENTS_ENABLED,
  MEXERICA_FISCAL_BR_ENABLED,
  MEXERICA_GAMES_ENABLED,
  MEXERICA_MOTION_ENABLED,
} from '../../../src/mexerica/availability.ts'

import descriptions from './descriptions.json' with { type: 'json' }
import { everydayPackages } from './everyday.ts'
import contaCard from './packages/contabilidade-brasil/card.json' with { type: 'json' }
import contaManifest from './packages/contabilidade-brasil/manifest.json' with { type: 'json' }
import fiscalCard from './packages/gestao-tributaria-br/card.json' with { type: 'json' }
import fiscalManifest from './packages/gestao-tributaria-br/manifest.json' with { type: 'json' }
import gravatangaCard from './packages/gravatanga/card.json' with { type: 'json' }
import gravatangaManifest from './packages/gravatanga/manifest.json' with { type: 'json' }
import humananaCard from './packages/humanana/card.json' with { type: 'json' }
import humananaManifest from './packages/humanana/manifest.json' with { type: 'json' }
import instaperaCard from './packages/instapera/card.json' with { type: 'json' }
import instaperaManifest from './packages/instapera/manifest.json' with { type: 'json' }
import gamesCard from './packages/mexerica-games/card.json' with { type: 'json' }
import gamesManifest from './packages/mexerica-games/manifest.json' with { type: 'json' }
import motionCard from './packages/mexerica-motion/card.json' with { type: 'json' }
import motionManifest from './packages/mexerica-motion/manifest.json' with { type: 'json' }
import tubacateCard from './packages/tubacate/card.json' with { type: 'json' }
import tubacateManifest from './packages/tubacate/manifest.json' with { type: 'json' }
import xuxuCard from './packages/xuxu/card.json' with { type: 'json' }
import xuxuManifest from './packages/xuxu/manifest.json' with { type: 'json' }

import type { BotPackageCard } from '../../../src/mexerica/bot-packages/contract.ts'

type Card = Pick<
  BotPackageCard,
  'author' | 'category' | 'role' | 'summary' | 'highlights' | 'examples'
>
export type PackageManifest = {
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
type Source = {
  manifest: PackageManifest
  card: Card
  descriptions: Record<string, string>
}

/** Only packages whose every part works today are listed here (README.md). */
const PACKAGES: readonly Source[] = [
  ...(EVERYDAY_AGENTS_ENABLED ? everydayPackages : []),
  {
    manifest: humananaManifest,
    card: humananaCard,
    descriptions: descriptions.humanana,
  },
  {
    manifest: gravatangaManifest,
    card: gravatangaCard,
    descriptions: descriptions.gravatanga,
  },
  {
    manifest: xuxuManifest,
    card: xuxuCard,
    descriptions: descriptions.xuxu,
  },
  {
    manifest: instaperaManifest,
    card: instaperaCard,
    descriptions: descriptions.instapera,
  },
  {
    manifest: tubacateManifest,
    card: tubacateCard,
    descriptions: descriptions.tubacate,
  },
  ...(CONTABILIDADE_BRASIL_ENABLED
    ? [
        {
          manifest: contaManifest,
          card: contaCard,
          descriptions: descriptions['contabilidade-brasil'],
        },
      ]
    : []),
  ...(MEXERICA_FISCAL_BR_ENABLED
    ? [
        {
          manifest: fiscalManifest,
          card: fiscalCard,
          descriptions: descriptions['gestao-tributaria-br'],
        },
      ]
    : []),
  ...(MEXERICA_MOTION_ENABLED
    ? [
        {
          manifest: motionManifest,
          card: motionCard,
          descriptions: descriptions['mexerica-motion'],
        },
      ]
    : []),
  ...(MEXERICA_GAMES_ENABLED
    ? [
        {
          manifest: gamesManifest,
          card: gamesCard,
          descriptions: descriptions['mexerica-games'],
        },
      ]
    : []),
]

function cardOf({ manifest, card, descriptions }: Source): BotPackageCard {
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
      description: descriptions[directory] ?? '',
    })),
    commands: bot.commands.map(({ key, description, needs = [] }) => ({ key, description, needs })),
  }
}

export const listBotPackages = () => PACKAGES.map(cardOf)

/** The manifest of an offered package, for the ZIP built when a package is installed. */
export const packageManifest = (id: string): PackageManifest | undefined =>
  PACKAGES.find(({ manifest }) => manifest.source.packageId === id)?.manifest
