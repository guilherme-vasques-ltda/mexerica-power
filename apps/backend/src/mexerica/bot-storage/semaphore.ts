/** A fixed number of slots; a caller that finds none is turned away instead of queued. */
export class Semaphore {
  private used = 0

  constructor(private readonly slots: number) {}

  tryAcquire(): (() => void) | null {
    if (this.used >= this.slots) return null
    this.used++
    let released = false

    return () => {
      if (released) return
      released = true
      this.used--
    }
  }
}
