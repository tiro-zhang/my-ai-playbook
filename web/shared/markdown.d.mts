export const facets: readonly ['scenes', 'tools', 'tags']
export type Fields = Record<(typeof facets)[number], string[]>
export type Info = Fields & {
  title: string
  warning?: string
  sources: string[]
  headings: { label: string; anchor: string; level: number }[]
  state: string
  description?: string
  prompt?: string
  summary: string
}
export function unique(values: string[]): string[]
export function inspect(path: string, text: string): Info
export function relative(from: string, to: string): string
export function relocateLinks(text: string, from: string, to: string): string
export function destination(path: string, href: string): string
export function setFields(text: string, fields: Partial<Fields>): string
export function setState(text: string, state: string): string
export function visibleBody(text: string): string
export function slug(label: string): string

export function localReferences(
  path: string,
  text: string,
): { target: string; image: boolean; line: number }[]
