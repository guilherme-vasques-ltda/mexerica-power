/** A private review has one original plus a bounded set of captures, in note order. */
export const MAX_PAGE_MARKS = 5

export function pageImagesFit(images: ArrayBuffer[]): boolean {
  return (
    images.length > 0 &&
    images.length <= MAX_PAGE_MARKS &&
    images.every((image) => image instanceof ArrayBuffer && image.byteLength > 0) &&
    images.reduce((size, image) => size + image.byteLength, 0) <= 5 * 1024 * 1024
  )
}
