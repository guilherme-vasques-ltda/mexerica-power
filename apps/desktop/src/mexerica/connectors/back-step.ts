/** What Back undoes inside a page before it leaves the page, per workspace pane. */
const steps = new WeakMap<object, () => void>()

/** Sets the pane's step while a page is open inside the one shown; the result withdraws it. */
export function offerBackStep(pane: object, back: () => void): () => void {
  steps.set(pane, back)

  return () => {
    if (steps.get(pane) === back) steps.delete(pane)
  }
}

/** Takes the pane's step; false leaves Back to the workspace's own history. */
export function takeBackStep(pane: object): boolean {
  const back = steps.get(pane)

  if (!back) return false
  back()

  return true
}
