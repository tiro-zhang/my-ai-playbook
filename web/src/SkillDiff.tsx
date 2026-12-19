import { useState } from 'react'
import { ChevronRight, ArrowRight } from 'lucide-react'
import { api } from './model'
import { bytes, Warning, type FileEntry, type Manifest } from './FileReview'

import type { Sources } from './SkillTools'
export type Root = string
export type Status = 'new' | 'same' | 'changed' | 'blocked'
type Change = {
  path: string
  action: 'add' | 'change' | 'mode' | 'remove'
  before?: FileEntry
  after?: FileEntry
}
export type Skill = Manifest & {
  id: string
  root: Root
  name: string
  to: Root
  description?: string
  error?: string
  status: Status
  changes: Change[]
  action: 'create' | 'skip' | 'replace'
  history?: string
  managed?: boolean
  aliases?: string[]
  targets?: string[]
  related?: string[]
  ack?: boolean
  common?: boolean
  missing?: boolean
  shared?: boolean
  excluded?: boolean
  overwrite?: boolean
}
const labels = { add: '新增', change: '修改', mode: '权限变化', remove: '覆盖后移除' }
const replacesType = ({ before, after }: Change) => before && after && before.type !== after.type
type Contents = {
  before?: { text?: string; binary?: boolean }
  after?: { text?: string; binary?: boolean }
}

function FileChange({
  item,
  token,
  id,
  channel,
}: {
  channel: string
  item: Change
  token: string
  id: string
}) {
  const [text, setText] = useState<Contents>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function expand() {
    if (text || busy) return
    setBusy(true)
    setError('')
    try {
      setText(await api<Contents>(channel + '/diff', { token, id, path: item.path }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const old = item.before,
    next = item.after
  const replace = replacesType(item)
  const mode = (f?: FileEntry) => (f?.type === 'file' ? (f.exec ? '可执行' : '不可执行') : '')
  const permission = old?.type === 'file' && next?.type === 'file' && old.exec !== next.exec
  const describe = (f?: FileEntry) =>
    f?.type === 'file' ? (f.exec ? '可执行 · ' : '') + bytes(f.size) : '目录'
  const before = text?.before?.text?.split('\n')
  const after = text?.after?.text?.split('\n')
  return (
    <details
      className={'diff-line ' + (replace ? 'remove' : item.action)}
      onToggle={(e) => {
        if (e.currentTarget.open) void expand()
      }}
    >
      <summary>
        <ChevronRight />
        <b>{replace ? '类型替换' : labels[item.action]}</b>
        <span>{item.path}</span>
        <small>
          {replace
            ? old?.type === 'file'
              ? '文件 → 目录'
              : '目录 → 文件'
            : permission
              ? mode(old) + ' → ' + mode(next)
              : describe(next ?? old)}
        </small>
      </summary>
      {busy && <p role="status">读取中…</p>}
      {error && <Warning>{error}</Warning>}
      {text && (
        <div className="diff-contents">
          {(['before', 'after'] as const).map((side) => {
            const left = side === 'before'
            const f = item[side]
            const lines = left ? before : after
            const others = left ? after : before
            return (
              <section key={side}>
                <strong>{left ? '当前目标' : '写入后'}</strong>
                {f?.type === 'file' ? (
                  <>
                    <p>
                      {bytes(f.size)}
                      {(permission || f.exec > 0) &&
                        ' · ' + mode(f) + ' · 执行位 ' + f.exec.toString(8).padStart(3, '0')}
                    </p>
                    {lines ? (
                      <pre tabIndex={0}>
                        {lines.map((l, i) => (
                          <span
                            className={others?.[i] === l ? '' : left ? 'old-line' : 'new-line'}
                            key={i}
                          >
                            <i>{i + 1}</i>
                            {l}
                            {'\n'}
                          </span>
                        ))}
                      </pre>
                    ) : (
                      <p>二进制文件</p>
                    )}
                    <small>SHA-256 {f.hash}</small>
                  </>
                ) : (
                  <p>{f ? '目录' : '无此项'}</p>
                )}
              </section>
            )
          })}
        </div>
      )}
    </details>
  )
}

export function SkillReview({
  channel = 'skill-sync',
  sources,
  row,
  token,
  update,
  busy,
}: {
  channel?: string
  sources: Sources
  row: Skill
  token: string
  update: (yes: boolean) => void
  busy: boolean
}) {
  const removals = row.changes.filter(
    (change) => change.action === 'remove' || replacesType(change),
  )
  return (
    <article className="review-item">
      <div className="review-title">
        <h3>{row.name}</h3>
        {!row.error && (
          <small>
            完整包 · {row.count} 个文件 · {bytes(row.size)}
          </small>
        )}
        <span data-tone={row.action}>
          {row.error
            ? '不可操作'
            : row.excluded
              ? '已排除'
              : row.shared && !row.ack && row.status !== 'same'
                ? '待确认共享影响'
                : row.action === 'create'
                  ? '新增'
                  : row.action === 'replace'
                    ? '将覆盖'
                    : row.status === 'same'
                      ? '相同，跳过'
                      : '存在差异，默认跳过'}
        </span>
      </div>
      <div className="route-line">
        <span>
          {sources[row.root].path}
          {row.name}/
        </span>
        <ArrowRight />
        <span>
          {sources[row.to].path}
          {row.name}/
        </span>
      </div>
      {row.error && <Warning>{row.error}</Warning>}
      {row.missing && !row.excluded && row.action === 'create' && (
        <p className="manage-sub">确认后将创建缺失的目标目录。</p>
      )}
      {row.history && (
        <p className="manage-sub collection-info">
          确认覆盖时将旧 SKILL.md 保存在本机 {row.history}，不含附件。已验证的个人版更新后需复查。
        </p>
      )}
      {row.managed && (
        <p className="manage-sub">
          {row.to === 'library'
            ? '保留库内分类和验证信息，请复核已有验证依据。'
            : '仅从导出副本移除知识库管理注释。'}
        </p>
      )}
      {removals.length > 0 && (
        <p className="overwrite-note">
          目标独有内容会被移除，不进入回收站。请先备份需要保留的文件。
        </p>
      )}
      {row.changes.length > 0 && (
        <div className="file-changes">
          {row.changes.map((change) => (
            <FileChange
              channel={channel}
              key={change.path}
              item={change}
              token={token}
              id={row.id}
            />
          ))}
        </div>
      )}
      {row.status === 'changed' && (
        <label className="overwrite">
          <input
            type="checkbox"
            checked={!!row.overwrite}
            disabled={busy || row.excluded}
            onChange={(e) => update(e.target.checked)}
          />
          <span>
            允许覆盖「{row.name}」整个目录
            {removals.length ? '，将移除 ' + removals.length + ' 项' : ''}
          </span>
        </label>
      )}
    </article>
  )
}
