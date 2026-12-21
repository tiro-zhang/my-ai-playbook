import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Layers3, ShieldAlert, X } from 'lucide-react'
import { api, copyLabel, kind, types, type Data, type Note } from './model'
import { Badge } from './Dashboard'
import { Dialog } from './Reader'
import { snippet } from './Reuse'
import { useMaterialTask } from './useMaterialTask'
import { groupOf, isComposable } from '../shared/materials.mjs'
import { CombinationEditor } from './CombinationEditor'
import { TaskError, useTasks } from './TaskLibrary'
import { unique } from '../shared/markdown.mjs'
import { terms } from './Lookup'

type Pick = { note: Note; whole?: boolean }
type Step = 'choose' | 'review' | 'preview'
const allowed = ['rules', 'contexts', 'prompts'] as const
const bodyOf = ({ note, whole }: Pick) => (whole ? note.content : snippet(note))
const version = (note?: Note) => note?.copyRevision ?? note?.revision
const warning = '请核对敏感信息、过期事实和互相矛盾的规则。'
const copyText = (items: Pick[], single: boolean) =>
  items
    .map(
      (item) =>
        (single ? '' : '[' + types[kind(item.note)].name + '] ' + item.note.info.title + '\n') +
        bodyOf(item),
    )
    .join('\n\n')

function Label({ note }: { note: Note }) {
  return (
    <span className="compose-label">
      <Badge k={kind(note)} />
      <strong>{note.info.title}</strong>
      <small>{note.path}</small>
    </span>
  )
}

export function Composer({
  data,
  sessionNotes,
  note,
  full,
  close,
  edit,
}: {
  data: Data
  sessionNotes?: Note[]
  note?: Note
  full?: boolean
  close: () => void
  edit?: (note: Note) => void
}) {
  const single = !!note
  const { combos } = useTasks()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')
  const [items, setItems] = useState<Pick[]>(
    note ? [{ note, whole: full }] : sessionNotes?.map((note) => ({ note })) || [],
  )
  const [step, setStep] = useState<Step>(single || sessionNotes ? 'review' : 'choose')
  const [latest, setLatest] = useState(data.notes)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [group, setGroup] = useState('')
  const [expanded, setExpanded] = useState('')
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const manualInput = useRef<HTMLTextAreaElement>(null)
  const { busy, error, setError, run, heading, panel } = useMaterialTask(step)
  const choices =
    step === 'choose'
      ? latest.filter((n) => isComposable(kind(n)) && (!type || kind(n) === type))
      : []
  const groups = unique(choices.map((n) => groupOf(n.path)))
  const words = terms(query)
  const matches = choices.filter((n) => {
    if (group && groupOf(n.path) !== group) return false
    if (!words.length) return true
    const haystack = [
      n.info.title,
      n.path,
      ...n.info.scenes,
      ...n.info.tools,
      ...n.info.tags,
      n.content,
    ]
      .join(' ')
      .toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
  const current = new Map(latest.map((n) => [n.path, n]))
  const changed = (entry: Pick) => version(entry.note) !== version(current.get(entry.note.path))
  const needsReview = items.some((x) => changed(x) || !bodyOf(x)?.trim())
  const whole = items.some((x) => x.whole)
  const title = single ? (full ? '复制完整源码' : copyLabel(note)) : '组合使用'
  const button = single ? (whole ? '复制全文' : title) : '复制组合内容'
  const selected = new Set(items.map((x) => x.note.path))
  const described = single
    ? note.path
    : sessionNotes
      ? '核对将复制到剪贴板的内容。'
      : '选择规则、上下文或提示词，按清单顺序组合。未保存的选择仅供本次使用。'

  useEffect(() => {
    if (single || sessionNotes) void run(() => check(false))
  }, [])
  useEffect(() => {
    if (manual) {
      manualInput.current?.focus()
      manualInput.current?.select()
    }
  }, [manual])

  function discardPreview() {
    setText('')
    setCopied(false)
    setManual(false)
    setExpanded('')
    setError('')
  }
  function back() {
    if (sessionNotes) return close()
    discardPreview()
    setStep('choose')
  }
  function remove(path: string) {
    setItems(items.filter((x) => x.note.path !== path))
    if (items.length === 1) back()
    if (expanded === path) setExpanded('')
  }
  function reorder(index: number, delta: number) {
    const next = items.slice()
    next.splice(index + delta, 0, ...next.splice(index, 1))
    setItems(next)
    requestAnimationFrame(() => {
      const row = panel.current?.querySelectorAll('.chosen-items li')[index + delta]
      const button = row?.querySelector<HTMLElement>(
        delta < 0 ? '.move-up:enabled' : '.move-down:enabled',
      )
      ;(button ?? row?.querySelector<HTMLElement>('button:enabled'))?.focus()
    })
  }
  function accept(path: string, newNote: Note, whole: boolean) {
    setItems(items.map((x) => (x.note.path === path ? { note: newNote, whole } : x)))
    setExpanded('')
    setError('')
  }
  // Re-read both before showing a preview and immediately before touching the clipboard.
  async function check(copy: boolean) {
    setCopied(false)
    setManual(false)
    let fresh: Data
    try {
      fresh = await api<Data>('library')
      if (!heading.current?.isConnected) return
      if (fresh.libraryId !== data.libraryId) throw Error()
    } catch {
      throw Error('无法核对最新版本，已暂停复制。请重新连接资料库后重试。')
    }
    setLatest(fresh.notes)
    const live = new Map(fresh.notes.map((n) => [n.path, n]))
    const reviewed = items.map((x) => {
      const newNote = live.get(x.note.path)
      return version(x.note) === version(newNote) ? x : { note: x.note, whole: false }
    })
    if (reviewed.some((x, i) => x !== items[i] || !bodyOf(x)?.trim())) {
      setItems(reviewed)
      discardPreview()
      setStep('review')
      return
    }
    const value = copyText(reviewed, single)
    if (!copy) {
      setText(value)
      setExpanded('')
      setStep('preview')
      return
    }
    if (!text || text !== value) {
      discardPreview()
      setStep('review')
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setManual(true)
    }
  }
  const ordered = (
    <section className="chosen-pane">
      <div className="material-line">
        <h3 aria-live="polite">已选 {items.length} 项</h3>
        {step === 'choose' && (
          <button className="link" disabled={!items.length} onClick={() => setItems([])}>
            清空选择
          </button>
        )}
      </div>
      <ol className="chosen-items">
        {items.map((x, i) => (
          <li key={x.note.path}>
            <span className="order-no">{i + 1}</span>
            <Label note={x.note} />
            {step === 'choose' && (
              <div className="item-moves">
                <button className="move-up" disabled={i === 0} onClick={() => reorder(i, -1)}>
                  <ArrowUp />
                  上移
                </button>
                <button
                  className="move-down"
                  disabled={i === items.length - 1}
                  onClick={() => reorder(i, 1)}
                >
                  <ArrowDown />
                  下移
                </button>
                <button onClick={() => remove(x.note.path)}>
                  <X />
                  移除
                </button>
              </div>
            )}
            {x.whole && <small>含完整源码</small>}
          </li>
        ))}
      </ol>
      {!items.length && <p className="composer-empty">勾选材料后可在这里调整顺序</p>}
    </section>
  )
  return (
    <Dialog wide busy={busy} close={close}>
      <div className="manage-panel material-panel">
        <div className="manage-header">
          <span className="manage-icon">{single ? <Copy /> : <Layers3 />}</span>
          <div>
            <h2 tabIndex={-1} ref={heading} data-first>
              {title}
            </h2>
            <p>{described}</p>
          </div>
        </div>
        <div ref={panel} className="manage-body">
          <fieldset disabled={busy} className="material-fields">
            {step === 'choose' && (
              <div className="material-grid">
                <section className="candidate-pane">
                  <h3>
                    选择材料 <small>{matches.length} 条</small>
                  </h3>
                  <div className="compose-filter">
                    <input
                      type="search"
                      aria-label="搜索材料"
                      placeholder="搜索标题、标签或正文"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <select
                      aria-label="材料类型"
                      value={type}
                      onChange={(e) => {
                        setType(e.target.value)
                        setGroup('')
                      }}
                    >
                      <option value="">全部类型</option>
                      {allowed.map((k) => (
                        <option key={k} value={k}>
                          {types[k].name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="材料分类"
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                    >
                      <option value="">全部分类</option>
                      {groups.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </div>
                  <div className="compose-matches">
                    {matches.map((n) => (
                      <label key={n.path}>
                        <input
                          type="checkbox"
                          checked={selected.has(n.path)}
                          onChange={(e) =>
                            e.target.checked ? setItems([...items, { note: n }]) : remove(n.path)
                          }
                        />
                        <Label note={n} />
                      </label>
                    ))}
                    {!matches.length && <p className="composer-empty">没有匹配的材料</p>}
                  </div>
                </section>
                {ordered}
              </div>
            )}
            {step === 'review' && (
              <>
                <h3>核对复制范围</h3>
                {items.map((x) => {
                  const path = x.note.path
                  const active = current.get(path)
                  const stale = changed(x)
                  const needsWhole = !stale && !bodyOf(x)?.trim()
                  const show = expanded === path
                  return (
                    <section className="material-item" key={path}>
                      <Label note={x.note} />
                      {stale ? (
                        <p role="alert">
                          {active
                            ? '版本已变化，请重新核对。'
                            : '已移走或不可用，请移除或重新读取。'}
                        </p>
                      ) : needsWhole ? (
                        <p role="alert">
                          {active?.content.trim()
                            ? '无法自动确定复用正文，请核对全文。全文包括管理信息与备注。'
                            : '正文为空，请先补齐或移除。'}
                        </p>
                      ) : (
                        <small>{x.whole ? '已确认使用全文' : '使用复用正文'}</small>
                      )}
                      <div className="material-line">
                        {active && (stale || (needsWhole && !!active.content.trim())) && (
                          <button
                            className="link"
                            aria-expanded={show}
                            onClick={() => setExpanded(show ? '' : path)}
                          >
                            {show ? '收起内容' : stale ? '核对新版本' : '核对全文'}
                          </button>
                        )}
                        {single && active && (
                          <button className="link" onClick={() => edit?.(active)}>
                            返回编辑
                          </button>
                        )}
                        {!single && (
                          <button className="link" onClick={() => remove(path)}>
                            <X />
                            移除
                          </button>
                        )}
                      </div>
                      {show && active && (
                        <div>
                          <pre className="material-text">{active.content}</pre>
                          <button
                            className="secondary"
                            disabled={!active.content.trim()}
                            onClick={() => accept(path, active, stale ? !!full : true)}
                          >
                            {stale ? '使用新版本' : '使用全文'}
                          </button>
                        </div>
                      )}
                    </section>
                  )
                })}
              </>
            )}
            {step === 'preview' && (
              <div className={single ? 'single-preview' : 'material-grid preview-grid'}>
                {!single && ordered}
                <section>
                  <h3>
                    {single
                      ? whole
                        ? '完整 Markdown 源码'
                        : '复用正文'
                      : '组合预览 · ' + items.length + ' 项'}
                  </h3>
                  {whole && (
                    <p className="manage-sub">包含完整源码，请检查其中的管理信息、备注和来源。</p>
                  )}
                  {manual ? (
                    <>
                      <p role="alert">剪贴板不可用，请手动复制下方文字。</p>
                      <textarea
                        ref={manualInput}
                        rows={11}
                        className="material-text"
                        aria-label="手动复制"
                        readOnly
                        value={text}
                      />
                    </>
                  ) : (
                    <pre className="material-text" tabIndex={0} aria-label="复制预览">
                      {text}
                    </pre>
                  )}
                </section>
              </div>
            )}
          </fieldset>
        </div>
        {step === 'preview' && (
          <div className="file-warning">
            <ShieldAlert />
            {warning}
            {items.some((x) => kind(x.note) === 'contexts') &&
              ' 请检查个人信息、内部资料及过期内容。'}
          </div>
        )}
        {error && (
          <p className="file-warning" role="alert">
            {error}
          </p>
        )}
        {!single && !sessionNotes && <TaskError source="combos" />}
        {saved && (
          <div className="task-saved" role="status">
            已保存组合「{saved}」
          </div>
        )}
        <div className="manage-footer">
          <button className="link" disabled={busy} onClick={close}>
            {copied ? '完成' : '取消'}
          </button>
          {copied && (
            <span className="copy-done" role="status">
              已复制
            </span>
          )}
          {!single && !sessionNotes && (
            <button
              className="secondary"
              disabled={busy || !items.length || !combos.list || !!combos.error}
              onClick={() => setSaving(true)}
            >
              保存为组合
            </button>
          )}
          {!single && step !== 'choose' && (
            <button className="secondary" disabled={busy} onClick={back}>
              返回调整
            </button>
          )}
          {step === 'review' && items.some(changed) && (
            <button className="secondary" disabled={busy} onClick={() => run(() => check(false))}>
              重新读取
            </button>
          )}
          {step === 'preview' ? (
            <button className="primary" disabled={busy} onClick={() => run(() => check(true))}>
              <Copy />
              {button}
            </button>
          ) : (
            <button
              className="primary"
              disabled={busy || !items.length || (step === 'review' && needsReview && !error)}
              onClick={() => run(() => check(false))}
            >
              {busy ? '核对中…' : error ? '重试核对' : single ? '预览复制内容' : '预览组合'}
            </button>
          )}
        </div>
      </div>
      {saving && (
        <CombinationEditor
          seed={items.map((x) => x.note)}
          close={() => setSaving(false)}
          done={(name) => {
            setSaving(false)
            setSaved(name)
          }}
        />
      )}
    </Dialog>
  )
}
