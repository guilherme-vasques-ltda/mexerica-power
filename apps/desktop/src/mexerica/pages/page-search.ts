import type { PrivatePage } from '../../../shared/mexerica/page-library'
import type { ListedPage, PageVisibility } from '../../../shared/mexerica/pages'

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const searchWords = (query: string) => plain(query).split(/\s+/u).filter(Boolean)

export function matchingPrivatePages(pages: PrivatePage[], query: string): PrivatePage[] {
  const words = searchWords(query)

  return pages.filter((page) => {
    const text = plain(`${page.title} ${page.agentName}`)

    return words.every((word) => text.includes(word))
  })
}

/** The pages whose name or address has every word typed, accents aside. */
export function matchingPages(
  pages: ListedPage[],
  query: string,
  access: PageVisibility | 'all',
): ListedPage[] {
  const words = searchWords(query)

  return pages.filter((page) => {
    const text = plain(`${page.title} ${page.slug}`)

    return (access === 'all' || page.visibility === access) && words.every((w) => text.includes(w))
  })
}
