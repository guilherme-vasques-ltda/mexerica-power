import { actorFor, permissions, missing } from './access'
import { readonly, summary, titleOnly } from './catalog'
import { readComments } from './comments'
import { placeOf } from './place-view'
import { documents } from './storage'
import { documentLinks } from './wiki-links'
import type { Actor } from './access'
import type { View } from './catalog'
import type { DocumentRow, Revision } from './storage'
import type { BotStorageContext } from '../bot-storage/files'
export async function metadata(
  ctx: BotStorageContext,
  actor: Actor,
  row: DocumentRow,
  rev: Revision,
  view?: View,
) {
  const wiki = view === 'wiki'

  // Storage may be remote. Drop a result that lost its grant, audience or publication
  // during the read, even when the version number itself did not change.
  const links = await documentLinks(row, rev, wiki, !actor.botId)
  const live = await actorFor(actor.teamId, actor.userId, actor.botId)
  const rights = wiki ? readonly : await permissions(live)(row)

  if (
    !rights ||
    !(await documents().findOne(
      {
        _id: row._id,
        teamId: actor.teamId,
        ...(wiki
          ? { 'published.fileId': rev.fileId, publicationId: row.publicationId, archived: false }
          : { sequence: row.sequence }),
      },
      { projection: { _id: 1 } },
    ))
  )
    return missing()
  // Published views cannot disclose private drafts, comments, collaborators, or history.
  const limited = wiki || Boolean(actor.botId) || titleOnly(rights)

  return {
    ...(limited ? {} : await placeOf(actor.teamId, rev, actor.userId)),
    ...(wiki || !limited ? links : {}),
    ...summary(row, rev, view === undefined ? rights : readonly, wiki),
    ...(!limited && view === undefined ? { sequence: row.sequence } : {}),
    ...(wiki && live.teamAdmin && !actor.botId ? { withdrawKey: row.publicationId } : {}),
    grants: !limited && rights.canManage ? row.grants : [],
    comments: limited
      ? []
      : await readComments(
          ctx,
          actor.teamId,
          row.comments.filter((comment) => !comment.external),
        ),
    versions: limited
      ? []
      : [...row.history, row.head].map(({ title, version, createdAt, author }) => ({
          title,
          version,
          createdAt,
          author,
        })),
  }
}
