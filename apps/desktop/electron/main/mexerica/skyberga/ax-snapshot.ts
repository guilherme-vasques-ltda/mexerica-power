// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { OverlayTarget } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { WindowsPagePresentation } from './windows-ax.ts'
import type { PageHeadings } from './windows-headings.ts'

type Bounds = OverlayTarget['bounds']
export type Node = {
  index: number
  parent_index: number | null
  depth: number
  role: string
  /** A sheet or a dialog of the system or the app, over the rest. */
  notice?: true
  label?: string
  title?: string
  description?: string
  text?: string
  automation_id?: string
  /** Whether an option is chosen, when it says so. */
  on?: boolean
  /** What kind of its role it is, when it has one: a switch is a check box of kind `AXSwitch`. */
  subrole?: string
  /** Whether an option says it is selected, which is how a tab says it is the one in front. */
  selected?: boolean
  /** A field that holds some text. What it holds is not kept here. */
  filled?: true
  /** What a list to choose from has chosen. It is for the question on this computer, never sent. */
  chosen?: string
  enabled?: boolean
  frame?: Bounds
  element_token?: string
}
/** Structured output from get_window_state, with display metadata supplied by the main process. */
export type AxSnapshot = WindowsPagePresentation & {
  snapshot_id: string
  pid: number
  window_id: number
  frontmost: boolean
  observedAt: number
  surfaceIdentity: string
  windowFrame: Bounds
  displayId: string
  scale: number
  appName: string
  windowTitle: string
  site?: string | null
  bundleId?: string
  /** `started/helper:number`: when the app started and the helper's number for the tab in front. */
  tab?: string
  windowsHeadings?: PageHeadings
  numbers?: string
  /** The driver stopped before the end: of a whole read, or only of a short one (`start`). */
  cut?: true | 'start'
  watchObservations?: readonly unknown[]
  nodes: readonly Node[]
}
