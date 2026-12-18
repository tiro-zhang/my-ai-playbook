import { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  FolderTree,
  RefreshCw,
  ScanLine,
  Search,
  Upload,
} from 'lucide-react'
import { Dialog } from './Reader'
import { api } from './model'
import { usePlan, type PanelProps, FileTree, Results, Warning, bytes } from './FileReview'
import { sources, SkillReview, type Skill, type Status, type Root } from './SkillDiff'

const roots: Root[] = ['codex', 'agents', 'project']
type Scan = {
  items: Skill[]
  errors: { root: Root; error: string }[]
  pending: { root: Root; path: string }[]
}
const status = { new: '未收录', same: '已收录', changed: '存在差异', blocked: '不可操作' }
const outStatus = { ...status, new: '待新增', same: '已相同' }
type Filter = Status | 'all' | 'picked'

function SkillList({
  data,
  selected,
  toggle,
  importing,
}: {
  data: Scan
  selected: string[]
  toggle: (id: string) => void
  importing: boolean
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const title = importing ? status : outStatus
  const filtered = data.items.filter((item) =>
    filter === 'picked'
      ? selected.includes(item.id)
      : (filter === 'all' || item.status === filter) &&
        [item.name, item.description, sources[item.root].label]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
  )
  const active = filtered.find((x) => x.id === expanded) ?? filtered.find((x) => !x.error)
  const tabs = ['all', 'new', 'same', 'changed', 'blocked'] as const
  return (
    <>
      <div className="package-filters">
        <label className="skill-search">
          <Search />
          <input
            aria-label="搜索 Skill"
            placeholder="搜索名称或描述"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (filter === 'picked') setFilter('all')
            }}
          />
        </label>
        <div className="pack-tabs">
          {tabs.map((s) => {
            const num = data.items.filter((i) => s === 'all' || i.status === s).length
            return s === 'blocked' && !num ? null : (
              <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}>
                {s === 'all' ? '全部' : title[s]} <small>{num}</small>
              </button>
            )
          })}
          <button
            className="only-picked"
            aria-pressed={filter === 'picked'}
            onClick={() => setFilter(filter === 'picked' ? 'all' : 'picked')}
          >
            已选 {selected.length} 项
          </button>
        </div>
      </div>
      {data.errors.map((e) => (
        <Warning key={e.root}>
          {sources[e.root].path} · {e.error}
        </Warning>
      ))}
      {data.pending.map((p) => (
        <Warning key={p.root + p.path}>
          有未完成的同步，请先核对 {sources[p.root].path}
          {p.path}/ 中的 state.json、previous 和 new。系统不会自动清理。
        </Warning>
      ))}
      {filtered.length === 0 ? (
        <div className="no-files">
          <FolderTree />
          <h3>
            {filter === 'picked'
              ? '没有已选项'
              : data.items.length
                ? '没有匹配的 Skill'
                : data.errors.length
                  ? '当前没有可列出的 Skill'
                  : importing
                    ? '所选目录没有 Skill'
                    : '还没有入库的 Skill'}
          </h3>
          {filter !== 'all' || query ? (
            <button
              className="link"
              onClick={() => {
                setFilter('all')
                setQuery('')
              }}
            >
              查看全部
            </button>
          ) : (
            <p>
              {importing ? '请核对来源和一级目录中的 SKILL.md。' : '可以先扫描本机 Skill 并收录。'}
            </p>
          )}
        </div>
      ) : (
        <div className="pack-browser">
          <div className="package-rows">
            {filtered.map((row) => {
              const opened = row.id === expanded
              const checked = selected.includes(row.id)
              return (
                <article
                  className={
                    'package-row' +
                    (active === row ? ' inspected' : '') +
                    (checked ? ' picked' : '')
                  }
                  key={row.id}
                >
                  <div className="package-main">
                    <label className="pack-check">
                      <input
                        type="checkbox"
                        aria-label={'选择 ' + row.name + ' · ' + sources[row.root].label}
                        checked={checked}
                        disabled={!!row.error}
                        onChange={() => {
                          toggle(row.id)
                          setExpanded(row.id)
                        }}
                      />
                    </label>
                    <div>
                      <div className="package-title">
                        <strong>{row.name}</strong>
                        <span data-tone={row.status}>{title[row.status]}</span>
                      </div>
                      {row.error ? (
                        <p className="error-text">{row.error}</p>
                      ) : (
                        <p className="package-desc" title={row.description}>
                          {row.description}
                        </p>
                      )}
                      <div className="pack-meta">
                        <small>{sources[row.root].label}</small>
                        {!row.error && (
                          <button
                            aria-label={'查看 ' + row.name + ' 的文件树'}
                            aria-expanded={opened}
                            onClick={() => setExpanded(opened ? '' : row.id)}
                          >
                            <FolderTree />
                            {row.count} 个文件 · {bytes(row.size)}
                            <ChevronRight />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {opened && !row.error && (
                    <div className="inline-tree">
                      <p>
                        {sources[row.root].path}
                        {row.name}/
                      </p>
                      <FileTree entries={row.entries} />
                    </div>
                  )}
                </article>
              )
            })}
          </div>
          <aside className="tree-aside">
            {active ? (
              <>
                <h3>
                  <FolderTree />
                  目录预览
                </h3>
                <p>
                  {sources[active.root].path}
                  {active.name}/
                </p>
                <FileTree entries={active.entries} />
              </>
            ) : (
              <p>修正目录问题后重新扫描。</p>
            )}
          </aside>
        </div>
      )}
    </>
  )
}

export function SkillSync({
  direction,
  close,
  refresh,
}: PanelProps & { direction: 'import' | 'export' }) {
  const importing = direction === 'import'
  const [from, setFrom] = useState<Root[]>(['codex', 'agents'])
  const [target, setTarget] = useState<Root>('codex')
  const [selected, setSelected] = useState<string[]>([])
  const [data, setData] = useState<Scan>()
  const [scanId, setScanId] = useState(0)
  const { plan, results, busy, error, run, reset, preview, commit } = usePlan<Skill>(
    'skill-sync',
    refresh,
  )
  const title = useRef<HTMLHeadingElement>(null)
  const step = results ? 3 : plan ? 2 : 1
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [step])
  function scan(to = target, keep = false) {
    reset()
    if (!keep) setSelected([])
    setData(undefined)
    return run(async () => {
      const result = await api<Scan>(
        'skill-sync/scan',
        importing ? { direction, sources: from } : { direction, target: to },
      )
      setData(result)
      setScanId((n) => n + 1)
      if (keep)
        setSelected((items) =>
          items.filter((id) => result.items.some((i) => i.id === id && !i.error)),
        )
    })
  }
  // Mounting this dialog is the user's explicit scan action. Focus refreshes never call scan.
  useEffect(() => {
    void scan()
  }, [])
  const chosen = data?.items.filter((item) => selected.includes(item.id)) ?? []
  const duplicate = chosen.find(
    (item, i) => chosen.findIndex((other) => other.name === item.name) !== i,
  )
  const changed = plan?.items.filter((r) => r.action === 'replace').length ?? 0
  const total = plan?.items.filter((r) => r.action !== 'skip').length ?? 0
  function review(rows: Skill[], changedId?: string, yes?: boolean) {
    return preview({
      direction,
      target: importing ? 'library' : target,
      items: rows.map((r) => ({
        root: r.root,
        name: r.name,
        overwrite: r.id === changedId ? !!yes : r.action === 'replace',
      })),
    })
  }
  const submit = importing ? '收录' : '同步'
  const Icon = step === 3 ? CircleCheck : importing ? ScanLine : Upload
  return (
    <Dialog close={close} wide busy={busy}>
      <div className="manage-panel">
        <header className="manage-header">
          <div className="manage-icon">
            <Icon />
          </div>
          <div>
            <h2 ref={title} tabIndex={-1}>
              {step === 3
                ? submit + '结果'
                : step === 2
                  ? '核对' + submit + '内容'
                  : importing
                    ? '扫描本机 Skill'
                    : '同步到 Codex'}
            </h2>
            <p>
              {step === 3
                ? '结果仅表示本机文件的处理状态。'
                : step === 2
                  ? '请核对目标、脚本和隐藏文件，存在差异的目录默认跳过。'
                  : importing
                    ? '整包收录到 skills/，含脚本、配置和资源。'
                    : '选择库内 Skill，确认后写入所选用户目录。'}
            </p>
          </div>
        </header>
        <div className="manage-body" key={step}>
          {error && <Warning>{error}</Warning>}
          {results ? (
            <Results
              items={results}
              busy={busy}
              retry={(ids) => {
                setSelected(ids)
                void review(chosen.filter((x) => ids.includes(x.id)))
              }}
            />
          ) : plan ? (
            <div>
              {plan.items.map((row) => (
                <SkillReview
                  key={row.id}
                  row={row}
                  token={plan.token}
                  busy={busy}
                  update={(yes) => void review(plan.items, row.id, yes)}
                />
              ))}
            </div>
          ) : (
            <>
              <div className="sync-source">
                {importing ? (
                  <fieldset disabled={busy}>
                    <legend>扫描来源</legend>
                    {roots.map((r) => (
                      <label key={r}>
                        <input
                          type="checkbox"
                          checked={from.includes(r)}
                          onChange={(e) => {
                            setFrom(e.target.checked ? [...from, r] : from.filter((x) => x !== r))
                            setData(undefined)
                            setSelected([])
                            reset()
                          }}
                        />
                        <span>
                          {sources[r].label}
                          <small>{sources[r].path}</small>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <label className="target-choice">
                    写入目标
                    <select
                      aria-label="写入目标"
                      disabled={busy}
                      value={target}
                      onChange={(e) => {
                        const next = e.target.value as Root
                        setTarget(next)
                        void scan(next, true)
                      }}
                    >
                      {roots.slice(0, 2).map((r) => (
                        <option key={r} value={r}>
                          {sources[r].label} · {sources[r].path}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  className="secondary"
                  disabled={busy || !from.length}
                  onClick={() => void scan()}
                >
                  <RefreshCw />
                  {importing ? '重新扫描' : '重新比较'}
                </button>
              </div>
              {data ? (
                <SkillList
                  key={scanId}
                  {...{ data, selected, importing }}
                  toggle={(id) =>
                    setSelected((old) =>
                      old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
                    )
                  }
                />
              ) : (
                <p className="scan-loading" role="status">
                  {busy
                    ? '正在核对目录和文件…'
                    : from.length
                      ? '点击重新扫描或比较以更新结果。'
                      : '请至少选择一个来源。'}
                </p>
              )}
            </>
          )}
        </div>
        {duplicate && !plan && !results && (
          <Warning>「{duplicate.name}」有多个来源，请在已选清单中只保留一个。</Warning>
        )}
        <footer className="manage-footer">
          {results ? (
            <>
              <button className="link" disabled={busy} onClick={() => void scan()}>
                <RefreshCw />
                {importing ? '再次扫描' : '重新比较'}
              </button>
              <button className="primary" onClick={close} disabled={busy}>
                <Check />
                完成
              </button>
            </>
          ) : plan ? (
            <>
              <button className="secondary" onClick={reset} disabled={busy}>
                <ArrowLeft />
                返回选择
              </button>
              <button className="primary" disabled={busy} onClick={() => void commit()}>
                {busy
                  ? '处理中…'
                  : total
                    ? '确认' +
                      submit +
                      ' ' +
                      total +
                      ' 项' +
                      (changed ? '（覆盖 ' + changed + ' 项）' : '')
                    : '确认跳过'}
              </button>
            </>
          ) : (
            <>
              <small>
                已选 {chosen.length} 项 · {bytes(chosen.reduce((sum, x) => sum + x.size, 0))}
              </small>
              <button className="secondary" disabled={busy} onClick={close}>
                取消
              </button>
              <button
                className="primary"
                disabled={!chosen.length || !!duplicate || busy}
                onClick={() => void review(chosen)}
              >
                预览{submit}
                <ArrowRight />
              </button>
            </>
          )}
        </footer>
      </div>
    </Dialog>
  )
}
