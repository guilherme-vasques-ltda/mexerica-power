// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Tab } from './model'

/**
 * Whether this conversation's composer offers its own permission mode menu.
 * A Task under a Bot (`credentialSource`) runs in the Bot's mode, so it has none.
 */
export function ownsPermissionMode(
  tab: Pick<Tab, 'sessionId' | 'readOnly' | 'foreign' | 'canManage' | 'berga' | 'credentialSource'>,
): boolean {
  return Boolean(
    tab.sessionId &&
    !tab.berga &&
    !tab.readOnly &&
    (!tab.foreign || tab.canManage) &&
    !tab.credentialSource,
  )
}
