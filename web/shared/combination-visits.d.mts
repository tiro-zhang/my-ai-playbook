export type CombinationVisit = { id: string; time: number }

export function combinationVisitsKey(libraryId: string): string
export function readCombinationVisits(key: string, storage?: Storage): CombinationVisit[]
export function rememberCombinationVisit(
  key: string,
  current: CombinationVisit[],
  id: string,
  time?: number,
  storage?: Storage,
): CombinationVisit[]
export function recentCombinations<T extends { id: string }>(
  visits: CombinationVisit[],
  items: T[],
): T[]
