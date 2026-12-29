// Serialized into the adapters beside the skills sync (adapter-patches.mjs), so it must stay
// self-contained.
//
// `fetch` for the skills, asked about again before every prompt. Node drops an idle connection
// after 4 s, so nearly every turn paid for a new one. This keeps one per address for 75 s, on a
// dispatcher of its own made like the process's, so the proxy variables and certificates hold.
//
// A kept connection can be dead without a sign of it: the computer slept, or changed networks.
// So one not used for 75 s by the clock is not used again, and one that fails, or says nothing
// for half a second, gets a new one beside it: whichever answers first counts. Only a question
// that can be answered 304 uses a kept one: a whole download may take longer to begin.
export function mexericaKeptFetch() {
  const idleMs = 75_000
  const silentMs = 500
  const kept = new Map()

  return async (url, init) => {
    // Node makes the process's dispatcher when the first of fetch's classes is used.
    new Response()
    const { constructor: Dispatcher } =
      globalThis[Symbol.for('undici.globalDispatcher.2')] ??
      globalThis[Symbol.for('undici.globalDispatcher.1')] ??
      {}

    // Someone else's dispatcher: not ours to copy.
    if (!['Agent', 'EnvHttpProxyAgent'].includes(Dispatcher?.name)) return fetch(url, init)
    const ask = async (dispatcher, signal) => {
      const response = await fetch(url, { ...init, dispatcher, signal })

      kept.set(url, { dispatcher, usedAt: Date.now() })

      return response
    }
    const askAnew = () => ask(new Dispatcher({ keepAliveTimeout: idleMs }), init.signal)
    const last = kept.get(url)

    // Kept again once it answers.
    kept.delete(url)
    if (!last || !('if-none-match' in init.headers) || Date.now() - last.usedAt >= idleMs)
      return askAnew()
    const drop = new AbortController()
    const held = ask(last.dispatcher, AbortSignal.any([init.signal, drop.signal]))
    let answered = false
    let timer
    const heard = held.then(
      () => (answered = true),
      () => {},
    )
    const silence = new Promise((resolve) => {
      timer = setTimeout(resolve, silentMs)
    })

    await Promise.race([heard, silence])
    clearTimeout(timer)
    if (answered) return held
    const anew = askAnew()
    const first = await Promise.any([held, anew]).catch(() => anew)

    if (!answered) drop.abort()

    return first
  }
}
