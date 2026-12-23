// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the desktop's main process and the bar at the top of the screen tell each other.

/** What the bar says of the work. Translated, and never a password or typed text. */
export type Activity = {
  step: string | null
  /** What only the person can do, in one line. */
  needs: string | null
  /** The step goes on until someone says stop, as in scrolling. */
  hold: boolean
  /** A request nobody answered in time. Its step was not done, and the person has to ask again. */
  missed: boolean
}
export type BarMove = 'start' | 'move' | 'end' | 'home'
/** What the page draws around: the camera, and whether the bar hangs from the top edge. */
export type BarFrame = { notch: { width: number; height: number } | null; home: boolean }
export type BarUpdate = Activity & BarFrame
