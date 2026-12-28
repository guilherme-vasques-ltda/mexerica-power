import { createDrafts } from '../personal-areas/drafts.ts'

export { draftKey } from '../personal-areas/drafts.ts'

export const { keepDraft, takeDraft, dropDraft, discardDraft, dropScopeDrafts } = createDrafts()
