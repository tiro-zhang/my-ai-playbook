import { useState, useEffect } from 'react'
import { Bookmark, ArrowLeft, FolderGit2, FileCode2, Plus, Upload, Search } from 'lucide-react'
import { api } from './model'
import { SnapshotFile } from './SnapshotFile'
import type { SnapshotTarget } from './SnapshotSearch'
import { Dialog } from './Reader'
import {
  Files,
  Results,
  usePlan,
  bytes,
  Warning,
  type FileEntry,
  type PanelProps,
} from './FileReview'
import { SkillSync } from './SkillSync'
import './collection.css'

type Candidate = {
  id: string
  owner: string
  repo: string
  path: string
  commit: string
  name: string
  description: string
  notices: string[]
  licenseSize: number
  count: number
  size: number
  error?: string
}
type Saved = Candidate & {
  version: string
  revision: string
  note: string
  tags: string[]
  saved: string
}
type Review = Candidate & { target: string; entries: FileEntry[]; existing?: string }
type Discovery = { items: Candidate[]; ticket: string }
type SourceFile = {
  file: FileEntry
  text: string | null
  entries: FileEntry[]
  licenses: FileEntry[]
}
const origin = (r: Candidate) =>
  r.owner + '/' + r.repo + ' · ' + (r.path || '仓库根目录') + ' @ ' + r.commit
const call = <T,>(action: string, payload: unknown) => api<T>('skill-collection/' + action, payload)
function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <header className="manage-header">
      <div className="manage-icon">
        <Bookmark />
      </div>
      <div>
        <h2>{title}</h2>
        <p>{sub}</p>
      </div>
    </header>
  )
}

function Collect({ done }: { done: () => void }) {
  const [url, setUrl] = useState('')
  const [found, setFound] = useState<Discovery>()
  useEffect(() => {
    if (!found) return
    return () => {
      void call('release', { ticket: found.ticket }).catch(() => {})
    }
  }, [found])
  const [selected, setSelected] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const { plan, results, busy, error, run, preview, commit, reset } = usePlan<Review>(
    'skill-collection',
    async () => {},
  )
  const review = (ids: string[]) => preview({ ticket: found?.ticket, ids })
  function clear() {
    reset()
    setFound(undefined)
    setSelected([])
    setFilter('')
  }
  const query = filter.trim().toLowerCase()
  const filtered = (found?.items ?? []).filter((r) =>
    [r.name, r.path].join(' ').toLowerCase().includes(query),
  )
  const selectable = filtered.filter((r) => !r.error).map((r) => r.id)
  const allSelected = selectable.length > 0 && selectable.every((id) => selected.includes(id))
  function toggleAll() {
    setSelected(
      allSelected
        ? selected.filter((id) => !selectable.includes(id))
        : [...new Set([...selected, ...selectable])],
    )
  }
  const chosen = found?.items.filter((r) => selected.includes(r.id)) ?? []
  return (
    <Dialog wide close={done} busy={busy}>
      <div className="manage-panel collection">
        <Heading
          title={results ? '收藏结果' : plan ? '核对所选 Skill' : '从 GitHub 收藏'}
          sub={
            plan
              ? '原始目录和许可资料将保存到项目，可随 Git 分享。请核对内容和使用条件。'
              : '临时浅克隆公开仓库，仅保存选中的 Skill。请在 10 分钟内确认。'
          }
        />
        <div className="manage-body" key={results ? 'results' : plan ? 'plan' : 'input'}>
          {error && <Warning>{error}</Warning>}
          {results ? (
            <Results items={results} busy={busy} retry={(ids) => void review(ids)} />
          ) : plan ? (
            plan.items.map((r) => (
              <article className="collection-item" key={r.id}>
                <strong>{r.name}</strong>
                <p>{origin(r)}</p>
                <p>保存到 {r.target}</p>
                <p>
                  许可资料 · {r.notices.join('、') || '未找到，使用前请核对'}{' '}
                  {r.notices.length > 1 && ' · 多份声明待核对'}
                </p>
                {r.existing && <Warning>已收藏 · 保留原提交 {r.existing}，本次跳过</Warning>}
                {!!r.licenseSize && <small>另存包外许可资料 · {bytes(r.licenseSize)}</small>}
                <Files data={{ ...r, size: r.size - r.licenseSize }} />
              </article>
            ))
          ) : (
            <>
              <form
                className="collection-bar"
                onSubmit={(e) => {
                  e.preventDefault()
                  clear()
                  void run(async () => {
                    const data = await call<Discovery>('discover', { url: url.trim() })
                    setFound(data)
                    if (url.includes('/tree/') && data.items.length === 1 && !data.items[0].error)
                      setSelected([data.items[0].id])
                  })
                }}
              >
                <input
                  data-first
                  aria-label="GitHub 链接"
                  placeholder="https://github.com/owner/repo"
                  value={url}
                  disabled={busy}
                  onChange={(e) => {
                    clear()
                    setUrl(e.target.value)
                  }}
                />
                <button className="primary" disabled={busy || !url.trim()}>
                  <Search />
                  解析链接
                </button>
              </form>
              {busy && <p role="status">正在通过 Git 获取并核对文件…</p>}
              {found && (
                <>
                  <div className="collection-bar collection-filter">
                    <input
                      aria-label="筛选候选"
                      placeholder="筛选名称或目录"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                    <small>
                      {query ? `当前匹配 ${filtered.length} 项` : `${found.items.length} 个候选`}
                    </small>
                    <button
                      className="secondary"
                      disabled={busy || !selectable.length}
                      onClick={toggleAll}
                    >
                      {allSelected ? '取消全选' : '全选'}
                    </button>
                  </div>
                  {chosen.length > 0 && (
                    <div className="collection-tags">
                      {chosen.map((r) => (
                        <button
                          key={r.id}
                          disabled={busy}
                          onClick={() => setSelected(selected.filter((id) => id !== r.id))}
                          aria-label={'移除 ' + r.path}
                        >
                          {r.path || r.name} ×
                        </button>
                      ))}
                    </div>
                  )}
                  {!filtered.length && <p>没有匹配的候选</p>}
                  {filtered.map((r) => (
                    <label key={r.id} className="collection-item selectable">
                      <input
                        type="checkbox"
                        checked={selected.includes(r.id)}
                        disabled={busy || !!r.error}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, r.id]
                              : selected.filter((id) => id !== r.id),
                          )
                        }
                      />
                      <span>
                        <strong>{r.name || r.path || '仓库根目录'}</strong>
                        <small>{origin(r)}</small>
                        {r.error ? (
                          <Warning>{r.error}</Warning>
                        ) : (
                          <>
                            <p>{r.description}</p>
                            <small>
                              {r.count} 个文件 · {bytes(r.size - r.licenseSize)} ·{' '}
                              {r.notices.join('、') || '许可待核对'}
                            </small>
                          </>
                        )}
                      </span>
                    </label>
                  ))}
                </>
              )}
            </>
          )}
        </div>
        <footer className="manage-footer">
          {results ? (
            <button className="primary" disabled={busy} onClick={done}>
              返回开源收藏
            </button>
          ) : plan ? (
            <>
              <button className="secondary" disabled={busy} onClick={reset}>
                返回选择
              </button>
              <button className="primary" disabled={busy} onClick={() => void commit()}>
                {busy ? '正在保存…' : '确认收藏'}
              </button>
            </>
          ) : (
            <>
              <small>
                已选 {selected.length} 项 · {bytes(chosen.reduce((n, r) => n + r.size, 0))}
                {chosen.some((r) => r.licenseSize > 0) && '（含许可资料）'}
              </small>
              <button className="secondary" disabled={busy} onClick={done}>
                取消
              </button>
              <button
                className="primary"
                disabled={busy || !selected.length}
                onClick={() => void review(selected)}
              >
                核对所选
              </button>
            </>
          )}
        </footer>
      </div>
    </Dialog>
  )
}

export type LocatedFile = SourceFile & { item: Saved }

export function CollectionHit({
  target,
  initial,
  close,
  refresh,
}: PanelProps & { target: SnapshotTarget; initial?: LocatedFile }) {
  const [result, setResult] = useState<LocatedFile | undefined>(initial)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    if (initial) return
    const task = new AbortController()
    const { id, stamp, version, file } = target
    void api<LocatedFile>('skill-collection/read', { id, stamp, version, path: file }, task.signal)
      .then((file) => {
        if (!task.signal.aborted) setResult(file)
      })
      .catch(() => {
        if (!task.signal.aborted) setFailure('内容已变化，请重新检索')
      })
    return () => task.abort()
  }, [target])
  if (!result)
    return (
      <Dialog close={close}>
        <h2>开源收藏</h2>
        {failure ? <Warning>{failure}</Warning> : <p role="status">正在核对收藏…</p>}
        <button className="link" onClick={close}>
          返回搜索结果
        </button>
      </Dialog>
    )
  return (
    <Detail row={result.item} initial={result} target={target} back={close} refresh={refresh} />
  )
}

function Detail({
  row,
  initial,
  target,
  back,
  refresh,
}: {
  row: Saved
  initial?: SourceFile
  target?: SnapshotTarget
  back: () => void
  refresh: PanelProps['refresh']
}) {
  const [tags, setTags] = useState(row.tags.join('，'))
  const [note, setNote] = useState(row.note)
  const [revision, setRevision] = useState(row.revision)
  const [saved, setSaved] = useState(false)
  const [data, setData] = useState<SourceFile | undefined>(initial)
  const [direction, setDirection] = useState<'import' | 'multi'>()
  const [raw, setRaw] = useState(false)
  const [license, setLicense] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const source = { id: row.id, version: row.version }
  async function run(work: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function read(path: string, external = false) {
    void run(async () => {
      setData(await call<SourceFile>('read', { ...source, path, license: external }))
      setLicense(external)
      setRaw(false)
    })
  }
  useEffect(() => {
    if (!initial) read('SKILL.md')
  }, [])
  if (direction)
    return (
      <SkillSync
        direction={direction}
        close={() => setDirection(undefined)}
        refresh={refresh}
        collection={{ ...row, label: origin(row) }}
      />
    )
  return (
    <Dialog wide busy={busy} close={back}>
      <div className="manage-panel collection">
        <Heading title={row.name} sub={origin(row)} />
        <div className="manage-body">
          {error && <Warning>{error}</Warning>}
          <p>{row.description}</p>
          <p className="collection-info">
            收藏于 {new Date(row.saved).toLocaleString()} · {row.count} 个文件 · {bytes(row.size)} ·{' '}
            {row.notices.join('、') || '许可待核对'}
          </p>
          <details
            className="collection-notes"
            open={target?.field === '标签' || target?.field === '备注'}
          >
            <summary>标签与个人备注 {saved && ' · 已保存'}</summary>
            <label>
              标签
              <input
                placeholder="用逗号分隔"
                value={tags}
                onChange={(e) => {
                  setSaved(false)
                  setTags(e.target.value)
                }}
                disabled={busy}
              />
            </label>
            <label>
              个人备注
              <textarea
                rows={3}
                maxLength={8000}
                value={note}
                onChange={(e) => {
                  setSaved(false)
                  setNote(e.target.value)
                }}
                disabled={busy}
              />
            </label>
            <div className="collection-bar">
              <small>随 Git 保存，不会同步到工具。</small>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const res = await call<{ revision: string }>('notes', {
                      ...source,
                      revision,
                      tags: tags
                        .split(/[,，]/)
                        .map((t) => t.trim())
                        .filter(Boolean),
                      note,
                    })
                    setRevision(res.revision)
                    setSaved(true)
                  })
                }
              >
                保存备注
              </button>
            </div>
          </details>
          {data && (
            <div className="source-grid">
              <div className="source-list">
                {[data.entries, data.licenses].map((files, index) =>
                  files.length ? (
                    <section key={index}>
                      <strong>{index ? '包外许可资料' : '文件树'}</strong>
                      {files
                        .filter((f) => f.type === 'file')
                        .map((f) => (
                          <button
                            key={f.path}
                            disabled={busy}
                            aria-pressed={f.path === data.file.path && license === !!index}
                            onClick={() => read(f.path, !!index)}
                          >
                            <FileCode2 />
                            {f.path}
                            {f.exec ? ' · 可执行' : ''}
                          </button>
                        ))}
                    </section>
                  ) : null,
                )}
              </div>
              <SnapshotFile
                key={data.file.path}
                file={data.file}
                text={data.text}
                raw={raw}
                setRaw={setRaw}
                position={data === initial ? target?.position : undefined}
              />
            </div>
          )}
        </div>
        <footer className="manage-footer">
          <button className="link" disabled={busy} onClick={back}>
            <ArrowLeft />
            {target ? '返回搜索结果' : '返回列表'}
          </button>
          <button
            className="secondary"
            disabled={busy || !data}
            onClick={() => setDirection('import')}
          >
            收录到我的 Skills
          </button>
          <button
            className="primary"
            disabled={busy || !data}
            onClick={() => setDirection('multi')}
          >
            <Upload />
            同步到工具
          </button>
        </footer>
      </div>
    </Dialog>
  )
}

export function SkillCollection({ close, refresh }: PanelProps) {
  const [rows, setRows] = useState<Saved[]>([])
  const [add, setAdd] = useState(false)
  const [active, setActive] = useState<Saved>()
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  function load() {
    setLoading(true)
    setError('')
    void call<Saved[]>('list', {})
      .then(setRows)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])
  if (add)
    return (
      <Collect
        done={() => {
          setAdd(false)
          load()
        }}
      />
    )
  if (active)
    return (
      <Detail
        row={active}
        refresh={refresh}
        back={() => {
          setActive(undefined)
          load()
        }}
      />
    )
  const visible = rows.filter((r) =>
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((q) =>
        [r.name, r.owner, r.repo, r.path, r.id, r.description, r.note, ...(r.tags ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(q),
      ),
  )
  return (
    <Dialog wide close={close}>
      <div className="manage-panel collection">
        <Heading title="开源收藏" sub="保存 GitHub 上的完整 Skill，随时阅读源码或同步到工具。" />
        <div className="manage-body">
          <div className="collection-bar">
            <input
              data-first
              type="search"
              aria-label="搜索开源收藏"
              placeholder="搜索名称、来源、标签或备注"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="primary" onClick={() => setAdd(true)}>
              <Plus />从 GitHub 收藏
            </button>
          </div>
          {error ? (
            <Warning>{error}</Warning>
          ) : loading ? (
            <p role="status">正在核对本地收藏…</p>
          ) : !visible.length ? (
            <div className="collection-empty">
              <FolderGit2 />
              <strong>{rows.length ? '没有匹配的收藏' : '还没有收藏'}</strong>
              <p>
                {rows.length ? '换个关键词试试。' : '粘贴仓库链接，挑选一个或多个感兴趣的 Skill。'}
              </p>
            </div>
          ) : (
            visible.map((r) =>
              r.error ? (
                <Warning key={r.id}>
                  {r.id} · {r.error}
                </Warning>
              ) : (
                <button key={r.id} className="collection-item" onClick={() => setActive(r)}>
                  <strong>{r.name}</strong>
                  <small>
                    {r.owner}/{r.repo} · {r.path || '仓库根目录'} · {r.commit.slice(0, 8)}
                  </small>
                  <p>{r.description}</p>
                  <div className="collection-tags">
                    {r.tags.map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                </button>
              ),
            )
          )}
        </div>
        <footer className="manage-footer">
          <small>本地快照 · {rows.filter((r) => !r.error).length} 个 Skill</small>
          <button className="secondary" onClick={load} disabled={loading}>
            刷新
          </button>
          <button className="secondary" onClick={close}>
            完成
          </button>
        </footer>
      </div>
    </Dialog>
  )
}
