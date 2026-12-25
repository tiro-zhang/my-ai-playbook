import {
  MessagesSquare,
  Blocks,
  ListChecks,
  Wrench,
  BookOpenText,
  Lightbulb,
  Inbox,
  NotebookText,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'

import { kinds } from '../shared/materials.mjs'
export { kinds }
export type Kind = (typeof kinds)[number] | 'inbox'
export const types: Record<Kind, { name: string; Icon: LucideIcon; color: string; desc: string }> =
  {
    prompts: {
      name: '提示词',
      Icon: MessagesSquare,
      color: '#2b59d7',
      desc: '保存常用提示词',
    },
    skills: {
      name: 'Skills',
      Icon: Blocks,
      color: '#794acb',
      desc: '定义 Agent 可调用的能力',
    },
    rules: {
      name: 'Agent 规则',
      Icon: ShieldCheck,
      color: '#216783',
      desc: '约定 Agent 的做法与边界',
    },
    contexts: {
      name: '上下文',
      Icon: NotebookText,
      color: '#a14573',
      desc: '整理项目背景与关键事实',
    },
    sop: {
      name: 'SOP',
      Icon: ListChecks,
      color: '#087765',
      desc: '梳理可重复的操作流程',
    },
    tools: {
      name: '工具经验',
      Icon: Wrench,
      color: '#a45320',
      desc: '记录工具配置与使用技巧',
    },
    cases: {
      name: '案例复盘',
      Icon: BookOpenText,
      color: '#b9445a',
      desc: '复盘尝试过程与结果',
    },
    principles: {
      name: '通用原则',
      Icon: Lightbulb,
      color: '#8c600a',
      desc: '提炼通用的判断方法',
    },
    inbox: {
      name: '收件箱',
      Icon: Inbox,
      color: '#526380',
      desc: '随手记录，稍后整理',
    },
  }
import type { Info } from '../shared/markdown.mjs'
export interface Note {
  info: Info
  reuse?: { steps: string[]; key: string; snippet?: string }
  path: string
  content: string
  revision: string
  copyRevision?: string
  generation?: number
  created: number
  updated: number
}
export type Data = {
  libraryId: string
  unavailable?: string[]
  notes: Note[]
  favorites: string[]
  folders: Record<Kind, string[]>
  templates: Record<string, string>
}
export const kind = (n: Note) => n.path.split('/')[0] as Kind
export const title = (n: Note) => n.info.title
export const statuses = ['待验证', '已验证', '需复查']
export const copyLabel = (n: Note) =>
  kind(n) === 'rules'
    ? '复制规则'
    : kind(n) === 'contexts'
      ? '复制上下文'
      : n.info.prompt !== undefined
        ? '复制提示词'
        : kind(n) === 'skills'
          ? '复制入口源码'
          : '复制全文'
export const promptText = (n: Note) => n.info.prompt ?? n.content
export const labels = { scenes: '场景', tools: '工具', tags: '标签' }
export type DraftRef = { id: string; revision: string }
export type EntryRef = Pick<Note, 'path' | 'revision'>
export type Personal = EntryRef & { packageVersion: string }
export const entryRef = ({ path, revision }: Note): EntryRef => ({ path, revision })
export type Management =
  | { mode: 'advanced' | 'scenes' }
  | { mode: 'classification'; items: EntryRef[]; hidden?: string[]; scene?: string }
  | { mode: 'personal'; personal: Personal; finished: () => void }
  | { mode: 'scanRules' | 'markdown' }
  | { mode: 'compose'; note?: Note; full?: boolean }
  | { mode: 'import' | 'export' | 'multi' | 'tools' | 'trash' | 'collection' }
  | { mode: 'scanPlugins' }
  | { mode: 'delete'; paths: string[] }
export type DraftSummary = DraftRef & { title: string; updated: number; category: Kind }
export function formatDay(ms: number) {
  const d = new Date(ms)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export async function api<T>(route: string, payload?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(
    '/api/' + route,
    payload
      ? {
          method: 'POST',
          signal,
          headers: { 'Content-Type': payload instanceof File ? payload.type : 'application/json' },
          body: payload instanceof File ? payload : JSON.stringify(payload),
        }
      : { signal },
  )
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status })
  return result
}
