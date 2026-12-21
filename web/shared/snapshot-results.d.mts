import type { Position } from '../src/DocumentSearch'

export type Evidence = {
  label: string
  snippet?: string
  file?: string
  member?: string
  entry?: string
  position?: Pick<Position, 'offset' | 'length'>
  positions?: Position[]
  more?: string
}
export type SnapshotHit = {
  id: string
  key: string
  name: string
  source: string
  version: string
  path: string
  saved: string
  commit: string
  stamp?: string
  title: string
  entry: string
  tier: number
  score: number
  description: string
  evidence: Evidence[]
  members?: string[]
}
export type SnapshotView = 'all' | 'plugins' | 'skills'
export function entryId(hit: SnapshotHit): string
export function originId(hit: SnapshotHit): string
export function mergeSnapshotHits(previous: SnapshotHit[], incoming: SnapshotHit[]): SnapshotHit[]
export function groupSnapshots(items: SnapshotHit[], view?: SnapshotView): SnapshotHit[][]
