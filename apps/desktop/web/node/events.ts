type Listener = (...args: unknown[]) => void
export class EventEmitter {
  private readonly all = new Map<string, Set<Listener>>()
  on(name: string, listener: Listener) {
    this.all.set(name, (this.all.get(name) ?? new Set()).add(listener))

    return this
  }
  once(name: string, listener: Listener) {
    const run: Listener = (...args) => {
      this.off(name, run)
      listener(...args)
    }

    return this.on(name, run)
  }
  off(name: string, listener: Listener) {
    this.all.get(name)?.delete(listener)

    return this
  }
  emit(name: string, ...args: unknown[]) {
    for (const listener of this.all.get(name) ?? []) listener(...args)

    return true
  }
  addListener = this.on.bind(this)
  removeListener = this.off.bind(this)
  setMaxListeners() {
    return this
  }
}
export const once = () => Promise.reject(new Error('Not available in the browser: events.once'))
export default EventEmitter
