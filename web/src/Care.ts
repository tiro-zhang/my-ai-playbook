import { createContext, useContext } from 'react'
import type { Combination } from './TaskLibrary'

export type CareView =
  | { type: 'history'; path: string; basis?: string }
  | { type: 'status'; path?: string; name?: string; tool?: string }
  | { type: 'health' }
  | { type: 'trash' }
  | { type: 'details'; path: string }
  | { type: 'edit'; path: string }
  | { type: 'combo'; item: Combination }

export const CareContext = createContext<(view: CareView) => void>(() => {})
export const useCare = () => useContext(CareContext)
export type Layer = { close: () => void; active: boolean; libraryId: string }
export const checkedTime = (at?: number) =>
  at ? new Date(at).toLocaleString('zh-CN', { hour12: false }) : '未检查'

export type CopyStatus = {
  key: string
  name: string
  tool: string
  toolIds: string[]
  location: string
  state: string
  reason?: string
  at?: number
  last?: { state: string; at: number }
  write?: { state: string; at: number }
  personal: boolean
}
