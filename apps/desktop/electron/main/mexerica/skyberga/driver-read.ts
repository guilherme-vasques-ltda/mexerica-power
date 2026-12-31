// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What one read of a window asks the driver for.
import type { WindowAddress } from './safety-gate.ts'

/**
 * Unless told, the driver stops at 250 elements and one second: around a hundred links into a page.
 * What is around a field can only be compared between readings that reach the end, so acting asks
 * for more, still with a ceiling: every read and the search in it take longer as they grow.
 */
const WHOLE = { max_elements: 2500, timeout_ms: 3000 }

export const readArgs = ({ appPid, windowId }: WindowAddress, session: string, whole: boolean) => ({
  pid: appPid,
  window_id: windowId,
  session,
  tree_format: 'elements',
  include_screenshot: false,
  include_accessibility_tree: true,
  ...(whole && WHOLE),
})
