// codex-acp tells which files a change touches in the call's notice, and its approval names only the
// call. The notice left out a file whose text it could not rebuild, and where a moved one was, so an
// approval could hide them. Name every file: that one with Codex's own diff in `_meta.patch`. Each
// says how many files there are, so the server can tell a whole notice from an older adapter's.
const NOTICE = '    if (content) patches.push(content);'

const EVERY_FILE = `    const whole = {
      files: item.changes.length,
      ...change.kind.move_path ? { previousPath: change.path } : {}
    };
    patches.push(content ? { ...content, _meta: { ...content._meta, ...whole } } : {
      type: "diff",
      oldText: null,
      newText: "",
      path: change.kind.move_path ?? change.path,
      _meta: { kind: change.kind.type, patch: recoverCorruptedDiff(change.diff), ...whole }
    });`

export function patchCodexFileNotice(source) {
  if (source.split(NOTICE).length !== 2) throw new Error('Expected one Codex file change notice')

  return source.replace(NOTICE, () => EVERY_FILE)
}
