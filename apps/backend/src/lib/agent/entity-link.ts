// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { EntityRef } from './entity-refs'

/**
 * How a tool names an object it made or found (#6602): the `ref` for a post's
 * `refs`, the `uri` for a link in its text. Its own module: the Trigger service it is
 * spread into is one entity-refs reads from.
 */
export const entityLink = (kind: EntityRef['kind'], id: string) => ({
  ref: { kind, id },
  uri: `mexerica://${kind}/${id}`,
})
