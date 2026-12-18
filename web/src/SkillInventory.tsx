import { useState } from 'react'
import type { Tool, Sources } from './SkillTools'
import type { Skill } from './SkillDiff'
import { Files } from './FileReview'

export type Scan = {
  items: Skill[]
  errors: { root: string; error: string }[]
  pending: { root: string; path: string }[]
  library: string[]
  scannedAt: number
}
const labels = { new: '有副本', same: '一致', changed: '有差异', blocked: '不可操作' }
export function SkillInventory({
  data,
  tools,
  from,
  sources,
  selected,
  toggle,
}: {
  data: Scan
  tools: Tool[]
  from: string[]
  sources: Sources
  selected: string[]
  toggle: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [tool, setTool] = useState('')
  const [active, setActive] = useState<Skill>()
  const names = [...new Set([...data.library, ...data.items.map((r) => r.name)])].sort()
  const columns = tools.filter((t) => !tool || t.id === tool)
  const groups = new Map<string, Skill[]>()
  for (const item of data.items) {
    if (!groups.has(item.name)) groups.set(item.name, [])
    groups.get(item.name)!.push(item)
  }
  function matches(name: string, id: string) {
    if (!from.includes(id)) return []
    return (
      groups
        .get(name)
        ?.filter(
          (r) =>
            r.root === id ||
            r.aliases?.includes(id) ||
            (['cursor', 'dsh'].includes(id) &&
              from.includes('agents') &&
              (r.root === 'agents' || r.aliases?.includes('agents'))),
        ) ?? []
    )
  }
  function cell(name: string, t: Tool) {
    const error = data.errors.find((e) => e.root === t.id)?.error
    const rows = matches(name, t.id)
    const state = !from.includes(t.id)
      ? '未扫描'
      : error
        ? error === '目录不存在'
          ? error
          : '检查失败'
        : !rows.length
          ? '未找到'
          : ''
    return (
      <td key={t.id} data-label={t.label}>
        {state && <small>{state}</small>}
        {rows.map((r) => (
          <button
            key={r.id}
            data-tone={r.status}
            aria-pressed={active === r}
            onClick={() => setActive(r)}
          >
            {r.root !== t.id || !!r.aliases?.length ? '共享 · ' : ''}
            {labels[r.status]}
            {r.root !== t.id && <small>{sources[r.root].label}</small>}
          </button>
        ))}
      </td>
    )
  }
  const filtered = names.filter(
    (n) =>
      n.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!filter || columns.some((t) => matches(n, t.id).some((r) => r.status === filter))),
  )
  return (
    <>
      <div className="matrix-controls">
        <input
          aria-label="按名称查找"
          placeholder="按名称查找"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="筛选工具" value={tool} onChange={(e) => setTool(e.target.value)}>
          <option value="">全部工具</option>
          {tools.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          aria-label="筛选副本状态"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">全部状态</option>
          {Object.entries(labels).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {active && (
        <article className="inventory-detail">
          <button className="link" onClick={() => setActive(undefined)}>
            收起详情
          </button>
          <strong>{active.name}</strong>
          <p>
            {sources[active.root].path}
            {active.name}/
          </p>
          {active.aliases?.length ? (
            <p>共享给 {active.aliases.map((id) => sources[id].label).join('、')}</p>
          ) : null}
          {active.error ? (
            <p>{active.error}</p>
          ) : (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(active.id)}
                  onChange={() => toggle(active.id)}
                />{' '}
                选择此来源收录
              </label>
              <Files data={active} />
              {active.changes.map((c) => (
                <p key={c.path}>
                  {
                    { add: '新增', change: '修改', mode: '权限变化', remove: '覆盖后移除' }[
                      c.action
                    ]
                  }{' '}
                  · {c.path}
                </p>
              ))}
              {!!active.changes.length && <small>选中后点「预览收录」可逐行核对差异。</small>}
            </>
          )}
        </article>
      )}
      <div className="skill-matrix">
        <table>
          <thead>
            <tr>
              <th>Skill</th>
              <th>资产库</th>
              {columns.map((t) => (
                <th key={t.id}>{t.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((n) => (
              <tr key={n}>
                <th>{n}</th>
                <td data-label="资产库">{data.library.includes(n) ? '已收录' : '未收录'}</td>
                {columns.map((t) => cell(n, t))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && <p className="scan-loading">没有匹配的 Skill</p>}
    </>
  )
}
