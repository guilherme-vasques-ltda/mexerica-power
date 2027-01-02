import noDuplicateComment from './no-duplicate-comment.js'
import noHistoryReferenceComment from './no-history-reference-comment.js'
import noLargeCommentBlock from './no-large-comment-block.js'
import noLocalRecordGuard from './no-local-record-guard.js'
import noOrphanedDocComment from './no-orphaned-doc-comment.js'
import noRawDuplicateKey from './no-raw-duplicate-key.js'
import noRawSha256 from './no-raw-sha256.js'
import noRawSubscribe from './no-raw-subscribe.js'
import noUnawaitedAsyncAssertion from './no-unawaited-async-assertion.js'

export default {
  meta: { name: 'nuphos', version: '1.0.0' },
  rules: {
    'no-large-comment-block': noLargeCommentBlock,
    'no-duplicate-comment': noDuplicateComment,
    'no-history-reference-comment': noHistoryReferenceComment,
    'no-local-record-guard': noLocalRecordGuard,
    'no-orphaned-doc-comment': noOrphanedDocComment,
    'no-raw-duplicate-key': noRawDuplicateKey,
    'no-raw-sha256': noRawSha256,
    'no-raw-subscribe': noRawSubscribe,
    'no-unawaited-async-assertion': noUnawaitedAsyncAssertion,
  },
}
