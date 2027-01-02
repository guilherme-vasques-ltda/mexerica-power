// Mexerica (MEP-2716): which names of a project are files anyone here may touch. On its own so the
// Desktop can use it without bundling the server.
/** Never read nor listed, in any letter case: git's own, the engines' settings and key files. */
const CLOSED =
  /^(?:\.git|\.claude|\.codex|\.mcp\.json|\.envrc|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** A part of a path that no system reads as another name: no stream, short name, tail dot or space. */
export const plainPart = (part) =>
  part !== '' &&
  part !== '.' &&
  part !== '..' &&
  !/[:\\\0]|[. ]$|~\d/.test(part) &&
  !CLOSED.test(part)
