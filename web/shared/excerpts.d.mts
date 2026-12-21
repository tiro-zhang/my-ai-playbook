import type { Position } from '../src/DocumentSearch'
export function excerpts(
  words: string[],
  file: string,
  text: string,
  markdown: boolean,
  start?: number,
): { positions: Position[]; matched: number[]; more?: number } | undefined
