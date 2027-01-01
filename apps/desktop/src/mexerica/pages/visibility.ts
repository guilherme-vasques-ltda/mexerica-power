import type { OnlinePage, PageVisibility } from '../../../shared/mexerica/pages'

export const changePageVisibility = (
  { id, version }: Pick<OnlinePage, 'id' | 'version'>,
  visibility: PageVisibility,
) => window.api.mexericaPages({ kind: 'visibility', id, version, visibility })
