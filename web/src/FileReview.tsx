import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  File,
  FileCode2,
  Folder,
  FolderTree,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react'
import { api } from './model'

export type FileEntry = {
  path: string
  type: 'file' | 'dir'
  size: number
  hash?: string
  exec: number
}
export type Manifest = { entries: FileEntry[]; size: number; count: number }
export type Outcome = {
  path?: string
  revision?: string
  targets?: string[]
  id: string
  name: string
  status: string
  error?: string
  warning?: string
  checked?: boolean
  detail?: string
}
export type PanelProps = { close: () => void; refresh: () => Promise<unknown> }

export function bytes(n: number) {
  if (n < 1024) return n + ' B'
  if (n < 1024 ** 2) return (n / 1024).toFixed(1) + ' KiB'
  return (n / 1024 ** 2).toFixed(1) + ' MiB'
}

export function FileTree({
  entries,
  select,
  current,
}: {
  entries: FileEntry[]
  select?: (path: string) => void
  current?: string
}) {
  return (
    <ul className="file-tree">
      {entries.map((f) => {
        const Icon = f.type === 'dir' ? Folder : f.exec ? FileCode2 : File
        const path = f.path.split('/')
        const name = (
          <span title={f.path}>
            <span className="file-prefix">
              {path.slice(0, -1).join('/')}
              {path.length > 1 ? '/' : ''}
            </span>
            {path.at(-1)}
            {f.type === 'dir' ? '/' : ''}
          </span>
        )
        return (
          <li key={f.path} style={{ paddingInlineStart: Math.min(path.length - 1, 6) * 13 }}>
            <Icon />
            {select && f.type === 'file' ? (
              <button
                className="link"
                aria-current={f.path === current ? 'page' : undefined}
                aria-label={f.path}
                onClick={() => select(f.path)}
              >
                {name}
              </button>
            ) : (
              name
            )}
            {!!f.exec && <b>可执行</b>}
            {f.type === 'file' && <small>{bytes(f.size)}</small>}
          </li>
        )
      })}
    </ul>
  )
}

export function Files({ data, open = false }: { data: Manifest; open?: boolean }) {
  return (
    <details className="file-list" open={open}>
      <summary>
        <ChevronRight />
        <FolderTree />
        {data.count} 个文件 · {bytes(data.size)}
      </summary>
      <FileTree entries={data.entries} />
    </details>
  )
}

export function Warning({ children }: { children: ReactNode }) {
  return (
    <div className="file-warning" role="alert">
      <AlertTriangle />
      <div>{children}</div>
    </div>
  )
}

const outcomes: Record<string, string> = {
  installed: '已安装',
  manual: '待手动安装',
  created: '已新增',
  updated: '已覆盖',
  skipped: '已跳过',
  blocked: '受阻',
  trashed: '已移入回收站',
  restored: '已恢复',
  purged: '已彻底删除',
  failed: '失败',
  conflict: '需重新核对',
}
export function Results({
  items,
  retry,
  busy,
}: {
  items: Outcome[]
  retry: (ids: string[]) => void
  busy: boolean
}) {
  const failed = items.filter((item) => item.error)
  return (
    <>
      <div className="outcome-list" role="status">
        {items.map((item) => (
          <div className={item.error ? 'problem' : ''} key={item.id}>
            {item.error || item.status === 'manual' || item.status === 'blocked' ? (
              <AlertTriangle />
            ) : (
              <CheckCircle2 />
            )}
            <div>
              <strong>{item.name}</strong>
              {item.error && <p>{item.error}</p>}
              {item.detail && <p>{item.detail}</p>}
              {item.checked && <p>写后复核 · 两端内容一致</p>}
              {item.warning && <Warning>{item.warning}</Warning>}
            </div>
            <b>{outcomes[item.status]}</b>
          </div>
        ))}
      </div>
      {!!failed.length && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => retry(failed.map((it) => it.id))}
        >
          <RotateCcw />
          重新核对失败项（{failed.length}）
        </button>
      )}
    </>
  )
}

type Preview<T> = { token: string; items: T[] }
export function usePlan<T>(
  channel:
    | 'plugins'
    | 'plugins/extract'
    | 'plugins/install'
    | 'classification'
    | 'skill-sync'
    | 'assets'
    | 'skill-collection'
    | 'skill-collection/use',
  refresh: PanelProps['refresh'],
) {
  const [plan, setPlan] = useState<Preview<T>>()
  const [results, setResults] = useState<Outcome[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const token = useRef('')
  const pending = useRef(false)
  const mounted = useRef(true)
  function revoke(id: string) {
    if (id) void api(channel + '/cancel', { token: id }).catch(() => {})
  }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      revoke(token.current)
    }
  }, [])
  async function run(job: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function reset() {
    revoke(token.current)
    token.current = ''
    setPlan(undefined)
    setResults(undefined)
    setError('')
  }
  function preview(payload: Record<string, unknown>) {
    return run(async () => {
      const previous = token.current
      try {
        const p = await api<Preview<T>>(channel + '/preview', {
          ...payload,
          previous: previous || undefined,
        })
        if (!mounted.current) {
          revoke(p.token)
          return
        }
        token.current = p.token
        setPlan(p)
        setResults(undefined)
      } catch (e) {
        revoke(previous)
        token.current = ''
        setPlan(undefined)
        throw e
      }
    })
  }
  function commit() {
    if (!token.current) return
    return run(async () => {
      const id = token.current
      token.current = ''
      try {
        const response = await api<{ results: Outcome[] }>(channel + '/commit', { token: id })
        setResults(response.results)
      } catch (e) {
        if (channel !== 'skill-sync' || (e instanceof Error && 'status' in e)) throw e
        throw new Error('无法确认写入结果，请重新检查两端，勿重复提交。')
      } finally {
        setPlan(undefined)
        await refresh()
      }
    })
  }
  return { plan, results, busy, error, run, reset, preview, commit }
}
