export type Material = 'rules' | 'contexts'
export type Asset = 'prompts' | 'skills' | Material | 'sop' | 'tools' | 'cases' | 'principles'
export const templates: Record<Asset, string>
export const kinds: readonly Asset[]
export const areas: readonly (Asset | 'inbox')[]
export const groups: Record<Material, readonly string[]>
export function isMaterial(area: string): area is Material
export function isComposable(area: string): area is Material | 'prompts'
export function groupOf(path: string): string
export function editFields(
  category: Asset | 'inbox',
  name: string,
  path: string,
  base: string,
  text: string,
): {
  category: Asset | 'inbox'
  name: string
  path: string
  base: string
  text: string
  folder: string
  slug: string
}
export const ruleSources: Record<string, { label: string; file: string; title: string }>
export const byteLimit: number
export const configName: RegExp
export const renameHint: string
export function nameIssue(name: string): string | undefined
export function textIssue(body: string): string | undefined
export function decodeMarkdown(bytes: ArrayBuffer): string
export function textBlock(value: string): string
export function materialSection(body: string): string
