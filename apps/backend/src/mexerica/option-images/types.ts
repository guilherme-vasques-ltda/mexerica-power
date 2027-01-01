/** A part of a picture, as fractions of its width and height. */
export type ImageCrop = { x: number; y: number; width: number; height: number }

/** What is kept and sent to the owner: ids and type, never a URL. */
export type OptionImage = {
  groupId: string
  fileId: string
  contentType: string
  alt: string
  crop?: ImageCrop
}

/** More about one of a question's `options`, matched by its exact text. */
export type OptionDetail = { option: string; effect?: string; image?: OptionImage }

/** As the agent asks: it knows the group and the file names it pushed, not their ids. */
export type AskedOptionDetail = {
  option: string
  effect?: string
  image?: { groupId: string; fileName?: string; alt: string; crop?: ImageCrop }
}
