import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  History,
  Files,
  RefreshCw,
  RotateCcw,
  BookmarkPlus,
  Pencil,
} from 'lucide-react'
import { api } from './model'
import { CareDialog } from './CareDialog'
import { checkedTime, type CopyStatus, type Layer } from './Care'
import { FileChange, type Change } from './SkillDiff'
import { useMaterialTask } from './useMaterialTask'
import { useTasks } from './TaskLibrary'
import { readTools, type Tool } from './SkillTools'
import { syncLabels } from '../shared/sync-state.mjs'

type Version = {
  id: string
  time: number
  name?: string
  source: string
  digest: string
  from?: string
}
type HistoryList = {
  stamp: string
  versions: Version[]
  current?: string
  unpublished?: boolean
  changed: boolean
  replaced: boolean
  previousAt?: number
  observedAt: number
  proofs: { id?: string; time: number }[]
  recovery?: string
}
type Insight = {
  relationships: string[]
  combinations: { id: string; scene: string; name: string }[]
  tools: CopyStatus[]
  unchecked: string[]
  gaps: string[]
}
type Comparison = { changes: Change[]; impact?: Insight; token?: string }
type Selection = { from: string; to: string; restore?: boolean }

function Impact({ impact }: { impact: Insight }) {
  const [tools, setTools] = useState<Tool[]>([])
  useEffect(() => {
    void readTools()
      .then((res) => setTools(res.tools))
      .catch(() => {})
  }, [])
  return (
    <section className="care-impact">
      <h3>恢复后需要核对</h3>
      <p>仅替换这份个人资产。恢复前会保留当前版本，原有引用和工具副本保持不变。</p>
      <ul>
        {impact.relationships.map((path) => (
          <li key={path}>手动关联 · {path}</li>
        ))}
        {impact.combinations.map((c) => (
          <li key={c.id}>
            任务组合 · {c.scene} / {c.name}
          </li>
        ))}
        {impact.tools.map((row) => (
          <li key={row.key}>
            工具副本 ·{' '}
            {row.toolIds.map((id) => tools.find((t) => t.id === id)?.label ?? id).join('、')} ·{' '}
            上次记录 · {syncLabels[row.state]} · {checkedTime(row.at)}
          </li>
        ))}
        {!!impact.unchecked.length && (
          <li>
            尚未检查 ·{' '}
            {impact.unchecked.map((id) => tools.find((t) => t.id === id)?.label ?? id).join('、')}
          </li>
        )}
        {!impact.relationships.length && !impact.combinations.length && !impact.gaps.length && (
          <li>未发现直接关联或任务组合。</li>
        )}
        {impact.gaps.map((gap) => (
          <li key={gap}>{gap}</li>
        ))}
      </ul>
    </section>
  )
}

function ComparisonView({
  path,
  libraryId,
  data,
  selection,
  label,
  close,
  done,
}: {
  path: string
  libraryId: string
  data: HistoryList
  selection: Selection
  label: (id: string) => string
  close: () => void
  done: (notice: string) => void
}) {
  const { busy, run, error } = useMaterialTask('compare')
  const [pair, setPair] = useState(selection)
  const [result, setResult] = useState<Comparison>()
  const token = useRef('')
  const mounted = useRef(true)
  const { from, to, restore } = pair
  const base = { libraryId, path, stamp: data.stamp, to }
  const cancel = (value: string) => {
    if (value) void api('history/cancel', { libraryId, token: value }).catch(() => {})
  }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      cancel(token.current)
    }
  }, [])
  useEffect(() => {
    setResult(undefined)
    void run(async () => {
      const next = await api<Comparison>(
        restore ? 'history/preview' : 'history/compare',
        restore ? base : { ...base, from },
      )
      if (!mounted.current) return cancel(next.token || '')
      token.current = next.token || ''
      setResult(next)
    })
  }, [from, to])
  function submit() {
    if (!token.current || busy) return
    void run(async () => {
      const current = token.current
      token.current = ''
      try {
        const reply = await api<{ warning?: string }>('history/commit', {
          libraryId,
          token: current,
        })
        done(reply.warning || '已恢复，恢复前的版本仍可查看。')
      } catch (e) {
        if (e instanceof Error && 'status' in e) throw e
        throw Error('无法确认恢复结果，请返回刷新并核对原件，勿重复提交。')
      }
    })
  }
  const left = label(from),
    right = label(to)
  return (
    <CareDialog
      title={restore ? '预览恢复' : '比较版本'}
      subtitle={path}
      icon={restore ? RotateCcw : Files}
      busy={busy}
      close={close}
      footer={
        restore ? (
          <button className="primary" onClick={submit} disabled={busy || !!error || !result?.token}>
            确认恢复
          </button>
        ) : (
          <button
            className="secondary"
            onClick={() => setPair({ from: to, to: from })}
            disabled={busy}
          >
            <ArrowLeftRight />
            交换方向
          </button>
        )
      }
    >
      <div className="version-direction">
        <strong>{left}</strong>
        <span>→</span>
        <strong>{right}</strong>
      </div>
      {busy && <p role="status">正在核对…</p>}
      {error && <p role="alert">{error}</p>}
      {result?.impact && <Impact impact={result.impact} />}
      {result && !result.changes.length && (
        <p className="care-empty">{restore ? '内容相同，无需恢复。' : '两版内容相同。'}</p>
      )}
      {!!result?.changes.length && (
        <>
          <div className="care-bar">
            <h3>{result.changes.length} 项差异</h3>
            {path.startsWith('skills/') ? (
              <span>完整目录及可执行位</span>
            ) : (
              <span>仅此 Markdown 文件，不含引用的图片和其他资产</span>
            )}
          </div>
          <div className="file-changes">
            {result.changes.map((item, i) => (
              <FileChange
                key={from + to + item.path}
                item={item}
                versions={{
                  query: { ...base, from },
                  left,
                  right,
                  expand: i === 0 && result.changes.length === 1,
                }}
              />
            ))}
          </div>
        </>
      )}
    </CareDialog>
  )
}

export function VersionHistory({
  path,
  basis,
  close,
  libraryId,
}: Layer & { path: string; basis?: string }) {
  const { refresh } = useTasks()
  const { run, busy, error, setError } = useMaterialTask('history')
  const [data, setData] = useState<HistoryList>()
  const [left, setLeft] = useState('')
  const [right, setRight] = useState('current')
  const [selection, select] = useState<Selection>()
  const [editing, edit] = useState<{ version: string; name: string }>()
  const [notice, setNotice] = useState('')
  const [nameError, setNameError] = useState('')
  const skill = path.startsWith('skills/')
  const scope = { libraryId, path }
  const stamp = data?.stamp
  const versions = data?.versions || []
  function label(id: string) {
    if (id === 'current') return '当前磁盘版'
    if (id === 'previous') return '替换前最后留版（只读）'
    const index = versions.findIndex((v) => v.id === id)
    const v = versions[index]
    return v ? 'V' + (index + 1) + ' · ' + (v.name || v.source) : '未找到该版本'
  }
  function receive(h: HistoryList) {
    setData(h)
    const last = h.versions.at(-1)
    const candidate = h.changed ? last : (h.versions.at(-2) ?? last)
    setLeft(h.versions.find((v) => v.id === basis)?.id ?? candidate?.id ?? '')
    setRight('current')
  }
  async function read() {
    receive(await api<HistoryList>('history/list', scope))
  }
  useEffect(() => {
    void run(read)
  }, [])
  function begin(version: string, name = '') {
    setNameError('')
    edit({ version, name })
  }
  function save() {
    if (!editing?.name.trim()) return
    void run(async () => {
      try {
        const h = await api<HistoryList>('history/name', { ...scope, stamp, ...editing })
        receive(h)
        edit(undefined)
        setNotice('已保存版本名称。')
      } catch (e) {
        setNameError((e as Error).message)
      }
    })
  }
  function done(info: string) {
    select(undefined)
    setNotice(info)
    void run(async () => {
      await refresh()
      await read()
    })
  }
  const choices = ['current', ...versions.map((v) => v.id).reverse()].map((id) => (
    <option key={id} value={id}>
      {label(id)}
    </option>
  ))
  const recovery = data?.recovery
  return (
    <>
      <CareDialog
        title="版本历史"
        subtitle={path}
        icon={History}
        close={close}
        busy={busy}
        footer={
          <button
            className="secondary"
            disabled={busy}
            onClick={() => {
              setNotice('')
              void run(read)
            }}
          >
            <RefreshCw />
            刷新
          </button>
        }
      >
        {error && <p role="alert">{error}</p>}
        {busy && !data && <p role="status">正在读取版本…</p>}
        {notice && (
          <p className="care-success" role="status">
            {notice}
          </p>
        )}
        {data && (
          <>
            <div className="care-feature">
              <div>
                <h3>当前磁盘版</h3>
                <p>
                  {!data.current
                    ? '上次新建未完成，没有正式原件。'
                    : data.replaced
                      ? '检测到原件身份变化，已隔离旧历史。'
                      : data.changed
                        ? '检测到外部改动 · 发现于 ' + checkedTime(data.observedAt)
                        : versions.length
                          ? '与 ' + label(versions.at(-1)!.id) + ' 内容一致'
                          : '尚未留版。交给外部编辑器前，可先保存一份。'}
                </p>
              </div>
              <button
                className="primary"
                disabled={busy || !!recovery}
                onClick={() => begin('current')}
              >
                <BookmarkPlus />
                保存当前版本
              </button>
            </div>
            <p className="care-muted">
              {skill ? '包括整个 Skill 目录和可执行位。' : '仅保存 Markdown，不包含共享附件。'}
              本机明文历史独立于 Git 和回收站，不会同步到工具。
            </p>
            {data.previousAt && (
              <div className="care-risk">
                <p>
                  同一路径的文件已被替换。可与 {checkedTime(data.previousAt)}{' '}
                  的最后留版只读比较，不能恢复该记录。
                </p>
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => select({ from: 'previous', to: 'current' })}
                >
                  比较替换前后
                </button>
              </div>
            )}
            {data.proofs.length > 0 && (
              <details className="care-proof">
                <summary>人工验证记录 · {data.proofs.length} 次</summary>
                {[...data.proofs].reverse().map((p, i) => (
                  <p className="care-muted" key={i}>
                    {checkedTime(p.time)} · {p.id ? label(p.id) : '核对时未留版，仅记录内容摘要'} ·{' '}
                    {path}
                  </p>
                ))}
              </details>
            )}
            {recovery && (
              <div className="care-risk">
                <strong>上次写入待恢复</strong>
                {['完成留版', '确认原件未改', '确认尚未创建'].includes(recovery) ? (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const reply = await api<HistoryList>('history/recover', { ...scope, stamp })
                        if (reply.unpublished) return close()
                        receive(reply)
                        setNotice('已核对当前原件和历史记录。')
                      })
                    }
                  >
                    {recovery}
                  </button>
                ) : (
                  <p>{recovery}</p>
                )}
              </div>
            )}
            {!!versions.length && (
              <>
                <div className="care-bar">
                  <h3>已保存 · {versions.length} 版</h3>
                </div>
                <div className="version-pair">
                  <select
                    aria-label="比较起始版本"
                    value={left}
                    onChange={(e) => setLeft(e.target.value)}
                  >
                    {choices}
                  </select>
                  <span aria-hidden="true">→</span>
                  <select
                    aria-label="比较目标版本"
                    value={right}
                    onChange={(e) => setRight(e.target.value)}
                  >
                    {choices}
                  </select>
                  <button
                    className="secondary"
                    disabled={busy || left === right || !left}
                    onClick={() => select({ from: left, to: right })}
                  >
                    <ArrowLeftRight />
                    比较版本
                  </button>
                </div>
                <ol className="care-list version-list">
                  {[...versions].reverse().map((v) => (
                    <li key={v.id} className="care-row">
                      <div>
                        <strong>{label(v.id)}</strong>
                        {v.digest === data.current && (
                          <span className="care-tag positive">与当前一致</span>
                        )}
                        {data.proofs.some((p) => p.id === v.id) && (
                          <span className="care-tag">验证依据</span>
                        )}
                        <p>
                          {checkedTime(v.time)}
                          {v.name ? ' · ' + v.source : ''}
                          {v.from ? ' · 来自 ' + label(v.from) : ''}
                        </p>
                      </div>
                      <div className="care-links">
                        <button
                          className="link"
                          onClick={() => begin(v.id, v.name)}
                          disabled={busy}
                        >
                          <Pencil />
                          命名
                        </button>
                        <button
                          className="link"
                          disabled={busy || !!recovery}
                          onClick={() => select({ from: 'current', to: v.id, restore: true })}
                        >
                          <RotateCcw />
                          预览恢复
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </CareDialog>
      {editing && (
        <CareDialog
          title={editing.version === 'current' ? '保存当前版本' : '命名版本'}
          subtitle={label(editing.version)}
          icon={BookmarkPlus}
          close={() => edit(undefined)}
          busy={busy}
          footer={
            <button className="primary" onClick={save} disabled={!editing.name.trim() || busy}>
              保存名称
            </button>
          }
        >
          <label className="version-name">
            版本名称
            <input
              value={editing.name}
              placeholder="例如，预算稳定版"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
              }}
              onChange={(e) => edit({ ...editing, name: e.target.value })}
            />
          </label>
          <p className="care-muted">相同内容只更新名称，既有版本仍按保存顺序排列。</p>
          {nameError && <p role="alert">{nameError}</p>}
        </CareDialog>
      )}
      {selection && data && (
        <ComparisonView
          {...{ path, libraryId, data, label, selection, done }}
          close={() => {
            select(undefined)
            setError('')
          }}
        />
      )}
    </>
  )
}
