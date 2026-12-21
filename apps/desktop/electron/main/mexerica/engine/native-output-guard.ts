import { containsProviderKey } from '../compatible-provider-response.ts'

import type { Turn } from './turn.ts'

const fragmentLength = 16

export function nativeOutputGuard(key: string) {
  const fragments = new Set<string>()

  for (const [segment] of key.matchAll(/[A-Za-z0-9_-]{16,}/gu)) {
    for (let start = 0; start <= segment.length - fragmentLength; start++) {
      const fragment = segment.slice(start, start + fragmentLength)
      const mixedCase = /[A-Z].*[A-Z]/u.test(fragment) && /[a-z].*[a-z]/u.test(fragment)
      const alphanumeric = /[A-Za-z]/u.test(fragment) && /\d.*\d/u.test(fragment)

      if ((mixedCase || alphanumeric) && new Set(fragment).size >= 8) fragments.add(fragment)
    }
  }

  const pattern = fragments.size ? new RegExp([...fragments].join('|'), 'u') : undefined

  return (text: string) => Boolean(pattern?.test(text)) || containsProviderKey(text, key)
}

type PendingCall = { name: string; args: unknown }

function pendingPost({ name, args }: PendingCall) {
  if (
    name === 'channel_post' &&
    args &&
    typeof args === 'object' &&
    'text' in args &&
    typeof args.text === 'string'
  )
    return args.text

  return ''
}

export function nativeVisibleGuard(
  reflectsKey: (text: string) => boolean,
  { history = [], postedText }: Pick<Turn, 'history' | 'postedText'>,
) {
  const previous = history
    .filter(({ role }) => role === 'assistant')
    .map(({ text }) => text)
    .join('')

  return (answer = '', calls: readonly PendingCall[] = []) => {
    const context = previous + (postedText?.().join('') ?? '')
    const pending = calls.map(pendingPost).join('')
    const contains = (text: string) =>
      reflectsKey(text) || (context !== '' && reflectsKey(context + text))

    return contains(answer) || (pending !== '' && contains(pending))
  }
}
