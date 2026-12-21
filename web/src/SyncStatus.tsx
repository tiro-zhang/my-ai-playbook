import { useEffect, useState, useRef } from 'react'
import { ArrowLeftRight, RefreshCw } from 'lucide-react'
import { api } from './model'
import { CareDialog } from './CareDialog'
import { checkedTime, useCare, type CopyStatus, type Layer } from './Care'
import { useTasks } from './TaskLibrary'
import { readTools, type Settings, type Tool } from './SkillTools'
import { FileChange, SkillReview, type Skill } from './SkillDiff'
import { Results, usePlan } from './FileReview'
import { useMaterialTask } from './useMaterialTask'
import { syncLabels, writeLabels } from '../shared/sync-state.mjs'

type Scope = { tool: string; state: string; at: number; reason?: string }
type Snapshot = { items: CopyStatus[]; scopes: Scope[] }
type Props = Layer & { path?: string; name?: string; tool?: string }
type Direction = 'import' | 'export'
const canRead = (t: Tool) => t.enabled && t.active
const actionable = ['conflict', 'unknown', 'local', 'remote', 'missing', 'uncollected']
const priority = [
  'pending',
  'conflict',
  'blocked',
  'error',
  'stale',
  'unknown',
  'remote',
  'local',
  'uncollected',
  'missing',
  'offline',
  'same',
  'unchecked',
]
const skillPath = (name: string) => 'skills/' + name + '/SKILL.md'
const labels = (ids: string[], tools: Tool[]) =>
  ids.map((id) => tools.find((t) => t.id === id)?.label ?? id).join('、')

function CopyReview({
  copy,
  config,
  tool,
  close,
}: {
  copy: CopyStatus
  config: Settings
  tool: Tool
  close: () => void
}) {
  const { refresh } = useTasks()
  const { plan, results, busy, error, preview, commit, reset } = usePlan<Skill>(
    'skill-sync',
    refresh,
  )
  const [direction, choose] = useState<Direction>()
  const row = plan?.items[0]
  const sources = { library: { label: '个人库', path: 'skills/' }, [tool.id]: tool }
  const affected = labels(copy.toolIds, config.tools)
  const missing = copy.state === 'missing'
  const inspectAs = missing ? 'export' : 'import'
  function compare(next?: Direction, overwrite = false, ack = false) {
    if (busy) return
    if (!next || direction !== next) reset()
    choose(next)
    const route = next ?? inspectAs
    void preview({
      direction: route,
      revision: config.revision,
      ...(route === 'export' ? { targets: [tool.id] } : {}),
      items: [{ root: route === 'import' ? tool.id : 'library', name: copy.name, overwrite, ack }],
    })
  }
  useEffect(() => {
    compare()
  }, [])
  const inspecting = !direction
  const incoming = direction === 'import'
  return (
    <CareDialog
      title={results ? '处理结果' : '核对副本差异'}
      subtitle={copy.name + ' · ' + affected}
      icon={ArrowLeftRight}
      close={close}
      busy={busy}
      footer={
        !results &&
        direction && (
          <button
            className="primary"
            disabled={busy || !row || !!row.error || row.action === 'skip'}
            onClick={() => void commit()}
          >
            {incoming ? '确认收录' : '确认分发'}
          </button>
        )
      }
    >
      {error && <p role="alert">{error}</p>}
      {results ? (
        <Results items={results} busy={busy} retry={() => compare()} />
      ) : (
        <>
          <div className="care-feature">
            <div>
              <h3>
                {inspecting
                  ? '先核对差异，再选择方向'
                  : incoming
                    ? '工具 → 个人库'
                    : '个人库 → 工具'}
              </h3>
              <p>
                {tool.label} · {tool.path}
                {!tool.write && ' · 仅可读取'}
                {copy.toolIds.length > 1 && ' · 共享位置'}
              </p>
            </div>
            <div className="care-links">
              <button
                className="secondary"
                aria-pressed={incoming}
                disabled={busy || missing || incoming}
                onClick={() => compare('import')}
              >
                收录到个人库
              </button>
              <button
                className="secondary"
                aria-pressed={direction === 'export'}
                disabled={busy || !tool.write || !copy.personal || direction === 'export'}
                onClick={() => compare('export')}
              >
                分发到工具
              </button>
            </div>
          </div>
          {busy && <p role="status">正在核对…</p>}
          {plan &&
            row &&
            (inspecting ? (
              <div className="care-comparison">
                {row.error ? (
                  <p role="alert">{row.error}</p>
                ) : !row.changes.length ? (
                  <p className="care-empty">当前两端内容相同，返回后请重新检查。</p>
                ) : (
                  <>
                    <div className="care-bar">
                      <h3>{row.changes.length} 项差异</h3>
                      <span>
                        {sources[row.to].label} → {sources[row.root].label} · 仅比较
                      </span>
                    </div>
                    <div className="file-changes">
                      {row.changes.map((change) => (
                        <FileChange
                          key={change.path}
                          item={change}
                          channel="skill-sync"
                          id={row.id}
                          token={plan.token}
                          comparison={[sources[row.to].label, sources[row.root].label]}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <>
                {row.shared && (
                  <div className="care-risk">
                    <p>共享位置 · {row.related?.join('、')}。其他读取方也可能受影响。</p>
                    {row.common && <p>通用目录可被 DSH、Cursor 等工具读取，请核对兼容性。</p>}
                    {row.status !== 'same' && (
                      <label className="overwrite">
                        <input
                          type="checkbox"
                          checked={!!row.ack}
                          disabled={busy}
                          onChange={(e) => compare(direction, !!row.overwrite, e.target.checked)}
                        />
                        确认共享影响 · {copy.name}
                      </label>
                    )}
                  </div>
                )}
                <SkillReview
                  key={direction}
                  row={row}
                  sources={sources}
                  token={plan.token}
                  busy={busy}
                  update={(yes) => compare(direction, yes, !!row.ack)}
                />
              </>
            ))}
        </>
      )}
    </CareDialog>
  )
}

function StatusLine({ row, tools }: { row: CopyStatus; tools: Tool[] }) {
  const prior = row.last
  return (
    <div>
      <strong>{row.name}</strong>
      <span
        className={
          'care-tag ' +
          (row.state === 'same'
            ? 'positive'
            : ['blocked', 'pending', 'error', 'conflict'].includes(row.state)
              ? 'danger'
              : '')
        }
      >
        {syncLabels[row.state]}
      </span>
      <p>
        {labels(row.toolIds, tools)}
        {row.toolIds.length > 1 ? ' · 共享位置' : ''} · {row.location}
      </p>
      <p>
        {checkedTime(row.at)}
        {row.reason ? ' · ' + row.reason : ''}
      </p>
      {prior && (row.state !== prior.state || prior.at !== row.at) && (
        <p>
          上次有效结果 · {syncLabels[prior.state]} · {checkedTime(prior.at)}
        </p>
      )}
      {row.write && (
        <p>
          最近操作 · {writeLabels[row.write.state]} · {checkedTime(row.write.at)}
        </p>
      )}
    </div>
  )
}

function useCopies(libraryId: string, active: boolean, path?: string) {
  const [config, setConfig] = useState<Settings>()
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [fault, setFault] = useState('')
  const seq = useRef(0)
  async function read() {
    const current = ++seq.current
    try {
      const [settings, data] = await Promise.all([
        readTools(),
        api<Snapshot>('skill-sync/status', { libraryId, path }),
      ])
      if (current !== seq.current) return
      setConfig(settings)
      setSnapshot(data)
      setFault('')
    } catch (e) {
      if (current !== seq.current) return
      setSnapshot(undefined)
      setFault((e as Error).message)
    }
  }
  useEffect(() => {
    if (active) void read()
    return () => {
      seq.current++
    }
  }, [libraryId, path, active])
  return { snapshot, config, read, fault }
}

export function CopySummary({
  libraryId,
  path,
  active,
}: Pick<Props, 'libraryId' | 'path' | 'active'>) {
  const { snapshot, config, fault } = useCopies(libraryId, active, path)
  return (
    <section className="copy-summary">
      <h3>工具副本</h3>
      {fault && <p role="alert">{fault}</p>}
      {snapshot && config && (
        <ul className="care-list">
          {snapshot.items.map((row) => (
            <li className="care-row" key={row.key}>
              <StatusLine row={row} tools={config.tools} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function SyncStatus({ path, name, tool, close, active, libraryId }: Props) {
  const open = useCare()
  const [selected, select] = useState<string[]>(tool ? [tool] : [])
  const [query, setQuery] = useState(name ?? '')
  const [filter, setFilter] = useState(tool ?? '')
  const [state, setState] = useState('')
  const [review, setReview] = useState<{ copy: CopyStatus; tool: Tool }>()
  const { snapshot, config, read, fault } = useCopies(libraryId, active && !review, path)
  const { run, busy, error } = useMaterialTask('status')
  const tools = config?.tools ?? []
  const allowed = tools.filter(canRead)
  const sources = selected.filter((id) => allowed.some((t) => t.id === id))
  const results = snapshot?.items
    .filter(
      (row) =>
        row.name.toLowerCase().includes(query.trim().toLowerCase()) &&
        (!filter || row.toolIds.includes(filter)) &&
        (!state || row.state === state),
    )
    .sort(
      (a, b) =>
        priority.indexOf(a.state) - priority.indexOf(b.state) || a.name.localeCompare(b.name),
    )
  const checked = snapshot?.items.some((r) => r.at) || snapshot?.scopes.length
  function check() {
    if (!config || !sources.length) return
    void run(async () => {
      try {
        await api('skill-sync/refresh', { libraryId, path, sources, revision: config.revision })
      } finally {
        await read()
      }
    })
  }
  return (
    <>
      <CareDialog
        title="同步状态"
        subtitle={path ?? '个人 Skill 与本机工具副本'}
        icon={RefreshCw}
        close={close}
        busy={busy}
      >
        <p className="care-muted">
          只在主动检查时读取所选工具。内容一致仅表示检查时副本相同，工具是否加载仍需实际验证。
        </p>
        {fault && (
          <p role="alert">
            {fault} 请核对本机同步状态记录。
            <button className="link" onClick={() => void read()}>
              重试
            </button>
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {!snapshot && !fault && <p role="status">正在读取上次结果…</p>}
        {config && snapshot && (
          <>
            <div className="care-feature">
              <fieldset className="check-tools" disabled={busy}>
                <legend>检查范围 · {path ? '当前 Skill' : '全部 Skill'}</legend>
                {allowed.map((t) => (
                  <label key={t.id} title={t.path}>
                    <input
                      type="checkbox"
                      checked={sources.includes(t.id)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...sources, t.id]
                            : sources.filter((id) => id !== t.id),
                        )
                      }
                    />
                    {t.label}
                  </label>
                ))}
                {!allowed.length && <p>请先在「管理工具」中启用工具。</p>}
              </fieldset>
              <button className="primary" onClick={check} disabled={!sources.length || busy}>
                <RefreshCw />
                {busy ? '检查中…' : checked ? '重新检查' : '开始检查'}
              </button>
            </div>
            {!path && !!snapshot.scopes.length && (
              <div className="care-scopes">
                {snapshot.scopes
                  .filter((s) => !filter || filter === s.tool)
                  .map((s) => (
                    <span key={s.tool}>
                      {labels([s.tool], tools)} ·{' '}
                      {s.state === 'empty' ? '全量检查' : s.reason || syncLabels[s.state]} ·{' '}
                      {checkedTime(s.at)}
                    </span>
                  ))}
              </div>
            )}
            <div className="care-filters">
              {!path && (
                <input
                  type="search"
                  aria-label="搜索 Skill"
                  placeholder="搜索 Skill"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              <select
                aria-label="筛选工具"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">全部工具</option>
                {tools.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="筛选状态"
                value={state}
                onChange={(e) => setState(e.target.value)}
              >
                <option value="">全部状态</option>
                {priority.map((key) => (
                  <option key={key} value={key}>
                    {syncLabels[key]}
                  </option>
                ))}
              </select>
            </div>
            <div className="care-bar" role="status">
              <h3>副本结果 · {results?.length}</h3>
              <span>按实际位置合并共享副本</span>
            </div>
            {!results?.length ? (
              <p className="care-empty">
                {query || filter || state
                  ? '当前筛选下没有副本。'
                  : '暂无个人 Skill，检查工具可发现尚未收录的副本。'}
              </p>
            ) : (
              <ul className="care-list">
                {results.map((row) => {
                  const source = allowed.find(
                    (t) => t.id === (filter || row.tool) && t.path === row.location,
                  )
                  const available = source && actionable.includes(row.state)
                  return (
                    <li key={row.key} className="care-row">
                      <StatusLine row={row} tools={tools} />
                      <div className="care-links">
                        {!path && row.personal && (
                          <button
                            className="link"
                            disabled={busy}
                            onClick={() => open({ type: 'details', path: skillPath(row.name) })}
                          >
                            个人详情
                          </button>
                        )}
                        {filter && !source && actionable.includes(row.state) && (
                          <small>请切换到已核对的原件位置</small>
                        )}
                        {available &&
                          (row.state === 'missing' && !source.write ? (
                            <small>只读目标，无法分发</small>
                          ) : (
                            <button
                              className="link"
                              disabled={busy}
                              onClick={() => setReview({ copy: row, tool: source })}
                            >
                              查看差异
                            </button>
                          ))}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </CareDialog>
      {review && config && (
        <CopyReview {...review} config={config} close={() => setReview(undefined)} />
      )}
    </>
  )
}
