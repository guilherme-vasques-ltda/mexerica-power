// The posts scheduled in Otto (MEP-1289) on the grid: read only, one per scheduled post, under
// the "Scheduled posts" box; they are changed by the person in Otto or by a Bot in the chat.
import type { OttoScheduledPost } from '../../../shared/mexerica/otto.ts'

export type OttoOccurrence = {
  key: string
  otto: OttoScheduledPost
  start: Date
  status: 'scheduled'
  color: string
}

export const OTTO_SOURCE = 'otto'

/** The first line of the post, short enough for a chip. */
export const ottoTitle = (post: OttoScheduledPost) => {
  const line = post.text.split('\n').find((row) => row.trim()) ?? ''

  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

export function ottoOccurrences(
  posts: readonly OttoScheduledPost[],
  start: Date,
  end: Date,
  color = OTTO_SOURCE,
): OttoOccurrence[] {
  return posts.flatMap((otto) => {
    const at = new Date(otto.scheduledAt)

    return !Number.isNaN(at.getTime()) && at >= start && at < end
      ? [
          {
            key: `otto:${otto.accountId}:${otto.postId}`,
            otto,
            start: at,
            status: 'scheduled' as const,
            color,
          },
        ]
      : []
  })
}
