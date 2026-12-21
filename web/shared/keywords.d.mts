export function terms(query: string): string[]
export function literalText(text: string): {
  value: string
  next(words: string[], start?: number): { start: number; end: number } | undefined
}
type SearchEntry = {
  info: import('./markdown.mjs').Info
  path: string
  updated: number
  content: string
}
export function searchable(
  note: SearchEntry,
): Record<'标题' | '路径' | '场景' | '工具' | '标签' | '描述' | '正文', string>
export function matchCandidates<
  Entry extends SearchEntry,
  Hit extends { path: string; matched: number[] },
>(
  candidates: Entry[],
  scope: { page: string; query: string },
  history: string[],
  documents?: Hit[],
): { hits: Map<string, Hit[]>; results: Entry[] }
