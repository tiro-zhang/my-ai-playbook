import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { ArrowRight, Tags, X } from 'lucide-react'
import { sceneLabel, facetValue, parseValues } from '../shared/scenes.mjs'
import { api, entryRef, type Data, type EntryRef } from './model'
import { useScenes } from './Scenes'
import { usePlan, Warning, type PanelProps } from './FileReview'
import { Dialog } from './Reader'

const fields = ['scenes', 'tags'] as const
const actions = ['add', 'remove'] as const
const status: Record<string, string> = {
  ready: '可更新',
  unchanged: '无变化',
  blocked: '受阻',
  conflict: '需重新核对',
  failed: '失败',
  updated: '已更新',
  uncertain: '需核对磁盘',
}
type Values = Record<(typeof fields)[number], string[]>
type Change = { path: string; before?: Values; after?: Values; status: string; error?: string }
function describe(values: Values, field: keyof Values) {
  return (
    (field === 'scenes' ? values.scenes.map(sceneLabel) : values.tags).map(facetValue).join('、') ||
    '无'
  )
}

export function Classification({
  items,
  close,
  refresh,
  imported = false,
  hidden = [],
  scene,
  changeItems,
  done,
}: PanelProps & {
  items: EntryRef[]
  imported?: boolean
  hidden?: string[]
  scene?: string
  changeItems?: (items: EntryRef[]) => void
  done?: (action: 'continue' | 'view' | 'finish', scene?: string) => void
}) {
  const { names } = useScenes()
  const [selected, setSelected] = useState(imported ? [] : items)
  const [latest, setLatest] = useState<Map<string, string>>()
  const [omitted, setOmitted] = useState<string[]>([])
  const [input, setInput] = useState({
    add: { scenes: scene ? facetValue(scene) : '', tags: '' },
    remove: { scenes: '', tags: '' },
  })
  const { plan, results, busy, error, run, reset, preview, commit } = usePlan<Change>(
    'classification',
    refresh,
  )
  const count = plan?.items.filter((row) => row.status === 'ready').length || 0
  const failed = results?.filter((r) => ['blocked', 'failed', 'conflict'].includes(r.status)) || []
  const title = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const updated = results?.filter((r) => r.status === 'updated').length || 0
  const hiddenCount = selected.filter((item) => hidden.includes(item.path)).length
  function dismiss() {
    if (results && done) done('finish')
    else close()
  }
  const step = results ? '分类结果' : plan ? '核对分类' : '设置分类'
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0)
    title.current?.focus({ preventScroll: true })
  }, [step])
  async function checkVersions(refs: EntryRef[], retry = false) {
    const data = await api<Data>('library')
    const byPath = new Map(data.notes.map((n) => [n.path, n]))
    const current: EntryRef[] = [],
      missing: string[] = []
    for (const ref of refs) {
      const note = byPath.get(ref.path)
      if (note && (retry || note.revision === ref.revision)) current.push(entryRef(note))
      else missing.push(ref.path)
    }
    reset()
    setSelected(current)
    if (retry) setLatest(new Map(current.map(({ path }) => [path, byPath.get(path)!.content])))
    changeItems?.(current)
    setOmitted(missing)
  }
  useEffect(() => {
    if (imported) void run(() => checkVersions(items))
  }, [])
  const values = (side: keyof typeof input) => ({
    scenes: parseValues(input[side].scenes),
    tags: parseValues(input[side].tags),
  })
  const add = values('add'),
    remove = values('remove')
  const conflict = fields.some((field) =>
    add[field].some((name) => remove[field].some((x) => x.toLowerCase() === name.toLowerCase())),
  )
  const any = fields.some((field) => add[field].length || remove[field].length)
  return (
    <Dialog close={dismiss} busy={busy} wide>
      <div className="manage-panel classification">
        <header className="manage-header">
          <div className="manage-icon">
            <Tags />
          </div>
          <div>
            <h2 tabIndex={-1} ref={title}>
              {step}
            </h2>
            <p>
              {hiddenCount > 0 && !results && <>含 {hiddenCount} 项已隐藏的资产。 </>}
              {results
                ? '已更新 ' + updated + ' 项。' + (failed.length ? '未完成项可单独核对。' : '')
                : plan
                  ? '仅更新有变化的入口文件，保留原文、其他分类和包内资源。'
                  : scene
                    ? '仅添加当前场景，未勾选的资产保留原归属。'
                    : '只增减指定的场景和标签。多个值用逗号分隔，名称含逗号时请用英文双引号包住。'}
            </p>
          </div>
        </header>
        <div className="manage-body" ref={body} key={step}>
          {!!omitted.length && (
            <Warning>
              以下资产已变化或移走，本次未选入。请回到资产库重新核对。
              <br />
              {omitted.join('、')}
            </Warning>
          )}
          {error && <Warning>{error}</Warning>}
          {results ? (
            results.map((row) => (
              <div key={row.id} className="classification-row">
                <div>
                  <strong>{row.id}</strong>
                  <b>{status[row.status]}</b>
                </div>
                {row.error && <Warning>{row.error}</Warning>}
              </div>
            ))
          ) : plan ? (
            plan.items.map((row) => (
              <div className="classification-row" key={row.path}>
                <div>
                  <strong>
                    {row.path}
                    {hidden.includes(row.path) && (
                      <small className="hidden-selection">已隐藏</small>
                    )}
                  </strong>
                  <b>{status[row.status]}</b>
                </div>
                {row.error && <Warning>{row.error}</Warning>}
                {row.before &&
                  row.after &&
                  fields.map((field) => (
                    <div className="classification-change" key={field}>
                      <small>{field === 'tags' ? '标签' : '场景'}</small>
                      <span>{describe(row.before!, field)}</span>
                      <ArrowRight aria-label="改为" />
                      <span>{describe(row.after!, field)}</span>
                    </div>
                  ))}
              </div>
            ))
          ) : (
            <>
              <h3>已选 {selected.length} 项</h3>
              <div className="classification-picks">
                {selected.map(({ path }) => (
                  <button
                    key={path}
                    disabled={busy}
                    aria-label={'移除「' + path + '」'}
                    onClick={() => {
                      const next = selected.filter((row) => row.path !== path)
                      changeItems?.(next)
                      setSelected(next)
                    }}
                  >
                    {path}
                    {hidden.includes(path) && <small className="hidden-selection">已隐藏</small>}
                    <X />
                  </button>
                ))}
              </div>
              {latest && !!selected.length && (
                <div className="retry-entries">
                  <p>请核对重新读取的入口原文，再预览未完成项。</p>
                  {selected.map(({ path }) => (
                    <details key={path} open>
                      <summary>{path}</summary>
                      <pre tabIndex={0}>{latest.get(path)}</pre>
                    </details>
                  ))}
                </div>
              )}
              <div className="classification-fields">
                {fields.map((field) =>
                  actions.map((side) => {
                    if (scene && (side !== 'add' || field !== 'scenes')) return null
                    const label =
                      (side === 'add' ? '添加' : '移除') + (field === 'scenes' ? '场景' : '标签')
                    return (
                      <label key={label}>
                        {label}
                        <input
                          aria-label={label}
                          disabled={busy}
                          readOnly={!!scene}
                          list={field === 'scenes' ? 'batch-scenes' : undefined}
                          placeholder={side === 'add' ? '输入要添加的值' : '留空则不移除'}
                          value={input[side][field]}
                          onChange={(e) =>
                            setInput({
                              ...input,
                              [side]: { ...input[side], [field]: e.target.value },
                            })
                          }
                        />
                      </label>
                    )
                  }),
                )}
              </div>
              <datalist id="batch-scenes">
                {names.map((name) => (
                  <option value={facetValue(name)} key={name} />
                ))}
              </datalist>
              {conflict && <Warning>不能同时添加和移除同一值。</Warning>}
              {imported && (
                <p className="manage-sub">收录已完成。取消分类不会撤销收录，也不会更改工具副本。</p>
              )}
            </>
          )}
        </div>
        <footer className="manage-footer">
          {results ? (
            <>
              {failed.length > 0 && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      checkVersions(
                        selected.filter((s) => failed.some((r) => r.id === s.path)),
                        true,
                      ),
                    )
                  }
                >
                  重新核对未完成项（{failed.length}）
                </button>
              )}
              {done && updated > 0 && (
                <>
                  {!!add.scenes.length && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => done('view', add.scenes[0])}
                    >
                      {add.scenes.length === 1
                        ? '查看场景'
                        : '查看「' + sceneLabel(add.scenes[0]) + '」'}
                    </button>
                  )}
                  <button className="secondary" disabled={busy} onClick={() => done('continue')}>
                    继续整理
                  </button>
                </>
              )}
              <button className="primary" disabled={busy} onClick={dismiss}>
                {imported ? '返回收录结果' : '完成'}
              </button>
            </>
          ) : (
            <>
              <button className="secondary" disabled={busy} onClick={close}>
                取消
              </button>
              {plan ? (
                <>
                  <button className="secondary" disabled={busy} onClick={reset}>
                    返回调整
                  </button>
                  <button
                    className="primary"
                    disabled={!count || busy}
                    onClick={() => void commit()}
                  >
                    {busy ? '处理中…' : '确认更新 ' + count + ' 项'}
                  </button>
                </>
              ) : (
                <button
                  className="primary"
                  disabled={busy || !any || conflict || !selected.length}
                  onClick={() => void preview({ items: selected, add, remove })}
                >
                  预览分类
                </button>
              )}
            </>
          )}
        </footer>
      </div>
    </Dialog>
  )
}
