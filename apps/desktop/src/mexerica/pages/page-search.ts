import type { ListedPage, PageVisibility } from '../../../shared/mexerica/pages'

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The pages whose name or address has every word typed, accents aside. */
export function matchingPages(
  pages: ListedPage[],
  query: string,
  access: PageVisibility | 'all',
): ListedPage[] {
  const words = plain(query).split(/\s+/u).filter(Boolean)

  return pages.filter((page) => {
    const text = plain(`${page.title} ${page.slug} ${page.url}`)

    return (access === 'all' || page.visibility === access) && words.every((w) => text.includes(w))
  })
}
