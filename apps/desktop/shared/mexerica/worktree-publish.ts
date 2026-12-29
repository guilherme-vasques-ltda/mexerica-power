// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type PublishScope = 'staged' | 'all' | 'saved'

export type PublishSelection = { scope: PublishScope; token: string }

export type PublishPreview = {
  selection: PublishSelection
  savedSelection?: PublishSelection
  head: string
  files: string[]
  fileCount: number
  savedCount: number
  draftCount: number
}
