// Why an automatic Wiki run ends before its work is done.

/** Why a run stopped, in a code the page puts into words. `retry` keeps the work for later. */
export class RunFailure extends Error {
  constructor(
    readonly code: string,
    readonly retry = false,
  ) {
    super(code)
  }
}

/** The Wiki, its project or its lease went away during the run: nothing else is written. */
export class WikiGone extends Error {}

/** What a request was put together from changed before it was sent: it is put together again later. */
export class SourcesMoved extends Error {}
