import { useState, useEffect, useRef } from 'react'
import {
  ArchiveRestore,
  ArrowLeft,
  Check,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { api, types, type Kind } from './model'
import { Dialog } from './Reader'
import { Files, Results, usePlan, Warning, type Manifest, type PanelProps } from './FileReview'

type TrashItem = Manifest & {
  id: string
  name: string
  path: string
  favorite?: boolean
  refs?: string[]
  drafts?: string[]
  pending?: string[]
  state?: 'ready' | 'invalid' | 'restoring' | 'restored' | 'moving' | 'purging'
  deleted?: number
  occupied?: boolean
  canPurge?: boolean
  error?: string
  total?: number
}
type Action = 'trash' | 'restore' | 'purge'
const words = { trash: '移入回收站', restore: '恢复', purge: '彻底删除' }
const when = (n: number) => new Date(n).toLocaleString('zh-CN', { hour12: false })
function RecordInfo({ item }: { item: TrashItem }) {
  const category = item.path?.split('/')[0] as Kind
  return (
    <>
      <div className="review-title">
        <h3>{item.name}</h3>
        {category && <span>{types[category].name}</span>}
      </div>
      {item.path && <p className="record-path">{item.path}</p>}
      {item.deleted && (
        <p className="record-date">
          {when(item.deleted)} 移入 · 版本 {item.id.slice(0, 8)}
        </p>
      )}
      {item.favorite && <p className="manage-sub">原为收藏 · 恢复时重新加入收藏</p>}
      {item.error ? (
        <Warning>
          {item.error} · 记录 {item.id}
        </Warning>
      ) : (
        <Files data={item} />
      )}
      {!!item.refs?.length && (
        <div className="impact">
          <b>以下文档的链接将失效</b>
          {item.refs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      {!!item.drafts?.length && (
        <div className="impact">
          <b>关联草稿将保留</b>
          <p>{item.drafts.join('、')}</p>
        </div>
      )}
      {item.state === 'purging' && (
        <Warning>
          清除中断，原有 {item.total} 个文件，剩余 {item.count} 个。无法作为完整资产恢复。
        </Warning>
      )}
      {item.state === 'restored' && <Warning>原件已回到原位置，请核对后完成恢复。</Warning>}
      {(item.state === 'restoring' || item.state === 'moving') && (
        <Warning>
          {item.occupied
            ? '上次操作中断。回收站原件与清单一致，请核对两个版本后再决定是否清除旧版。'
            : '上次操作中断，请核对原件后再恢复。'}
        </Warning>
      )}
    </>
  )
}

export function TrashDialog({ paths, close, refresh }: PanelProps & { paths?: string[] }) {
  const [records, setRecords] = useState<TrashItem[]>([])
  const [removing, setRemoving] = useState(!!paths)
  const [action, setAction] = useState<Action>('trash')
  const { plan, results, error, busy, reset, run, preview, commit } = usePlan<TrashItem>(
    'assets',
    refresh,
  )
  const heading = useRef<HTMLHeadingElement>(null)
  function list() {
    setRemoving(false)
    reset()
    return run(async () => {
      setRecords((await api<{ items: TrashItem[] }>('assets/trash', {})).items)
    })
  }
  function review(next: Action, ids: string[]) {
    setAction(next)
    void preview(next === 'trash' ? { action: next, paths: ids } : { action: next, id: ids[0] })
  }
  useEffect(() => {
    if (paths) review('trash', paths)
    else void list()
  }, [])
  const checking = removing || !!plan
  const screen = results ? 'results' : checking ? 'preview' : 'list'
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [screen])
  const Icon = results ? CheckCircle2 : checking && action !== 'restore' ? Trash2 : ArchiveRestore
  const pending = [...new Set(plan?.items.flatMap((item) => item.pending || []) ?? [])]
  const hint = !checking
    ? '仅保存在这台电脑的当前项目中，不会自动清空。'
    : action === 'trash'
      ? '仅移走所选库内资产，原文、草稿、共享图片和本机 Skill 均保留。'
      : action === 'restore'
        ? '恢复到原路径，不会覆盖现有文件，也不会同步到 Codex。'
        : '只清除选定的回收站版本。'
  return (
    <Dialog close={close} busy={busy}>
      <div className="manage-panel trash-panel">
        <header className="manage-header">
          <div
            className={
              'manage-icon' + (checking && !results && action !== 'restore' ? ' danger' : '')
            }
          >
            <Icon />
          </div>
          <div>
            <h2 ref={heading} tabIndex={-1}>
              {results ? words[action] + '结果' : checking ? words[action] : '回收站'}
            </h2>
            <p>{results ? '仅处理本次确认的项目。' : hint}</p>
          </div>
        </header>
        <div className="manage-body" key={screen}>
          {error && <Warning>{error}</Warning>}
          {results ? (
            <Results items={results} retry={(ids) => review(action, ids)} busy={busy} />
          ) : plan ? (
            <div>
              {action === 'purge' && (
                <Warning>工作台将无法恢复此版本。请确认不再需要下列文件。</Warning>
              )}
              {action === 'trash' && (
                <>
                  <p className="check-count">
                    共 {plan.items.length} 篇资产 ·{' '}
                    {plan.items.reduce((n, item) => n + item.count, 0)} 个文件
                  </p>
                  {!!pending.length && (
                    <Warning>
                      以下收件箱原文将回到待整理
                      {pending.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                    </Warning>
                  )}
                </>
              )}
              {plan.items.map((item) => (
                <article key={item.id} className="review-item">
                  <RecordInfo item={item} />
                </article>
              ))}
              {action === 'trash' && (
                <p className="manage-sub">仅列出可识别的库内引用。移入后可在资产库的回收站恢复。</p>
              )}
            </div>
          ) : removing ? (
            <p role="status">{busy ? '正在核对资产和关联…' : '请关闭并重新核对所选资产。'}</p>
          ) : (
            <>
              {!records.length && !error && (
                <div className="no-files">
                  <ArchiveRestore />
                  <h3>{busy ? '正在读取…' : '回收站为空'}</h3>
                  {!busy && <p>移入的资产会按删除时间保存在这里。</p>}
                </div>
              )}
              {records.map((item) => (
                <article key={item.id} className="review-item">
                  <RecordInfo item={item} />
                  {item.occupied && item.state !== 'restored' && (
                    <p className="occupied">原路径已被占用，现有版本和此版本均已保留。</p>
                  )}
                  {!item.error && (
                    <div className="trash-buttons">
                      {item.canPurge && (
                        <button
                          className="remove-note"
                          disabled={busy}
                          onClick={() => review('purge', [item.id])}
                        >
                          <Trash2 />
                          {item.state === 'purging' ? '继续彻底删除' : '彻底删除'}
                        </button>
                      )}
                      {item.state !== 'purging' && (
                        <button
                          className="secondary"
                          disabled={busy || (item.occupied && item.state !== 'restored')}
                          onClick={() => review('restore', [item.id])}
                        >
                          <RotateCcw />
                          {item.state === 'restored' ? '完成恢复' : '恢复'}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </>
          )}
        </div>
        <footer className="manage-footer">
          {results ? (
            <>
              <button className="link" disabled={busy} onClick={() => void list()}>
                <ArchiveRestore />
                查看回收站
              </button>
              <button className="primary" disabled={busy} onClick={close}>
                <Check />
                完成
              </button>
            </>
          ) : plan ? (
            <>
              <button className="secondary" disabled={busy} onClick={removing ? close : reset}>
                {removing ? (
                  '取消'
                ) : (
                  <>
                    <ArrowLeft />
                    返回回收站
                  </>
                )}
              </button>
              <button
                className={action === 'restore' ? 'primary' : 'danger-action'}
                onClick={() => void commit()}
                disabled={busy}
              >
                {busy ? '处理中…' : '确认' + words[action]}
              </button>
            </>
          ) : (
            <>
              {!removing && (
                <button className="link" disabled={busy} onClick={() => void list()}>
                  <RefreshCw />
                  刷新
                </button>
              )}
              <button className="secondary" onClick={close} disabled={busy}>
                完成
              </button>
            </>
          )}
        </footer>
      </div>
    </Dialog>
  )
}
