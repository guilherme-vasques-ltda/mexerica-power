/**
 * A request from a sandboxed page counts only while the user is acting on its
 * frame: the click inside it gave the app transient user activation, and focus
 * is in it. Used by the visualization and the artifact frames.
 */
export function userIsActingOn(frame: HTMLIFrameElement | null): boolean {
  const activation = (navigator as { userActivation?: { isActive: boolean } }).userActivation

  return Boolean(frame && activation?.isActive && document.activeElement === frame)
}
