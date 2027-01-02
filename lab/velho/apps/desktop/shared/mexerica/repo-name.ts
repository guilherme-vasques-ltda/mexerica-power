// A GitHub repository as `owner/name`, checked the same way by the main process and the window.
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/u

/** `owner/name` of a GitHub repository. */
export const isRepoName = (value: string) => REPO.test(value)
