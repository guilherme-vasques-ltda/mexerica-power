// Mexerica (MEP-2716): which names of a project are files anyone here may touch. On its own so the
// Desktop can use it without bundling the server.
/** Never read nor listed, in any letter case: git's own, the engines' settings and key files. */
const CLOSED =
  /^(?:\.git|\.claude|\.codex|\.mcp\.json|\.envrc|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** Never written either: git's own files and hooks, and key files. No confirmation lifts these. */
const NEVER_WRITTEN =
  /^(?:\.git|\.gitattributes|\.gitmodules|\.husky|\.githooks|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** A part of a path that no system reads as another name: no stream, short name, tail dot or space. */
const oneName = (part) =>
  part !== '' && part !== '.' && part !== '..' && !/[:\\\0]|[. ]$|~\d/.test(part)

export const plainPart = (part) => oneName(part) && !CLOSED.test(part)

/** The AI's and the editor's settings may be prepared, unseen; they start unticked (changes.mjs). */
export const writablePart = (part) => oneName(part) && !NEVER_WRITTEN.test(part)
