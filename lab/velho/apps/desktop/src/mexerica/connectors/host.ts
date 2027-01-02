import { createContext } from 'react'

import type { WorkspaceController } from '../../app/workspace/useWorkspaceController'
import type { UserInfo } from '../../types'

/** The workspace the Connectors page acts on: its tab, the accounts, the dialogs it opens. */
export const ConnectorsPageHost = createContext<{ ws: WorkspaceController; user: UserInfo } | null>(
  null,
)

/** True inside the Connectors page, whose header already shows the title and description. */
export const ConnectorsPageFrame = createContext(false)
