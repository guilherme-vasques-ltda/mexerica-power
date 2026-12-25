import { cachedSwitch } from '../cached-switch.ts'

export const REDUCE_IMAGES_KEY = 'mexerica.vision.reduceImages'

/** Whether Vision reduces attached images on this computer. On by default. */
const reduceImages = cachedSwitch(REDUCE_IMAGES_KEY)

export const readReduceImages = reduceImages.read
export const setReduceImages = reduceImages.set
export const useReduceImages = reduceImages.use
export const resetReduceImagesForTest = reduceImages.reset
