// An app from before the instruction review confirms replacing edits without saying which files
// it read. The server keeps what each check showed that person, so their confirmation covers
// those files only: an edit saved since then asks for a new check.
import { recentReviews, reviews } from '@/mexerica/skill-packs/reviews'

const shownTo = (scope: string, userId: string) => ({
  userId,
  scope,
  packId: 'github-links',
  kind: 'update' as const,
})

export async function rememberShown(scope: string, userId: string, keys: Record<string, string>) {
  if (Object.keys(keys).length > 0)
    await reviews.issue({ ...shownTo(scope, userId), commits: keys })
}

/** `reviewed`, with what this person was last shown for each overwrite that names no review. */
export async function reviewedOrShown(
  scope: string,
  userId: string,
  input: { overwriteEdited: string[]; reviewed?: Record<string, string> },
): Promise<Record<string, string> | undefined> {
  const reviewed = input.reviewed ?? {}
  const unnamed = input.overwriteEdited.filter((name) => !Object.hasOwn(reviewed, name))

  if (unnamed.length === 0) return input.reviewed
  const shown = await recentReviews(shownTo(scope, userId))
  const keyOf = (name: string) =>
    shown.find(({ commits }) => Object.hasOwn(commits, name))?.commits[name] ?? 'not shown'

  return { ...reviewed, ...Object.fromEntries(unnamed.map((name) => [name, keyOf(name)])) }
}
