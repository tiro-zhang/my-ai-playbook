import { useLayoutEffect, useRef, useState } from 'react'
import { SquareCheckBig, Tags, Trash2, X } from 'lucide-react'
import { entryRef, kind, type EntryRef, type Note } from './model'
import type { Actions } from './Dashboard'
import { sceneLabel } from '../shared/scenes.mjs'

type Selection = {
  owner: string
  items: EntryRef[]
  scene?: string
  restore?: () => void
}

export function useSelection(library: string, page: string) {
  const owner = JSON.stringify([library, page])
  const [saved, set] = useState<Selection>()
  const state = saved?.owner === owner ? saved : undefined
  const items = state?.items || []
  useLayoutEffect(() => {
    if (saved && !state) set(undefined)
  }, [owner])
  const active = !!state
  // Restore on the commit that replaces the controls, never a frame after the next Tab.
  const intent = useRef<'begin' | 'leave' | 'continue' | undefined>(undefined)
  useLayoutEffect(() => {
    const action = intent.current
    if (!action) return
    intent.current = undefined
    if (document.querySelector('dialog[open],.paper')) return
    const target =
      action === 'begin'
        ? document.querySelector<HTMLElement>('.batch-strip')
        : action === 'leave'
          ? document.querySelector<HTMLElement>('.result-set .selection-entry:enabled')
          : null
    const fallback =
      document.querySelector<HTMLElement>('.result-set .results-head') ||
      document.getElementById('content')
    ;(target || fallback)?.focus({ preventScroll: true })
    if (action === 'begin') target?.scrollIntoView({ block: 'nearest' })
  }, [saved])
  function begin(scene?: string, restore?: () => void) {
    intent.current = 'begin'
    set({ owner, items: [], scene, restore })
  }
  function leave() {
    set(undefined)
    if (state?.restore) state.restore()
    else intent.current = 'leave'
  }
  function resume() {
    intent.current = 'continue'
    replace([])
  }
  function replace(next: EntryRef[]) {
    set((previous) => (previous?.owner === owner ? { ...previous, items: next } : previous))
  }
  function remove(path: string) {
    replace(items.filter((item) => item.path !== path))
  }
  function discard() {
    set(undefined)
  }
  return { active, items, scene: state?.scene, begin, leave, discard, replace, remove, resume }
}
export type SelectionState = ReturnType<typeof useSelection>

export function selectionFor(selection: SelectionState, results: Note[], notes: Note[]) {
  const current = results.filter((n) => kind(n) !== 'inbox')
  const visible = new Set(current.map((n) => n.path))
  const byPath = new Map(notes.map((note) => [note.path, note]))
  const { items, scene, replace, remove } = selection
  const changed = new Set(
    items
      .filter((item) => byPath.get(item.path)?.revision !== item.revision)
      .map((item) => item.path),
  )
  const selected = new Set(items.filter((item) => !changed.has(item.path)).map((item) => item.path))
  const hidden = items.filter((item) => !visible.has(item.path)).map((item) => item.path)
  const available = current.filter((n) => !changed.has(n.path))
  const count = available.filter((n) => selected.has(n.path)).length
  const checked = !!available.length && count === available.length
  function toggleCurrent() {
    if (checked) replace(items.filter((item) => !visible.has(item.path) || changed.has(item.path)))
    else replace([...items, ...available.filter((n) => !selected.has(n.path)).map(entryRef)])
  }
  function toggle(path: string) {
    const n = byPath.get(path)
    if (selected.has(path)) remove(path)
    else if (n && visible.has(path) && !changed.has(path)) replace([...items, entryRef(n)])
  }
  return {
    current,
    byPath,
    changed,
    hidden,
    available,
    count,
    checked,
    toggleCurrent,
    batch: { selected, toggle, changed, scene },
  }
}

export function OrganizeResults({
  selection,
  actions,
  scope,
  assets,
}: {
  selection: SelectionState
  actions: Actions
  scope: ReturnType<typeof selectionFor>
  assets: boolean
}) {
  const { checked, available, count, byPath, changed, hidden, toggleCurrent } = scope
  const { active, items, scene, leave } = selection
  const pending = actions.search?.pending
  const incomplete = !!actions.search?.issues.length
  const all = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (all.current) all.current.indeterminate = count > 0 && (!checked || !!pending)
  }, [count, checked, pending, active])
  if (!active)
    return (
      <div className="organize-results">
        <span>
          {scope.current.length
            ? scope.current.length + ' 项可整理'
            : pending
              ? '等待文档结果'
              : incomplete
                ? '查找尚不完整'
                : actions.search?.results.length
                  ? '收件箱记录仅可阅读'
                  : '没有可整理的资产'}
        </span>
        <button
          className="selection-entry"
          disabled={!scope.current.length}
          onClick={() => selection.begin()}
        >
          <SquareCheckBig />
          整理结果
        </button>
      </div>
    )
  const label = incomplete && !pending ? '选择已找到的 ' + available.length + ' 项' : '全选当前结果'
  return (
    <div className="batch-strip" tabIndex={-1} role="group" aria-label="整理所选资产">
      {scene && (
        <div className="association">
          <b>关联「{sceneLabel(scene)}」</b>
          <span>仅添加勾选项，保留已有归属</span>
        </div>
      )}
      <label className="pick-all">
        <input
          type="checkbox"
          aria-label={label}
          ref={all}
          checked={checked && !pending}
          onChange={toggleCurrent}
          disabled={!!pending || !available.length}
        />
        {label}
      </label>
      <span className="current-picked">
        当前已选 {count}/{available.length}
      </span>
      <details>
        <summary aria-description={'共选 ' + items.length + ' 项，隐藏 ' + hidden.length + ' 项'}>
          已选 {items.length} 项{hidden.length > 0 && ' · 隐藏 ' + hidden.length + ' 项'}
        </summary>
        <div>
          {items.length
            ? items.map(({ path }) => {
                const title = byPath.get(path)?.info.title || path
                return (
                  <button
                    key={path}
                    className="picked-path"
                    title={path}
                    onClick={() => selection.remove(path)}
                    aria-label={'取消选择「' + title + '」'}
                    aria-description={path}
                  >
                    <span>
                      <b>
                        {title}
                        {hidden.includes(path) && '（已隐藏）'}
                      </b>
                      <small>{path}</small>
                      {changed.has(path) && <em>已变化或移走，请移除后重新核对</em>}
                    </span>
                    <X />
                  </button>
                )
              })
            : '请勾选要整理的资产'}
          {!!items.length && <button onClick={() => selection.replace([])}>清空全部</button>}
        </div>
      </details>
      <button
        className="primary classify-selected"
        disabled={!items.length}
        onClick={() => actions.manage({ mode: 'classification', items, hidden, scene })}
      >
        <Tags />
        设置分类
      </button>
      {assets && !scene && (
        <button
          disabled={!items.length || !!changed.size}
          className="delete-selection"
          onClick={() => actions.manage({ mode: 'delete', paths: items.map((item) => item.path) })}
        >
          <Trash2 />
          移入回收站
        </button>
      )}
      {(!assets || scene) && <button onClick={leave}>{scene ? '取消关联' : '退出整理'}</button>}
      {!!changed.size && (
        <span className="selection-stale" role="status">
          {changed.size} 项已变化或移走。展开已选清单，移除后核对最新内容再选择。
        </span>
      )}
    </div>
  )
}
