import type { KeyStore } from '../compatible-connection.ts'
import type { ImageConnections } from '../image-connections.ts'
import type { EngineCards } from './card.ts'
import type { OwnKey } from './catalog-pi.ts'
import type { EngineHost } from './host.ts'
import type { Identity } from './profile.ts'
import type { QuickDecision } from './quick-decision.ts'

export type CatalogSettings = {
  quickDecision?: QuickDecision
  connections?: ImageConnections
  legacy?: EngineCards
  modelList?: () => boolean
  cardOff?: (card: string) => boolean
  /** The connection Pi keeps on this computer with the same key at the same address. */
  piConnection?: (owner: string, key: OwnKey) => string | undefined
  host: EngineHost
  file: string
  root: string
  keys: KeyStore
  identity: () => Identity | null
  notify: () => void
}
