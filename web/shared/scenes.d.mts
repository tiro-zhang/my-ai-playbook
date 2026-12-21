import type { Note } from '../src/model'
export type Preferences = { custom: string[]; order: string[] }
export type Scene = { name: string; count: number; custom: boolean }
export function sceneKey(name: string): string
export function sceneLabel(name: string): string
export function catalog(
  notes: Note[],
  presets: string[],
  prefs: Preferences,
  savedScenes?: string[],
): { scenes: Scene[]; unassigned: number; total: number }
export function matchesScene(note: Note, selected?: string[], unassigned?: boolean): boolean
export function facetValue(value: string): string
export function parseValues(text: string): string[]
