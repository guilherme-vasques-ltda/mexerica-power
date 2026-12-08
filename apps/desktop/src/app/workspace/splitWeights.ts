// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type SplitBranch = {
  direction: 'row' | 'column'
  children: SplitLayout[]
  weights?: number[]
}

export type SplitLayout = { id: string } | SplitBranch

export type LayoutBox = { left: number; top: number; width: number; height: number }

export type SplitDivider = {
  /** Tree path of child indices from root to the branch owning this divider. */
  path: number[]
  /** Boundary between `children[index]` and `children[index + 1]`. */
  index: number
  /** Branch axis: `'row'` renders a vertical col-resize bar; `'column'` renders a horizontal row-resize bar. */
  direction: 'row' | 'column'
  /** Position and span in desk percentage units (`0..100`). */
  left: number
  top: number
  width: number
  height: number
  /** Owning branch's span along its split axis in desk percentage units (`0..100`). */
  branchSpan: number
}

const DEFAULT_MIN_FRACTION = 0.15
const FULL_BOX: LayoutBox = { left: 0, top: 0, width: 100, height: 100 }

/** Normalized positive weight fractions summing to 1, or null when omitted/invalid. */
export function validBranchWeights(branch: SplitBranch): number[] | null {
  const { weights, children } = branch

  if (!Array.isArray(weights) || weights.length !== children.length) return null
  let total = 0

  for (const weight of weights) {
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) return null
    total += weight
  }
  if (!Number.isFinite(total) || total <= 0) return null
  const normalized = weights.map((weight) => weight / total)

  if (!normalized.every((share) => Number.isFinite(share) && share > 0)) return null

  return normalized
}

/** Normalized positive shares for a branch (falling back to equal shares). */
export function branchWeights(branch: SplitBranch): number[] {
  return validBranchWeights(branch) ?? branch.children.map(() => 1 / branch.children.length)
}

/** Computes child layout boxes for one branch, preserving exact `span / n` division when unweighted. */
export function childBoxes(branch: SplitBranch, rect: LayoutBox): LayoutBox[] {
  const horizontal = branch.direction === 'row'
  const weights = validBranchWeights(branch)
  const count = branch.children.length

  if (!weights) {
    return branch.children.map((_, index) => ({
      left: rect.left + (horizontal ? (index * rect.width) / count : 0),
      top: rect.top + (horizontal ? 0 : (index * rect.height) / count),
      width: horizontal ? rect.width / count : rect.width,
      height: horizontal ? rect.height : rect.height / count,
    }))
  }

  let offset = 0

  return weights.map((share) => {
    const box: LayoutBox = {
      left: rect.left + (horizontal ? offset * rect.width : 0),
      top: rect.top + (horizontal ? 0 : offset * rect.height),
      width: horizontal ? share * rect.width : rect.width,
      height: horizontal ? rect.height : share * rect.height,
    }

    offset += share

    return box
  })
}

/** Returns every draggable boundary in the split tree with desk-percentage geometry. */
export function splitDividers(
  layout: SplitLayout,
  rect: LayoutBox = FULL_BOX,
  path: number[] = [],
): SplitDivider[] {
  if ('id' in layout) return []
  const horizontal = layout.direction === 'row'
  const boxes = childBoxes(layout, rect)
  const dividers: SplitDivider[] = []

  for (let index = 0; index < layout.children.length; index++) {
    const box = boxes[index]

    if (index < layout.children.length - 1) {
      dividers.push({
        path,
        index,
        direction: layout.direction,
        left: horizontal ? box.left + box.width : rect.left,
        top: horizontal ? rect.top : box.top + box.height,
        width: horizontal ? 0 : rect.width,
        height: horizontal ? rect.height : 0,
        branchSpan: horizontal ? rect.width : rect.height,
      })
    }
    dividers.push(...splitDividers(layout.children[index], box, [...path, index]))
  }

  return dividers
}

/** Adjusts the boundary between `children[index]` and `children[index + 1]` by a branch fraction `delta`. */
export function resizeSplit(
  layout: SplitLayout,
  path: number[],
  index: number,
  delta: number,
  minFraction = DEFAULT_MIN_FRACTION,
): SplitLayout {
  if ('id' in layout) return layout
  if (path.length > 0) {
    const [head, ...rest] = path

    if (!Number.isInteger(head) || head < 0 || head >= layout.children.length) return layout
    const updated = resizeSplit(layout.children[head], rest, index, delta, minFraction)

    if (updated === layout.children[head]) return layout
    const children = [...layout.children]

    children[head] = updated

    return { ...layout, children }
  }
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= layout.children.length - 1 ||
    !Number.isFinite(delta)
  )
    return layout
  const shares = branchWeights(layout)
  const pairTotal = shares[index] + shares[index + 1]
  const safeMin = Number.isFinite(minFraction) ? Math.max(1e-6, minFraction) : DEFAULT_MIN_FRACTION
  const min = Math.min(safeMin, pairTotal / 2)
  const leftShare = Math.min(pairTotal - min, Math.max(min, shares[index] + delta))

  if (Math.abs(leftShare - shares[index]) < 1e-9) return layout
  const weights = [...shares]

  weights[index] = leftShare
  weights[index + 1] = pairTotal - leftShare
  if (!weights.every((share) => Number.isFinite(share) && share > 0)) return layout

  return { ...layout, weights }
}

/** Restores equal sizing on the branch at `path`, omitting `weights`. */
export function equalizeSplit(layout: SplitLayout, path: number[]): SplitLayout {
  if ('id' in layout) return layout
  if (path.length > 0) {
    const [head, ...rest] = path

    if (!Number.isInteger(head) || head < 0 || head >= layout.children.length) return layout
    const updated = equalizeSplit(layout.children[head], rest)

    if (updated === layout.children[head]) return layout
    const children = [...layout.children]

    children[head] = updated

    return { ...layout, children }
  }
  if (layout.weights === undefined) return layout

  return { direction: layout.direction, children: layout.children }
}
