const STEPPED = new Set(['spin', 'codex-shimmer'])

// The spinner and the turn shimmer both step 15 times a second, but each starts when its element
// mounts, so they tick on different refreshes and the window draws more than 15 frames a second.
// One shared start time puts their steps on the same frames.
export function syncStepAnimations(): () => void {
  let frame = 0

  const sync = () => {
    frame = 0

    for (const animation of document.getAnimations()) {
      const { animationName, playState, startTime } = animation as CSSAnimation

      // A start time would set a paused one running again, past the style that rests it.
      if (STEPPED.has(animationName) && playState === 'running' && startTime !== 0)
        animation.startTime = 0
    }
  }
  // Once per frame: a pass per event gets slow when many spinners mount together.
  const queue = () => {
    frame ||= requestAnimationFrame(sync)
  }
  const started = ({ animationName }: AnimationEvent) => {
    if (STEPPED.has(animationName)) queue()
  }

  document.addEventListener('animationstart', started)
  // The shimmer rests while the window is away (windowAway.ts) and comes back out of step.
  window.addEventListener('focus', queue)

  return () => {
    cancelAnimationFrame(frame)
    document.removeEventListener('animationstart', started)
    window.removeEventListener('focus', queue)
  }
}
