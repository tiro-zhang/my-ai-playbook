import { useEffect, useState, useRef } from 'react'
import { Settings2, Plus } from 'lucide-react'
import { Dialog } from './Reader'
import { api } from './model'
import { Warning } from './FileReview'

export type Tool = {
  id: string
  label: string
  icon: string
  path: string
  write: boolean
  enabled: boolean
  custom?: boolean
  active: boolean
}
export type Settings = { tools: Tool[]; revision: string; icons: string[] }
export type Sources = Record<string, { label: string; path: string }>
export const readTools = () => api<Settings>('skill-sync/tools', {})
const actions = {
  add: '添加',
  edit: '保存',
  activate: '激活',
  enable: '启用',
  disable: '停用',
  remove: '移除',
}
type Action = keyof typeof actions
type Review = Pick<Tool, 'path' | 'label' | 'write' | 'icon'> & {
  action: Action
  token: string
  related: string[]
}
const blank = { id: '', path: '', label: '', icon: '◆', write: false }

export function SkillTools({ close }: { close: () => void }) {
  const [settings, setSettings] = useState<Settings>()
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<typeof blank>()
  const [review, setReview] = useState<Review>()
  const [busy, setBusy] = useState(false)
  const token = useRef('')
  const heading = useRef<HTMLHeadingElement>(null)
  function cancel() {
    if (token.current) void api('skill-sync/toolCancel', { token: token.current }).catch(() => {})
    token.current = ''
    setReview(undefined)
  }
  useEffect(() => {
    void readTools()
      .then(setSettings)
      .catch((e) => setError(e.message))
    return () => {
      if (token.current) void api('skill-sync/toolCancel', { token: token.current }).catch(() => {})
    }
  }, [])
  const step = review
    ? '核对工具设置'
    : editing
      ? editing.id
        ? '编辑工具'
        : '添加工具'
      : '管理工具'
  useEffect(() => {
    heading.current?.focus()
  }, [step])
  async function change(action: Action, id?: string) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const next = await api<Review>('skill-sync/toolPreview', {
        action,
        ...editing,
        id,
        revision: settings?.revision,
      })
      token.current = next.token
      setReview(next)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (busy || !review) return
    setBusy(true)
    setError('')
    try {
      const next = await api<Settings>('skill-sync/toolCommit', { token: review.token })
      setSettings(next)
      setEditing(undefined)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      token.current = ''
      setReview(undefined)
      setBusy(false)
    }
  }
  return (
    <Dialog close={close} wide busy={busy}>
      <div className="manage-panel">
        <header className="manage-header">
          <div className="manage-icon">
            <Settings2 />
          </div>
          <div>
            <h2 tabIndex={-1} ref={heading}>
              {step}
            </h2>
            <p>设置仅保存在本机。启用目录不会自动扫描、安装或删除 Skill。</p>
          </div>
        </header>
        <div className="manage-body" key={step}>
          {error && <Warning>{error}</Warning>}
          {review ? (
            <div className="tool-summary">
              <h3>
                {actions[review.action]}「{review.label}」
              </h3>
              <p>{review.path}</p>
              <p>
                {['disable', 'remove'].includes(review.action)
                  ? '停止通过此工具访问，保留已有文件。'
                  : review.write
                    ? '允许扫描和同步。写入前仍需逐批确认。'
                    : '仅允许扫描和收录。'}
              </p>
              {!!review.related.length && (
                <Warning>同一目录也用于 {review.related.join('、')}，其他工具的权限不变。</Warning>
              )}
            </div>
          ) : editing ? (
            <form
              className="tool-form"
              id="edit-tool"
              onSubmit={(e) => {
                e.preventDefault()
                void change(editing.id ? 'edit' : 'add', editing.id || undefined)
              }}
            >
              <label>
                工具名称
                <input
                  autoFocus
                  required
                  maxLength={48}
                  value={editing.label}
                  onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                  placeholder="例如 本地助手"
                />
              </label>
              <label>
                图标
                <select
                  value={editing.icon}
                  onChange={(e) => setEditing({ ...editing, icon: e.target.value })}
                >
                  {settings?.icons.map((icon) => (
                    <option key={icon}>{icon}</option>
                  ))}
                </select>
              </label>
              <label>
                Skill 目录
                <input
                  required
                  value={editing.path}
                  onChange={(e) => setEditing({ ...editing, path: e.target.value })}
                  placeholder="~/.my-tool/skills/"
                />
              </label>
              <p className="manage-sub">
                请选择主目录下已有的空目录或专用 Skill 目录。服务重启后需要重新激活。
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={editing.write}
                  onChange={(e) => setEditing({ ...editing, write: e.target.checked })}
                />{' '}
                允许同步到此目录
              </label>
            </form>
          ) : settings ? (
            settings.tools.map((t) => (
              <article className="tool-row" key={t.id}>
                <span className="tool-icon" aria-hidden>
                  {t.icon}
                </span>
                <div>
                  <strong>{t.label}</strong>
                  <small>{t.path}</small>
                </div>
                <span className="tool-perm">
                  {!t.enabled ? '已停用' : !t.active ? '待激活' : t.write ? '可读写' : '只读'}
                </span>
                <div className="tool-actions">
                  {t.custom && t.enabled && !t.active && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => void change('activate', t.id)}
                    >
                      激活
                    </button>
                  )}
                  {t.custom && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => {
                        setError('')
                        const { id, label, icon, path, write } = t
                        setEditing({ id, label, icon, path, write })
                      }}
                    >
                      编辑
                    </button>
                  )}
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => void change(t.enabled ? 'disable' : 'enable', t.id)}
                  >
                    {t.enabled ? '停用' : '启用'}
                  </button>
                  {t.custom && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => void change('remove', t.id)}
                    >
                      移除
                    </button>
                  )}
                </div>
              </article>
            ))
          ) : (
            !error && <p>正在读取设置…</p>
          )}
        </div>
        <footer className="manage-footer">
          {review || editing ? (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setError('')
                if (review) cancel()
                else setEditing(undefined)
              }}
            >
              取消
            </button>
          ) : (
            <button className="secondary" disabled={busy} onClick={close}>
              完成
            </button>
          )}
          {review ? (
            <button className="primary" disabled={busy} onClick={() => void save()}>
              确认{actions[review.action]}
            </button>
          ) : editing ? (
            <button form="edit-tool" type="submit" className="primary" disabled={busy}>
              预览设置
            </button>
          ) : (
            <button
              className="primary"
              disabled={!settings || busy}
              onClick={() => {
                setError('')
                setEditing(blank)
              }}
            >
              <Plus />
              添加工具
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  )
}
