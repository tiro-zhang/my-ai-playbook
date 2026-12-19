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
import { api, type Personal } from './model'
import { Classification } from './Classification'
import { usePlan, type PanelProps, FileTree, Results, Warning, bytes } from './FileReview'
import { SkillReview, type Skill, type Status, type Root } from './SkillDiff'

import { readTools, type Tool, type Sources } from './SkillTools'
import { SkillInventory, type Scan } from './SkillInventory'
const status = { new: '未收录', same: '已收录', changed: '存在差异', blocked: '不可操作' }
const outStatus = { ...status, new: '待新增', same: '已相同' }
type Filter = Status | 'all' | 'picked'

function SkillList({
  data,
  sources,
  catalog,
  selected,
  toggle,
  importing,
}: {
  data: Scan
  sources: Sources
  catalog: boolean
  selected: string[]
  toggle: (id: string) => void
  importing: boolean
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const title = importing ? status : catalog ? { ...outStatus, new: '库内包' } : outStatus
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
                        <small>
                          {sources[row.root].label}
                          {row.aliases?.length
                            ? ' · 共享给 ' + row.aliases.map((id) => sources[id].label).join('、')
                            : ''}
                        </small>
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

const flip = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
export type CollectionOrigin = {
  id: string
  version: string
  name: string
  label: string
  size: number
  notices: string[]
}
export function SkillSync({
  personal,
  collection,
  direction,
  close,
  refresh,
}: PanelProps & {
  personal?: Personal
  collection?: CollectionOrigin
  direction: 'import' | 'export' | 'multi'
}) {
  const importing = direction === 'import',
    multi = direction === 'multi'
  const [classify, setClassify] = useState(false)
  const [revision, setRevision] = useState('')
  const [tools, setTools] = useState<Tool[]>([])
  const [from, setFrom] = useState<string[]>([])
  const [targets, setTargets] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [data, setData] = useState<Scan>()
  const [matrix, setMatrix] = useState(false)
  const [batch, setBatch] = useState<Skill[]>([])
  const channel = collection ? 'skill-collection/use' : 'skill-sync'
  const { plan, results, busy, error, run, reset, preview, commit } = usePlan<Skill>(
    channel,
    refresh,
  )
  const step = results ? 3 : plan ? 2 : 1
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [step])
  const sources: Sources = { library: { label: '资产库', path: 'skills/' } }
  if (collection)
    sources.collection = {
      label: '开源收藏',
      path: 'open-source-skills/' + collection.id + '/package/',
    }
  for (const t of tools) sources[t.id] = t
  const allowed = tools.filter((t) => t.enabled && t.active)
  const writable = allowed.filter((t) => t.write)
  function scan(first = false, keep = false, next = targets) {
    reset()
    if (!keep) setSelected([])
    setData(undefined)
    return run(async () => {
      const { tools: catalog, revision: currentRevision } = await readTools()
      setRevision(currentRevision)
      setTools(catalog)
      const active = catalog.filter((t) => t.enabled && t.active)
      const origin = (first ? ['codex', 'agents'] : from).filter((id) =>
        active.some((t) => t.id === id),
      )
      const dest = (first && !multi ? ['codex'] : next).filter((id) =>
        active.some((t) => t.write && t.id === id),
      )
      setFrom(origin)
      setTargets(dest)
      if (collection || personal) {
        const root = personal ? 'library' : 'collection'
        const name = personal ? personal.path.split('/')[1] : collection!.name
        const row: Skill = {
          id: root + '/' + name,
          root,
          name,
          size: collection?.size ?? 0,
          count: 0,
          entries: [],
          action: 'skip',
          changes: [],
          status: 'new',
          to: '',
        }
        setData({ items: [row], scannedAt: Date.now(), errors: [], pending: [], library: [] })
        setSelected([row.id])
        return
      }
      if ((importing && !origin.length) || (direction === 'export' && !dest.length)) return
      const result = await api<Scan>(
        'skill-sync/scan',
        importing
          ? { direction, sources: origin, inventory: true, revision: currentRevision }
          : multi
            ? { direction: 'export', inventory: true, revision: currentRevision }
            : { direction, target: dest[0], revision: currentRevision },
      )
      setData(result)
      if (keep)
        setSelected((ids) => ids.filter((id) => result.items.some((i) => i.id === id && !i.error)))
    })
  }
  useEffect(() => {
    void scan(true)
  }, [])
  const chosen = data?.items.filter((item) => selected.includes(item.id)) ?? []
  const duplicate = chosen.find(
    (item, i) => chosen.findIndex((other) => other.name === item.name) !== i,
  )
  const changed = plan?.items.filter((r) => r.action === 'replace').length ?? 0
  const total = plan?.items.filter((r) => r.action !== 'skip').length ?? 0
  const toggle = (id: string) => setSelected((old) => flip(old, id))
  function review(rows: Skill[], patch?: { id: string; changes: Partial<Skill> }) {
    const current = rows.map((r) => (r.id === patch?.id ? { ...r, ...patch.changes } : r))
    return preview({
      personal,
      ...(collection ? { origin: { id: collection.id, version: collection.version } } : {}),
      revision,
      direction: importing ? 'import' : 'export',
      ...(multi
        ? { targets: [...new Set(current.flatMap((r) => r.targets ?? targets))] }
        : { target: importing ? 'library' : targets[0] }),
      items: current.map((r) => ({
        root: r.root,
        name: r.name,
        overwrite: !!r.overwrite,
        ack: !!r.ack,
        excluded: !!r.excluded,
        ...(multi ? { targets: r.targets ?? targets } : {}),
      })),
    })
  }
  const submit = importing ? '收录' : '同步'
  const Icon = step === 3 ? CircleCheck : importing ? ScanLine : Upload
  const labels = (ids?: string[]) => ids?.map((id) => sources[id].label).join('、')
  const imported =
    results?.flatMap((row) =>
      importing && row.path && row.revision && ['created', 'updated'].includes(row.status)
        ? [{ path: row.path, revision: row.revision }]
        : [],
    ) ?? []
  if (classify)
    return (
      <Classification
        imported
        items={imported}
        refresh={refresh}
        close={() => setClassify(false)}
      />
    )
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
                    ? collection
                      ? '收录到我的 Skills'
                      : '扫描本机 Skill'
                    : personal
                      ? '同步此 Skill'
                      : multi
                        ? '同步到工具'
                        : '同步到 Codex'}
            </h2>
            <p>
              {step === 3
                ? '仅表示本机文件处理结果，请在工具中核对加载情况。'
                : step === 2
                  ? '核对目标、脚本和隐藏文件，存在差异的目录默认跳过。'
                  : personal
                    ? '同步完整个人包，请选择写入目标。'
                    : collection
                      ? '仅复制已收藏的本地快照，请核对来源与许可。'
                      : importing
                        ? '按来源收录完整目录。共享关系仅显示已核对的位置。'
                        : '从资产库选择完整包，预览各个目标的差异。'}
            </p>
          </div>
        </header>
        <div className="manage-body" key={step}>
          {personal && (
            <p className="collection-info">个人资产库 · {personal.path.slice(0, -8)} · 完整目录</p>
          )}
          {collection && (
            <p className="collection-info">
              {collection.label} · {collection.notices.join('、') || '许可待核对'}
            </p>
          )}
          {error && <Warning>{error}</Warning>}
          {results ? (
            <Results
              items={results.map((r) =>
                r.targets ? { ...r, name: r.name + ' · ' + labels(r.targets) } : r,
              )}
              busy={busy}
              retry={(ids) => {
                const failed = batch
                  .filter((r) => ids.includes(r.id))
                  .map((r) => ({ ...r, ack: false, excluded: false, overwrite: false }))
                const packages = [...new Set(failed.map((r) => r.root + '/' + r.name))]
                setSelected(packages)
                if (multi) {
                  // Returning to the picker after a retry must not reselect successful
                  // destinations or invent a new cross-product of packages and tools.
                  setTargets(
                    packages.length === 1
                      ? [...new Set(failed.flatMap((r) => r.targets ?? []))]
                      : [],
                  )
                }
                void review(failed)
              }}
            />
          ) : plan ? (
            <div>
              {multi && (
                <p className="manage-sub">
                  已选 {new Set(plan.items.flatMap((r) => r.targets)).size} 款工具 · 写入 {total} 处
                  · 覆盖 {changed} 处 · 跳过或受阻 {plan.items.length - total} 处
                </p>
              )}
              {plan.items.map((row) => {
                const update = (changes: Partial<Skill>) =>
                  void review(plan.items, { id: row.id, changes })
                return (
                  <div key={row.id} className="skill-destination">
                    {multi && (
                      <div className="target-head">
                        <strong>{labels(row.targets)}</strong>
                        {!row.error && (
                          <label>
                            <input
                              type="checkbox"
                              checked={!!row.excluded}
                              disabled={busy}
                              onChange={() =>
                                update({ excluded: !row.excluded, ack: false, overwrite: false })
                              }
                            />{' '}
                            排除此项
                          </label>
                        )}
                      </div>
                    )}
                    {!importing && row.related && (
                      <div className="manage-sub">
                        {row.shared && (
                          <p>
                            共享位置 · {row.related.join('、')}。其他未扫描的读取方也可能受影响。
                          </p>
                        )}
                        {row.common && (
                          <p>通用目录可被 DSH、Cursor 等工具读取，请核对格式兼容性。</p>
                        )}
                        {['dsh', 'cursor'].includes(row.to) && row.status === 'new' && (
                          <p>将建立独立副本，可能与通用目录中的版本并存。</p>
                        )}
                        {row.shared && row.status !== 'same' && !row.excluded && (
                          <label className="overwrite">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={!!row.ack}
                              onChange={() => update({ ack: !row.ack })}
                            />
                            确认共享影响 · {row.name}
                          </label>
                        )}
                      </div>
                    )}
                    <SkillReview
                      channel={channel}
                      sources={sources}
                      row={row}
                      token={plan.token}
                      busy={busy}
                      update={(yes) => update({ overwrite: yes })}
                    />
                  </div>
                )
              })}
            </div>
          ) : (
            <>
              {!(collection && importing) && (
                <div className="sync-source">
                  {importing || multi ? (
                    <fieldset disabled={busy}>
                      <legend>{importing ? '扫描来源' : '写入目标'}</legend>
                      {(importing ? allowed : writable).map((t) => (
                        <label key={t.id}>
                          <input
                            type="checkbox"
                            checked={(importing ? from : targets).includes(t.id)}
                            onChange={() => {
                              reset()
                              if (importing) {
                                setFrom(flip(from, t.id))
                                setData(undefined)
                                setSelected([])
                              } else setTargets(flip(targets, t.id))
                            }}
                          />
                          <span>
                            {t.icon} {t.label}
                            <small>{t.path}</small>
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
                        value={targets[0] ?? ''}
                        onChange={(e) => void scan(false, true, [e.target.value])}
                      >
                        {!targets.length && (
                          <option value="" disabled>
                            请选择
                          </option>
                        )}
                        {writable.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label} · {t.path}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    className="secondary"
                    disabled={busy || (importing && !from.length)}
                    onClick={() => void scan()}
                  >
                    <RefreshCw />
                    {personal ? '刷新工具' : importing ? '重新扫描' : '重新比较'}
                  </button>
                </div>
              )}
              {!!tools.some((t) => t.enabled && !t.active) && (
                <p className="manage-sub">部分工具待激活，请在「管理工具」中核对。</p>
              )}
              {collection || personal ? null : data ? (
                <>
                  {importing && (
                    <div className="matrix-switch">
                      <div className="pack-tabs">
                        <button aria-pressed={!matrix} onClick={() => setMatrix(false)}>
                          按来源收录
                        </button>
                        <button aria-pressed={matrix} onClick={() => setMatrix(true)}>
                          按工具对照
                        </button>
                      </div>
                      <small>检查于 {new Date(data.scannedAt).toLocaleTimeString()}</small>
                    </div>
                  )}
                  {matrix ? (
                    <>
                      {data.errors.map((e) => (
                        <Warning key={e.root}>
                          {sources[e.root].label} · {e.error}
                        </Warning>
                      ))}
                      <SkillInventory
                        {...{ data, tools: allowed, from, sources, selected, toggle }}
                      />
                    </>
                  ) : (
                    <SkillList
                      {...{ data, selected, importing, sources, toggle }}
                      catalog={multi}
                    />
                  )}
                </>
              ) : (
                <p className="scan-loading" role="status">
                  {busy
                    ? '正在核对目录和文件…'
                    : importing
                      ? '选择来源后点重新扫描。'
                      : '请在管理工具中启用目标，或选择其他目录。'}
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
              {imported.length > 0 && (
                <button
                  data-first
                  className="secondary"
                  disabled={busy}
                  onClick={() => setClassify(true)}
                >
                  继续分类
                </button>
              )}
              {!collection && !personal && (
                <button className="link" disabled={busy} onClick={() => void scan()}>
                  <RefreshCw />
                  {importing ? '再次扫描' : '重新比较'}
                </button>
              )}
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
              <button
                className="primary"
                disabled={
                  busy ||
                  !!plan.items.find((r) => r.shared && !r.ack && !r.excluded && r.status === 'new')
                }
                onClick={() => {
                  setBatch(plan.items)
                  void commit()
                }}
              >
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
                {personal
                  ? '当前包 · ' + personal.path.split('/')[1]
                  : '已选 ' +
                    chosen.length +
                    ' 项 · ' +
                    bytes(chosen.reduce((sum, x) => sum + x.size, 0))}
              </small>
              <button className="secondary" disabled={busy} onClick={close}>
                取消
              </button>
              <button
                className="primary"
                disabled={!chosen.length || !!duplicate || busy || (!importing && !targets.length)}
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
