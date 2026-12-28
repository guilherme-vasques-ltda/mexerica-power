import { BOT_PACKAGES_COLLECTION, eraseBotPackages } from '../bot-packages/store'

import type { TeamDataEntry } from './registry'

export const BOT_PACKAGES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: BOT_PACKAGES_COLLECTION,
    holds:
      'The package a Bot was installed from: its version, skills, commands, listed requirements and the starting notes its owner may have edited',
    exported: false,
    why: 'The package can be installed again from the catalog; it holds no account, key or connection',
    eraseTeam: (teamId: string) => eraseBotPackages({ teamId }),
    eraseAccount: (ownerId: string) => eraseBotPackages({ ownerId }),
  },
]
