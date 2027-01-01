// The keys connected on Pi, offered for images beside the embedded engine's own. The key is read
// from Pi's file only when an image is asked for, and only while it is still the same one.
import { createHash } from 'node:crypto'

import {
  connectionKey,
  listConnections,
  piAgentRoot,
} from '../../../../runtime/image/mexerica/pi-connections.mjs'

import { piGoogleAccess } from './pi-google-access.ts'
import { cardAddress } from './pi-pair.ts'

import type { ImageConnection, ImageConnections } from './image-connections.ts'

/** As googleRevision (google-files.mjs) says which key a declaration was made for. */
const digest = (id: string, key: string) =>
  createHash('sha256')
    .update(JSON.stringify([id, key]))
    .digest('hex')

export function piImageConnections(home: string): ImageConnection[] {
  const dir = piAgentRoot(home)
  const read = (id: string) => {
    try {
      return connectionKey(dir, id)
    } catch {
      return null
    }
  }

  try {
    return listConnections(dir).flatMap((row) => {
      const key = read(row.id)

      if (!key) return []
      const revision = digest(row.id, key)

      return [
        {
          revision,
          name: row.name,
          type: row.protocol,
          models: row.models,
          baseUrl: cardAddress(row),
          readKey() {
            const now = read(row.id)

            return Promise.resolve(now && digest(row.id, now) === revision ? now : null)
          },
          googleAuthority: (context) =>
            piGoogleAccess(dir, row.id, context.teamId).authority(context, row.id),
        },
      ]
    })
  } catch {
    return []
  }
}

/** Adds them to what the engine lists; `home` answers only for the account signed in now. */
export function withPiImages(
  connections: ImageConnections,
  home: (userId: string, api: string) => string | undefined,
) {
  const engine = connections.list

  connections.list = (userId, api) => {
    const own = home(userId, api)

    return [...(engine?.(userId, api) ?? []), ...(own ? piImageConnections(own) : [])]
  }
}
