import type { VideoMime } from '../../../shared/mexerica/video-attachments.ts'

export function seekClip(video: HTMLVideoElement, seconds: number): Promise<void>
export function loadClip(
  mime: VideoMime,
  encoded: string,
  maxSeconds: number,
  seek: typeof seekClip,
): Promise<number | null>
export function sampleClip(
  times: readonly number[],
  maxEdge: number,
  seek: typeof seekClip,
): Promise<string[] | null>
