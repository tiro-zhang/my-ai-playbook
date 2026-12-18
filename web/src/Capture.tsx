import { useRef, useState, type ClipboardEvent } from 'react'
import { CornerDownLeft, Expand, FilePenLine, Sparkles } from 'lucide-react'
import { api, formatDay, type Data } from './model'
import { stage, useDraft, type Fields, type Stored } from './useDraft'
import { Preview } from './Reader'
import { IconButton } from '../ui/common'

const empty: Fields = { name: '', category: 'inbox', text: '', folder: '', slug: '' }
function titleOf(text: string) {
  const first = text
    .replace(/!\[图片\]\(draft-image\/[^)]+\)/g, '')
    .trim()
    .replace(/^#+\s*/, '')
    .split(/[。！？\r\n]/)[0]
  return (
    Array.from(
      first
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
        .trim()
        .replace(/^\.+/, ''),
    )
      .slice(0, 30)
      .join('')
      .trim() || '随手记'
  )
}

export function useCapture({
  load,
  edit,
  handoff,
  notify,
}: {
  load: () => Promise<Data | undefined>
  edit: (stored?: Stored) => void
  handoff: (note: Data['notes'][number]) => void
  notify: (message: string) => void
}) {
  const draft = useDraft(empty)
  const { fields, change, persist, ref, detach } = draft
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  async function run(task: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function update(text: string) {
    setError('')
    change({ name: titleOf(text), text })
  }
  function expand() {
    if (!draft.pending && !ref) return edit()
    void run(async () => {
      const current = await persist()
      edit({ ...current, fields })
      detach()
    })
  }
  function discard() {
    if (!confirm('确认放弃这条随手记草稿及其暂存图片？')) return
    void run(async () => {
      await draft.discard()
      detach()
      await load()
      notify('已放弃这条随手记草稿')
    })
  }
  function save(organize = false) {
    if (!fields.text.trim()) return
    void run(async () => {
      const current = await persist()
      // Do not expose an unreviewed sentence in a filename or a Codex request.
      const path = 'inbox/随手记-' + formatDay(Date.now()) + '-' + current.id.slice(0, 8) + '.md'
      const content = '# ' + fields.name + '\n\n' + fields.text
      const result = await api<{ path: string; warning?: string }>('save', {
        path,
        content,
        draft: current,
      })
      detach()
      const data = await load()
      const entry = data?.notes.find((n) => n.path === result.path)
      if (organize && entry) handoff(entry)
      notify(result.warning || (data ? '已存入收件箱' : '已保存，重新连接后可从收件箱继续'))
    })
  }
  function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const file = e.clipboardData.files[0]
    if (!file) return
    e.preventDefault()
    const el = e.currentTarget
    const { selectionStart: a, selectionEnd: b, value } = el
    void run(async () => {
      const link = await stage(file, persist)
      update(value.slice(0, a) + link + value.slice(b))
      requestAnimationFrame(() => {
        el.focus()
        el.setSelectionRange(a + link.length, a + link.length)
      })
    })
  }
  return { draft, busy, error, expand, update, save, paste, discard }
}
export type CaptureState = ReturnType<typeof useCapture>
export function Capture({ state: s }: { state: CaptureState }) {
  const { draft, busy } = s
  const text = draft.fields.text,
    ready = !!text.trim()
  return (
    <section className="jot">
      <svg
        className="clip"
        aria-hidden="true"
        viewBox="0 0 50 66"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      >
        <path d="M42 26 28 52c-9 15-28 4-20-11L26 9C33-3 48 4 42 16L25 46c-4 8-13 3-9-4l13-24" />
      </svg>
      <div className="flex jot-title">
        <FilePenLine />
        <h2>随手记</h2>
        <IconButton label="展开快速记录" onClick={s.expand} disabled={busy}>
          <Expand />
        </IconButton>
        {(draft.pending || draft.ref) && <small role="status">{draft.status}</small>}
      </div>
      <textarea
        aria-label="随手记内容"
        value={text}
        readOnly={busy}
        placeholder="刚刚试出了什么好用的方法？"
        onChange={(e) => s.update(e.target.value)}
        onPaste={s.paste}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            s.save()
          }
        }}
      />
      {draft.ref && text.includes('draft-image/') && (
        <div className="thumbs">
          <Preview path="inbox/随手记.md" content={text} draft={draft.ref.id} />
        </div>
      )}
      {(s.error || draft.failure) && <p role="alert">{s.error || draft.failure}</p>}
      <div className="jot-actions">
        {ready ? (
          <button disabled={busy} onClick={() => s.save(true)} title="先存入收件箱，再预览整理请求">
            <Sparkles />
            存入并交给 Codex
          </button>
        ) : (
          <span className="hint">⌘ + Enter 保存</span>
        )}
        <button disabled={!ready || busy} onClick={() => s.save()}>
          存入收件箱
          <CornerDownLeft />
        </button>
      </div>
      {(draft.pending || draft.ref) && (
        <small className="jot-help">
          <span>草稿在本机明文暂存，请先脱敏。</span>
          <button type="button" disabled={busy} onClick={s.discard}>
            放弃草稿
          </button>
        </small>
      )}
    </section>
  )
}
