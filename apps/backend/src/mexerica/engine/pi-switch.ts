// The server's switch for the Pi the app carries: nobody, the teams on a list, or everyone. The
// computer hears it with each ping of its tunnel; an app that hears nothing counts as nobody.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { teams } from '@/lib/identity/shared'

import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

const everyone = () => config.mexericaEngineRemoval || config.mexericaPi === 'everyone'
const listed = () => (config.mexericaPi === 'teams' ? config.mexericaPiTeams : [])

/** Whether this team has Pi. */
export const piOn = (teamId?: string) => everyone() || listed().includes(teamId ?? '')

/** Whether a computer of this person gets it: in any of their teams. */
export async function piOnFor(userId: string): Promise<boolean> {
  if (everyone()) return true
  const ids = listed().filter((id) => ObjectId.isValid(id))

  if (!ids.length || !ObjectId.isValid(userId)) return false

  return Boolean(
    await teams().findOne(
      {
        _id: { $in: ids.map((id) => new ObjectId(id)) },
        deletedAt: { $exists: false },
        members: { $elemMatch: { userId: new ObjectId(userId), deletedAt: { $exists: false } } },
      },
      { projection: { _id: 1 } },
    ),
  )
}

/** What a team without Pi may start an Agent on unasked; a Pi the person installed is theirs. */
export const startsUnasked = (teamId: string) => {
  const on = piOn(teamId)

  return ({ provider, local }: Pick<RuntimeInstance, 'provider' | 'local'>) =>
    on || provider !== 'pi' || !(local?.carried || local?.mexericaAi)
}
