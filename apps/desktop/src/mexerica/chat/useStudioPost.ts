import { useCodeFences } from '../code-detect/preference'
import { useGamePost } from '../games/GameChat'
import { useMotionPost } from '../motion/MotionPost'

import type { AgentPersistedMessage } from '../../api'

export function useStudioPost(message: AgentPersistedMessage, text: string) {
  const game = useGamePost(message, text)
  const video = useMotionPost(message, text)

  const post = game ?? video
  const withCodeFences = useCodeFences()

  return { ...post, fenced: withCodeFences(post.text) }
}
