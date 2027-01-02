import { localSwitch } from './local-switch.ts'

export const MULTI_REPO_KEY = 'mexerica.worktree.multiRepo'

const multiRepo = localSwitch(MULTI_REPO_KEY)

export const readMultiRepoEnabled = multiRepo.read
export const setMultiRepoEnabled = multiRepo.set

/** Whether a new isolated copy can cover several repositories: on unless turned off here. */
export const useMultiRepoEnabled = multiRepo.use
