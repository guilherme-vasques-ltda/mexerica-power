import type { VideoMime } from '../../../shared/mexerica/video-attachments.ts'

export function loadClip(mime: VideoMime, encoded: string): Promise<number | null>
export function sampleClip(times: readonly number[], maxEdge: number): Promise<string[] | null>
