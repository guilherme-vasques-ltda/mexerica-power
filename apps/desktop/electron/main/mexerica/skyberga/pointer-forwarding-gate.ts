// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
type Point = { x: number; y: number }
type Bounds = Point & { width: number; height: number }
type Timer = ReturnType<typeof setTimeout> | number

type Options = {
  cursor: () => Point
  bounds: () => Bounds
  forward: (enabled: boolean) => void
  /** Initial mouse movement in HUD content coordinates. */
  enter: (local: Point) => void
  setTimer?: (poll: () => void, delay: number) => Timer
  clearTimer?: (timer: Timer) => void
}

export function createPointerForwardingGate(options: Options) {
  const setTimer = options.setTimer ?? setTimeout
  const clearTimer = options.clearTimer ?? ((timer: Timer) => clearTimeout(timer))
  let timer: Timer | undefined
  let active = false
  let forwarding = false
  let outside = 0

  function stop() {
    active = false
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
    outside = 0
    if (forwarding) {
      forwarding = false
      options.forward(false)
    }
  }

  function poll() {
    if (!active) return
    const { x, y } = options.cursor()
    const bounds = options.bounds()
    const right = bounds.x + bounds.width
    const bottom = bounds.y + bounds.height
    const distance = Math.hypot(
      Math.max(bounds.x - x, 0, x - right),
      Math.max(bounds.y - y, 0, y - bottom),
    )
    const enters = x >= bounds.x - 2 && x < right + 2 && y >= bounds.y - 2 && y < bottom + 2
    const inside = x >= bounds.x && x < right && y >= bounds.y && y < bottom

    // Two actual outside samples are required to leave. Entry uses the larger box,
    // but does not immediately re-trigger on the same stationary outside point.
    if (forwarding) {
      outside = inside ? 0 : outside + 1
      if (outside === 2) {
        forwarding = false
        options.forward(false)
      }
    } else if (enters && (inside || outside === 0)) {
      outside = 0
      forwarding = true
      options.forward(true)
      if (active)
        options.enter({
          x: Math.round(Math.max(0, Math.min(bounds.width - 1, x - bounds.x))),
          y: Math.round(Math.max(0, Math.min(bounds.height - 1, y - bounds.y))),
        })
    } else if (!enters) outside = 0

    if (!active) return
    timer = setTimer(
      () => {
        timer = undefined
        poll()
      },
      distance <= 60 ? 50 : distance <= 180 ? 120 : 250,
    )
  }

  return {
    update(visible: boolean, clickThrough: boolean) {
      if (!visible || !clickThrough) return stop()
      if (active) return
      active = true
      options.forward(false)
      poll()
    },
    stop,
  }
}
