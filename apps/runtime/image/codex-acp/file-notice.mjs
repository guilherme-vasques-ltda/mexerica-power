// codex-acp tells which files a change touches in the call's notice, and its approval names only the
// call. The notice left out a file whose text it could not rebuild, and where a moved one was, so an
// approval could hide them. Name every file: that one with Codex's own diff in `_meta.patch`.
const NOTICE = '    if (content) patches.push(content);'

const EVERY_FILE = `    const previousPath = change.kind.move_path ? { previousPath: change.path } : {};
    patches.push(content ? { ...content, _meta: { ...content._meta, ...previousPath } } : {
      type: "diff",
      oldText: null,
      newText: "",
      path: change.kind.move_path ?? change.path,
      _meta: { kind: change.kind.type, patch: recoverCorruptedDiff(change.diff), ...previousPath }
    });`

export function patchCodexFileNotice(source) {
  if (source.split(NOTICE).length !== 2) throw new Error('Expected one Codex file change notice')

  return source.replace(NOTICE, () => EVERY_FILE)
}
