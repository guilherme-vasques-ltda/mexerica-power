import { execFileSync } from 'node:child_process'

const properties = [
  'dark mode of appearance preferences',
  'autohide of dock preferences',
  'screen edge of dock preferences',
]
const call = (statement) =>
  execFileSync(
    'osascript',
    ['-e', `tell application id "com.apple.systemevents" to ${statement}`],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 8000,
    },
  ).trim()
const read = () =>
  call(`get {${properties[0]}, ${properties[1]}, ${properties[2]} as text}`).split(', ')
const set = (index, value) => {
  if (!['true', 'false', 'left', 'bottom', 'right'].includes(value)) throw new Error('Unsupported')
  call(`set ${properties[index]} to ${value}`)
}

export function checkPreferences() {
  let restored = true
  try {
    const initial = read()
    if (initial.length !== 3 || !['left', 'bottom', 'right'].includes(initial[2])) return
    for (const [index, original] of initial.entries()) {
      const next = initial.slice()
      next[index] =
        index === 2 ? (original === 'left' ? 'bottom' : 'left') : String(original !== 'true')
      const start = performance.now()
      try {
        set(index, next[index])
        const confirmed = read().join() === next.join()
        console.log('Preference check', index, confirmed, Math.round(performance.now() - start))
      } finally {
        set(index, original)
        restored = read().join() === initial.join()
      }
      if (!restored) break
    }
    console.log('Preferences restored', restored)
  } catch {
    console.log('Preference check unavailable')
  }
}
