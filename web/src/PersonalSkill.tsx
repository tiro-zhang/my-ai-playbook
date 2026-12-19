import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, FolderTree, ScanLine, Upload } from 'lucide-react'
import { destination, inspect, slug } from '../shared/markdown.mjs'
import { api, entryRef, kind, type Note, type Personal } from './model'
import { restorePaper, type Place } from './Navigation'
import type { Actions } from './Dashboard'
import { bytes, FileTree, Warning, type Manifest } from './FileReview'
import { Dialog } from './Reader'
import { readTools, type Settings, type Tool } from './SkillTools'
import type { Scan } from './SkillInventory'

type Tree = Manifest & Personal
type Attachment = { file: string; text?: string; size: number; reason?: string; markdown?: boolean }
type Loaded = Attachment & { version: string; headings: Note['info']['headings'] }
export type PreparedHit = { tree: Tree; file: Loaded; documentVersion: string }
export type PackageNavigation = {
  prepared?: PreparedHit
  place: Place
  openFile: (personal: Personal, file?: string, anchor?: string) => void
  notify: (s: string) => void
  refresh: () => void
}

function pin(tree: Tree): Personal {
  const { path, revision, packageVersion } = tree
  return { path, revision, packageVersion }
}

function loaded(file: Attachment, version: string): Loaded {
  const headings = file.markdown && file.text ? inspect(file.file, file.text).headings : []
  return { ...file, headings, version }
}
export async function prepareHit(
  note: Note,
  hit: { file: string; documentVersion: string },
  signal: AbortSignal,
): Promise<PreparedHit> {
  const ref = entryRef(note)
  const tree = { ...(await api<Tree>('assets/files', ref, signal)), ...ref }
  const { file, documentVersion } = hit
  const data = await api<Attachment>(
    'assets/skill-file',
    { ...pin(tree), file, documentVersion },
    signal,
  )
  if (data.text === undefined || data.file !== file) throw Error('文件已变化')
  return { tree, file: loaded(data, tree.packageVersion), documentVersion }
}

export function usePackage(
  note: Note | undefined,
  { place, openFile, notify, refresh, prepared }: PackageNavigation,
  follow: (href: string) => void,
) {
  const skill = note && kind(note) === 'skills' ? note : undefined
  const [manifest, setManifest] = useState(prepared?.tree)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState('')
  const [opened, setOpened] = useState(prepared?.file)
  const [showTree, setShowTree] = useState(false)
  const [round, setRound] = useState(0)
  const sequence = useRef(0)
  // File reads can outlive filter and view changes on the still-visible list.
  const navigate = useRef(openFile)
  useLayoutEffect(() => {
    navigate.current = openFile
  }, [openFile])
  const tree =
    manifest && manifest.path === skill?.path && manifest.revision === skill.revision
      ? manifest
      : undefined
  const stale =
    !!place.file &&
    !!tree &&
    (place.packageVersion !== tree.packageVersion || place.revision !== tree.revision)
  const file =
    place.file && opened?.file === place.file && opened.version === tree?.packageVersion && !stale
      ? opened
      : undefined

  useEffect(() => {
    if (!skill || prepared) return
    let ignore = false
    const ref = entryRef(skill)
    void api<Tree>('assets/files', ref)
      .then((data) => {
        if (ignore) return
        if (!data.packageVersion) throw Error('请重启本机工作台以读取完整目录')
        setError('')
        setManifest({ ...data, ...ref })
      })
      .catch((e) => {
        if (ignore) return
        setError(e.message)
        setManifest(undefined)
      })
    return () => {
      ignore = true
    }
  }, [skill])

  // History contains positions only. Re-read a restored file against the original package.
  useLayoutEffect(() => {
    setShowTree(false)
    setLoading('')
    return () => {
      sequence.current++
    }
  }, [place, tree?.packageVersion])

  async function read(target: string, anchor?: string, restore = false) {
    if (!tree || !skill) return
    const id = ++sequence.current
    setError('')
    if (target === 'SKILL.md') {
      setLoading('')
      if (anchor && !skill.info.headings.some((h) => h.anchor === anchor))
        return notify('标题不可用 · ' + target + '#' + anchor)
      setShowTree(false)
      notify('')
      openFile(pin(tree), undefined, anchor)
      return
    }
    if (!tree.entries.some((e) => e.type === 'file' && e.path === target)) {
      setLoading('')
      return notify('目标已移走或不可用 · ' + target)
    }
    setLoading(target)
    try {
      const result = await api<Attachment>('assets/skill-file', {
        ...pin(tree),
        file: target,
        documentVersion: restore ? place.documentVersion : undefined,
      })
      if (id !== sequence.current) return
      const data = loaded(result, tree.packageVersion)
      if (anchor && !data.headings.some((h) => h.anchor === anchor))
        return notify('标题不可用 · ' + target + '#' + anchor)
      setOpened(data)
      setShowTree(false)
      if (!restore) {
        notify('')
        navigate.current(pin(tree), target, anchor)
      }
    } catch (e) {
      if (id === sequence.current) setError((e as Error).message)
    } finally {
      if (id === sequence.current) setLoading('')
    }
  }

  useEffect(() => {
    if (place.file && tree && !stale && !file) void read(place.file, place.anchor, true)
  }, [place, tree?.packageVersion, stale])
  useLayoutEffect(() => {
    if (file) restorePaper(place, file.headings)
  }, [place, file])
  function link(href: string) {
    if (!skill) return follow(href)
    const root = skill.path.slice(0, -8)
    const path = destination(root + (place.file || 'SKILL.md'), href)
    if (!path.startsWith(root)) return follow(href)
    if (!tree || stale) return notify('请先重新核对 Skill 目录')
    let anchor
    try {
      anchor = slug(decodeURIComponent(href.split('#').slice(1).join('#')))
    } catch {
      return notify('链接不可用 · ' + href)
    }
    void read(path.slice(root.length), anchor)
  }
  function cancelTree() {
    sequence.current++
    setLoading('')
    setShowTree(false)
  }
  function reload() {
    cancelTree()
    setError('')
    if (tree && place.file) openFile(pin(tree))
    refresh()
  }
  return {
    tree,
    file,
    link,
    read,
    showTree,
    setShowTree,
    cancelTree,
    reload,
    loading,
    stale,
    error,
    round,
    finished: () => setRound((n) => n + 1),
  }
}

function ToolCheck({ tree, round }: { tree?: Tree; round: number }) {
  const [settings, setSettings] = useState<Settings>()
  const [selected, setSelected] = useState<string[]>([])
  const [result, setResult] = useState<{ scan: Scan; version: string; round: number }>()
  const scan =
    tree && result?.version === tree.packageVersion && result.round === round
      ? result.scan
      : undefined
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [changedScope, setChangedScope] = useState(false)
  const expired = changedScope
    ? '范围已变化，请重新检查'
    : result && !scan
      ? result.round !== round
        ? '同步结果已更新，请重新检查'
        : '个人包已更新，请重新检查'
      : ''
  async function tools() {
    setError('')
    try {
      const next = await readTools()
      setSettings(next)
      setSelected((prev) =>
        prev.filter((id) => next.tools.some((t) => t.id === id && t.active && t.enabled)),
      )
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const available = settings?.tools.filter((t) => t.enabled && t.active) || []
  async function check() {
    if (!tree || !settings || busy || !selected.length) return
    setBusy(true)
    setError('')
    setResult(undefined)
    try {
      const data = await api<Scan>('skill-sync/scan', {
        direction: 'import',
        inventory: true,
        sources: selected,
        personal: pin(tree),
        revision: settings.revision,
      })
      setResult({ scan: data, version: tree.packageVersion, round })
      setChangedScope(false)
    } catch (e) {
      await tools()
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function status(tool: Tool) {
    if (!scan || !selected.includes(tool.id)) return '未检查'
    const issue = scan.errors.find((e) => e.root === tool.id)
    if (issue) return issue.error === '目录不存在' ? issue.error : '检查失败 · ' + issue.error
    const item = scan.items.find((i) => i.root === tool.id || i.aliases?.includes(tool.id))
    if (!item) return '未找到'
    if (item.error) return '检查失败 · ' + item.error
    const aliases = [item.root, ...(item.aliases || [])]
    const shared =
      aliases.length > 1
        ? ' · 共享位置 · ' +
          available
            .filter((t) => aliases.includes(t.id))
            .map((t) => t.label)
            .join('、')
        : ''
    return (item.status === 'same' ? '一致' : '有差异') + shared
  }
  return (
    <div className="tool-check">
      <button
        className="link"
        disabled={!tree}
        aria-expanded={!!tree && open}
        onClick={() => {
          if (!open && !settings) void tools()
          setOpen(!open)
        }}
      >
        <ScanLine />
        核对工具副本
      </button>
      {tree && expired && (
        <small className="check-expired" role="status">
          {expired}
        </small>
      )}
      {tree && open && (
        <div className="tool-choices">
          <p>仅比较所选工具的同名包，加载情况请在工具中核对。</p>
          {available.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                disabled={busy}
                aria-label={'核对 ' + t.label}
                checked={selected.includes(t.id)}
                onChange={() => {
                  setSelected(
                    selected.includes(t.id)
                      ? selected.filter((x) => x !== t.id)
                      : [...selected, t.id],
                  )
                  if (result) setChangedScope(true)
                  setError('')
                  setResult(undefined)
                }}
              />
              <span>{t.label}</span>
              <small>{status(t)}</small>
            </label>
          ))}
          {error && <Warning>{error}</Warning>}
          {settings && !available.length && <p>请在「管理工具」中启用要检查的工具。</p>}
          <div className="check-run">
            <button
              className="secondary"
              disabled={busy || !selected.length}
              onClick={() => void check()}
            >
              {busy ? '正在核对…' : scan ? '重新检查' : '开始检查'}
            </button>
            <small role="status">
              {scan
                ? '检查于 ' + new Date(scan.scannedAt).toLocaleString()
                : '未检查，选择工具后可重新检查'}
            </small>
          </div>
        </div>
      )}
    </div>
  )
}

type PackageProps = { reader: ReturnType<typeof usePackage>; place: Place }

export function PackageBar({
  reader,
  place,
  actions,
  back,
}: PackageProps & { actions: Actions; back?: () => void }) {
  const { tree, stale, error } = reader
  const path = place.file || 'SKILL.md'
  const name = path.split('/').at(-1)!
  return (
    <div className="package-bar" role="group" aria-label="当前文件与整包操作">
      {place.file && (
        <button className="link" aria-label="返回上一级" onClick={back || reader.reload}>
          <ArrowLeft />
          上一级
        </button>
      )}
      <span className="package-file" title={path}>
        <span>{path.slice(0, -name.length)}</span>
        <b>{name}</b>
      </span>
      <button
        className="link"
        aria-label="查看完整目录"
        aria-haspopup="dialog"
        disabled={!tree || stale}
        onClick={() => reader.setShowTree(true)}
      >
        <FolderTree />
        <span>
          <span>查看完整</span>目录
        </span>
      </button>
      <button
        className="secondary"
        aria-haspopup="dialog"
        disabled={!tree || stale || !!error}
        onClick={() =>
          tree &&
          actions.manage({ mode: 'personal', personal: pin(tree), finished: reader.finished })
        }
      >
        <Upload />
        同步此 Skill
      </button>
    </div>
  )
}

export function PackagePanel({
  reader,
  place,
  note,
  retrySearch,
}: PackageProps & { note: Note; retrySearch?: () => void }) {
  const { tree, stale, loading, error, round } = reader
  const alert = stale
    ? retrySearch
      ? '文档版本已变化，请重新检索。'
      : 'Skill 版本已变化，请返回入口重新核对。'
    : error
  const notice = (
    <>
      {alert && (
        <Warning>
          {alert}{' '}
          <button className="link" onClick={retrySearch || reader.reload}>
            {retrySearch ? '返回并重新检索' : '重新核对'}
          </button>
        </Warning>
      )}
      {loading && (
        <p className="file-loading" role="status">
          正在读取 {loading}…
        </p>
      )}
    </>
  )
  return (
    <div className="package-panel">
      <div className="package-info">
        <b>{note.path.split('/')[1]}</b>
        <small>
          {tree
            ? tree.count + ' 个文件 · ' + bytes(tree.size)
            : error
              ? '目录不可用'
              : '正在核对目录…'}
        </small>
      </div>
      {!place.file && note.info.description && note.info.description !== '未填写' && (
        <p>{note.info.description}</p>
      )}
      {/* Keep the toolbar in flow while loading so the browser cannot move a restored paragraph. */}
      {!stale && !error && <ToolCheck round={round} tree={tree} />}
      {(!reader.showTree || !tree || stale) && notice}
      {reader.showTree && tree && !stale && (
        <Dialog close={reader.cancelTree}>
          <h2>Skill 目录</h2>
          <p className="help">{note.path.slice(0, -8)} · 选择文件只读预览</p>
          {notice}
          <FileTree
            entries={tree.entries}
            select={(file) => void reader.read(file)}
            current={place.file || 'SKILL.md'}
          />
        </Dialog>
      )}
    </div>
  )
}
