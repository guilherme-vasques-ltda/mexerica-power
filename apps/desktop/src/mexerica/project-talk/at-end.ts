/** How close to the end still counts as reading the end. */
const AT_END = 80

/**
 * Whether the conversation still follows its end after a scroll. Only going up leaves it: content
 * that grew under the reader, before this scroll was told, is not the reader leaving.
 */
export function followsEnd(
  followed: boolean,
  lastTop: number,
  box: { scrollHeight: number; scrollTop: number; clientHeight: number },
) {
  if (box.scrollHeight - box.scrollTop - box.clientHeight < AT_END) return true

  return followed && box.scrollTop >= lastTop
}
