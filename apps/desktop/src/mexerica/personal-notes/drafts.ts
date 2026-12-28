import { createDrafts } from '../personal-areas/drafts.ts'

export { draftKey } from '../personal-areas/drafts.ts'

export const { keepDraft, hasDraft, takeDraft, dropDraft, discardDraft, dropScopeDrafts } =
  createDrafts()
