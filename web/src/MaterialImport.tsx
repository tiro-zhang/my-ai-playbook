import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileInput, FileSearch, FileText, X } from 'lucide-react'
import { api, types } from './model'
import { Dialog } from './Reader'
import { bytes } from './FileReview'
import { useMaterialTask } from './useMaterialTask'
import {
  byteLimit,
  configName,
  decodeMarkdown,
  groups,
  nameIssue,
  ruleSources,
  textIssue,
  type Material,
} from '../shared/materials.mjs'

type Item = {
  id: string
  name: string
  type: Material
  group: string
  body: string
  source?: string
}
type Candidate = {
  id: string
  label: string
  file: string
  size?: number
  status: string
  error?: string
}
type Scan = { scan: string; candidates: Candidate[] }
type Read = { body: string; source: string }
type Preview = {
  token?: string
  items: { id: string; path: string; content?: string; error?: string }[]
}
type Result = { id: string; path: string; error?: string; status: string }
type Step = 'select' | 'edit' | 'review' | 'results'
const service = <T,>(action: string, payload: unknown) =>
  api<T>('material-import/' + action, payload)
const cancel = (token?: string) => {
  if (token) void service('cancel', { token }).catch(() => {})
}
const messages = {
  select: '选择来源',
  edit: '编辑与脱敏',
  review: '确认保存内容',
  results: '导入结果',
}
const policy = '只保存你核对过的文字。正式资产可能纳入 Git，请先移除个人信息、密钥和内部资料。'
const pathFor = (x: Item) => [x.type, x.group, (x.name || '〈名称〉') + '.md'].join('/')
const invalid = (x: Item) => nameIssue(x.name) || textIssue(x.body)
const normalizeEdit = (original: string, next: string) =>
  original.includes('\r\n') && !/(^|[^\r])\n/.test(original) ? next.replaceAll('\n', '\r\n') : next

export function MaterialImport({
  scanRules,
  close,
  refresh,
  open,
}: {
  scanRules: boolean
  close: () => void
  refresh: () => Promise<unknown>
  open: (path: string) => void
}) {
  const [step, setStep] = useState<Step>('select')
  const { heading, panel, busy, run, error, setError } = useMaterialTask(step)
  const [sources, setSources] = useState(['project-agents', 'project-claude'])
  const [scan, setScan] = useState<Scan>()
  const [reading, setReading] = useState('')
  const [sample, setSample] = useState<{ id: string; body: string }>()
  const [items, setItems] = useState<Item[]>([])
  const [filenames, setFilenames] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<Preview>()
  const [results, setResults] = useState<Result[]>([])
  const [renew, setRenew] = useState<Read & { id: string }>()
  const [fileErrors, setFileErrors] = useState<string[]>([])
  const tokens = useRef(new Set<string>())
  const picker = useRef<HTMLInputElement>(null)
  const Icon = scanRules ? FileSearch : FileInput
  const failed = results.filter((x) => x.status !== 'created')
  const canPreview = items.length > 0 && items.every((x) => !invalid(x)) && !renew
  useEffect(() => {
    const live = tokens.current
    return () => live.forEach(cancel)
  }, [])
  function release(token?: string) {
    if (token && tokens.current.delete(token)) cancel(token)
  }
  function clearSelection() {
    tokens.current.forEach(cancel)
    tokens.current.clear()
    setItems([])
    setSample(undefined)
    setPreview(undefined)
    setRenew(undefined)
    setScan(undefined)
    setFilenames({})
    setFileErrors([])
    setError('')
  }
  function selectAgain() {
    clearSelection()
    setStep('select')
  }
  function changeSources(id: string) {
    clearSelection()
    setSources(sources.includes(id) ? sources.filter((x) => x !== id) : [...sources, id])
  }
  async function discover(ids: string[]) {
    const found = await service<Scan>('scan', { sources: ids })
    tokens.current.add(found.scan)
    return found
  }
  async function scanNow() {
    clearSelection()
    setScan(await discover(sources))
  }
  async function read(scan: string, id: string) {
    const data = await service<Read>('read', { scan, id })
    tokens.current.add(data.source)
    return data
  }
  async function show(id: string) {
    if (sample?.id === id) {
      setSample(undefined)
      return
    }
    setSample(undefined)
    const data = await read(scan!.scan, id)
    release(data.source)
    setSample({ id, body: data.body })
  }
  async function toggle(id: string) {
    if (items.some((x) => x.id === id)) {
      remove(id)
      return
    }
    setReading(id)
    const readItem = await read(scan!.scan, id).finally(() => setReading(''))
    setItems([
      ...items,
      {
        id,
        name: ruleSources[id].title,
        type: 'rules',
        group: id.startsWith('project-') ? '项目' : '全局',
        ...readItem,
      },
    ])
  }
  async function readAgain(id: string) {
    const found = await discover([id])
    const issue = found.candidates[0].error
    if (issue) throw Error(issue)
    const next = await read(found.scan, id)
    setRenew({ id, ...next })
  }
  async function selectFiles(files: File[]) {
    if (!files.length) return
    const selected: Item[] = []
    const errors: string[] = []
    const names: Record<string, string> = {}
    for (const file of files) {
      try {
        if (!/\.md$/i.test(file.name)) throw Error('请选择 .md 格式的 Markdown 文件')
        if (file.size > byteLimit) throw Error('单份文件超过 4 MiB，请缩减正文')
        const body = decodeMarkdown(await file.arrayBuffer())
        const id = crypto.randomUUID()
        const config = configName.test(file.name)
        const name = config ? '项目协作规则' : file.name.slice(0, -3)
        selected.push({ id, name, body, group: '项目', type: config ? 'rules' : 'contexts' })
        names[id] = file.name
      } catch (e) {
        errors.push(file.name + ' · ' + (e instanceof Error ? e.message : '文件不可读'))
      }
    }
    setFileErrors(errors)
    setItems([...items, ...selected])
    setFilenames({ ...filenames, ...names })
    if (selected.length) setStep('edit')
  }
  function modify(id: string, patch: Partial<Item>) {
    setItems(items.map((x) => (x.id === id ? { ...x, ...patch } : x)))
    setError('')
  }
  function remove(id: string) {
    release(items.find((x) => x.id === id)?.source)
    release(preview?.token)
    if (renew?.id === id) {
      release(renew.source)
      setRenew(undefined)
    }
    setPreview(undefined)
    setItems(items.filter((x) => x.id !== id))
    if (step === 'review') setStep('edit')
    setError('')
  }
  async function review() {
    if (!canPreview) return
    if (
      new TextEncoder().encode(JSON.stringify({ token: 'x'.repeat(36), items })).length > byteLimit
    )
      throw Error('请求超过 4 MiB，请缩减正文或分批导入。')
    const plan = await service<Preview>('preview', { items })
    if (plan.token) tokens.current.add(plan.token)
    setPreview(plan)
    setStep('review')
  }
  function edit() {
    release(preview?.token)
    setPreview(undefined)
    setSample(undefined)
    setStep('edit')
    setError('')
  }
  async function commit() {
    if (!preview?.token) return
    const { results } = await service<{ results: Result[] }>('commit', {
      token: preview.token,
      items,
    })
    tokens.current.delete(preview.token)
    const created = new Set(results.filter((x) => x.status === 'created').map((x) => x.id))
    for (const x of items) if (created.has(x.id)) release(x.source)
    setItems(items.filter((x) => !created.has(x.id)))
    setResults(results)
    setPreview(undefined)
    setStep('results')
    if (created.size) await refresh()
  }
  const fileButton = (
    <button
      className={step === 'select' ? 'primary' : 'link'}
      onClick={() => picker.current?.click()}
    >
      <FileInput />
      {step === 'select' ? '选择 Markdown 文件' : '继续添加文件'}
    </button>
  )
  return (
    <Dialog wide busy={busy} close={close}>
      <div className="manage-panel material-panel">
        <div className="manage-header">
          <span className="manage-icon">
            <Icon />
          </span>
          <div>
            <h2 ref={heading} data-first tabIndex={-1}>
              {scanRules ? '扫描本机规则' : '导入 Markdown'}
            </h2>
            <p>{messages[step]} · 只新增库内副本，不改写原文件或启用规则</p>
          </div>
        </div>
        <div ref={panel} className="manage-body">
          <fieldset className="material-fields" disabled={busy}>
            {!scanRules && (
              <input
                type="file"
                hidden
                ref={picker}
                aria-label="选择 Markdown 文件"
                multiple
                accept=".md,text/markdown"
                onChange={(e) => {
                  const files = Array.from(e.target.files || [])
                  e.target.value = ''
                  if (files.length) void run(() => selectFiles(files))
                }}
              />
            )}
            {step === 'select' &&
              (scanRules ? (
                <>
                  <h3>选择扫描位置</h3>
                  <div className="source-options">
                    {Object.entries(ruleSources).map(([id, { file, label }]) => (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked={sources.includes(id)}
                          onChange={() => changeSources(id)}
                        />
                        <span>
                          {label}
                          <b>{file}</b>
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="material-line">
                    <small>只检查勾选的文件，不搜索其他目录。</small>
                    <button
                      className="secondary"
                      disabled={!sources.length}
                      onClick={() => run(scanNow)}
                    >
                      <FileSearch />
                      {scan ? '重新扫描' : '开始扫描'}
                    </button>
                  </div>
                  {scan && (
                    <div className="rule-results">
                      <h3>
                        候选规则 <small>勾选后可以修改副本</small>
                      </h3>
                      {scan.candidates.map(({ id, label, file, status, size, error }) => (
                        <div key={id}>
                          <div className="material-line">
                            <label>
                              <input
                                type="checkbox"
                                aria-label={'收录 ' + label + ' ' + file}
                                checked={reading === id || items.some((x) => x.id === id)}
                                disabled={status !== 'ready'}
                                onChange={() => run(() => toggle(id))}
                              />
                              <span>
                                <b>{file}</b>
                                <small>
                                  {label} ·{' '}
                                  {reading === id ? '正在读取…' : error || '可读 · ' + bytes(size!)}
                                </small>
                              </span>
                            </label>
                            {status === 'ready' && (
                              <button className="link" onClick={() => run(() => show(id))}>
                                {sample?.id === id ? '收起原文' : '查看原文'}
                              </button>
                            )}
                          </div>
                          {sample?.id === id && <pre className="material-text">{sample.body}</pre>}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="file-choice">
                  <FileText />
                  <h3>选择一份或多份本地文档</h3>
                  <p>UTF-8 编码的 .md 文件，每份最多 4 MiB。</p>
                  {fileButton}
                </div>
              ))}
            {step === 'edit' && (
              <>
                {items.map((item) => {
                  const { id, source, type, name, group, body } = item
                  const issue = invalid(item)
                  return (
                    <section className="material-item" key={id}>
                      <div className="material-line">
                        <strong>
                          {source
                            ? ruleSources[id].label + ' · ' + ruleSources[id].file
                            : filenames[id]}
                        </strong>
                        <button className="link" onClick={() => remove(id)}>
                          <X />
                          移除
                        </button>
                      </div>
                      <div className="import-fields">
                        <label>
                          名称
                          <input
                            autoComplete="off"
                            aria-label="名称"
                            value={name}
                            onChange={(e) => modify(id, { name: e.target.value })}
                          />
                        </label>
                        <label>
                          类型
                          <select
                            aria-label="类型"
                            disabled={!!source}
                            value={type}
                            onChange={(e) => {
                              const type = e.target.value as Material
                              modify(id, {
                                type,
                                group: groups[type].includes(group) ? group : '项目',
                              })
                            }}
                          >
                            <option value="rules">Agent 规则</option>
                            <option value="contexts">上下文</option>
                          </select>
                        </label>
                        <label>
                          分类
                          <select
                            aria-label="分类"
                            value={group}
                            onChange={(e) => modify(id, { group: e.target.value })}
                          >
                            {groups[type].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <small>{pathFor(item)}</small>
                      <label>
                        拟保存正文
                        <textarea
                          aria-label="拟保存正文"
                          spellCheck={false}
                          autoComplete="off"
                          rows={8}
                          value={body}
                          onChange={(e) =>
                            modify(id, { body: normalizeEdit(body, e.target.value) })
                          }
                        />
                      </label>
                      {issue && <p role="alert">{issue}</p>}
                      {source && (
                        <button
                          className="link"
                          disabled={!!renew}
                          onClick={() => run(() => readAgain(id))}
                        >
                          重新读取来源
                        </button>
                      )}
                      {renew?.id === id && (
                        <div className="renew-box">
                          <strong>最新来源 · 请核对与上方修改的差异</strong>
                          <pre className="material-text">{renew.body}</pre>
                          <div className="material-line">
                            <button
                              className="link"
                              onClick={() => {
                                release(renew.source)
                                setRenew(undefined)
                              }}
                            >
                              取消重读
                            </button>
                            <button
                              className="secondary"
                              onClick={() => {
                                release(source)
                                modify(id, { source: renew.source })
                                setRenew(undefined)
                              }}
                            >
                              保留脱敏修改
                            </button>
                            <button
                              className="secondary"
                              onClick={() => {
                                release(source)
                                modify(id, { body: renew.body, source: renew.source })
                                setRenew(undefined)
                              }}
                            >
                              用新原文替换
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  )
                })}
                {!items.length && <p>没有待导入的材料，请重新选择。</p>}
                {!scanRules && fileButton}
              </>
            )}
            {step === 'review' &&
              preview?.items.map(({ id, path, content, error }, i) => (
                <section key={id} className="material-item">
                  <div className="material-line">
                    <strong>
                      {types[items[i].type].name} · {items[i].group} · {items[i].name}
                    </strong>
                    <button className="link" onClick={() => remove(id)}>
                      <X />
                      移除
                    </button>
                  </div>
                  <small>{path}</small>
                  {error ? (
                    <p role="alert">{error}</p>
                  ) : (
                    <pre className="material-text">{content}</pre>
                  )}
                </section>
              ))}
            {step === 'results' &&
              results.map((result) => (
                <section key={result.id} className="material-item">
                  <div className="material-line">
                    <strong>
                      {result.status === 'created'
                        ? '已收录'
                        : result.status === 'conflict'
                          ? '冲突'
                          : '失败'}{' '}
                      · {result.path}
                    </strong>
                    {result.status === 'created' && (
                      <button className="link" onClick={() => open(result.path)}>
                        <CheckCircle2 />
                        打开资产
                      </button>
                    )}
                  </div>
                  {result.error && <p role="alert">{result.error}</p>}
                </section>
              ))}
            {(step === 'select' || step === 'edit') &&
              fileErrors.map((msg, i) => (
                <p role="alert" key={i}>
                  {msg}
                </p>
              ))}
            {step !== 'results' && (
              <p className="manage-sub">
                仅导入文字，不读取附件或执行指令。图片和相对链接在新位置可能失效。
              </p>
            )}
          </fieldset>
        </div>
        {(step === 'edit' || step === 'review') && (
          <div className="file-warning">
            <AlertTriangle />
            {policy}
          </div>
        )}
        {error && (
          <p role="alert" className="file-warning">
            {error}
          </p>
        )}
        <div className="manage-footer">
          {step === 'results' ? (
            <>
              <small role="status">
                成功 {results.length - failed.length} 项 · 待处理 {failed.length} 项
              </small>
              {!!failed.length && (
                <button className="secondary" onClick={edit} disabled={busy}>
                  重新核对失败项
                </button>
              )}
              <button className="primary" onClick={close} disabled={busy}>
                完成
              </button>
            </>
          ) : (
            <>
              <button className="link" onClick={close} disabled={busy}>
                取消
              </button>
              {step === 'select' && scanRules && (
                <button className="primary" disabled={busy || !items.length} onClick={edit}>
                  核对所选（{items.length}）
                </button>
              )}
              {step === 'edit' && (
                <>
                  {scanRules && (
                    <button className="secondary" disabled={busy} onClick={selectAgain}>
                      重新选择
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={busy || !canPreview}
                    onClick={() => run(review)}
                  >
                    预览入库（{items.length}）
                  </button>
                </>
              )}
              {step === 'review' && (
                <>
                  <button className="secondary" disabled={busy} onClick={edit}>
                    返回修改
                  </button>
                  <button
                    className="primary"
                    disabled={busy || !preview?.token}
                    onClick={() => run(commit)}
                  >
                    确认导入（{items.length}）
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
