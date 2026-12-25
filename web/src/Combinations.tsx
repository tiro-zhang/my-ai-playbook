import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Layers3, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, type Data, type Note } from './model'
import { sceneLabel } from '../shared/scenes.mjs'
import { Dialog } from './Reader'
import { Composer } from './Composer'
import {
  CombinationEditor,
  MemberLabel,
  move,
  Order,
  snapshotError,
  useSnapshots,
  type Snapshot,
} from './CombinationEditor'
import {
  memberKey,
  reference,
  status,
  TaskError,
  useTasks,
  type Combination,
  type Member,
  type Revision,
  type Session,
  type TaskView,
} from './TaskLibrary'
import { useMaterialTask } from './useMaterialTask'

type Visit = (target: Member, session: Session) => void
function UseCombination({
  initial,
  visit,
  data,
  close,
}: {
  initial: Session
  visit: Visit
  data: Data
  close: () => void
}) {
  const { item } = initial
  const { byPath, refresh } = useTasks()
  const [chosen, setChosen] = useState(initial.chosen)
  const [skipped, setSkipped] = useState(initial.skipped)
  const [preview, setPreview] = useState<Note[]>()
  const snapshots = useSnapshots(item.companions)
  const { run, busy, error, heading } = useMaterialTask('use')
  const returnButton = useRef<HTMLButtonElement>(null)
  const selected = chosen.filter((x) => !skipped.includes(x.path))
  const ready = selected.length > 0 && selected.every((x) => !status(x, byPath.get(x.path)))
  const focused = useRef(false)
  useEffect(() => {
    const el = returnButton.current
    if (!focused.current && el && !el.disabled) {
      focused.current = true
      el.focus()
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [snapshots.rows])
  async function open(target: Member) {
    if ('path' in target) {
      const current = byPath.get(target.path)
      const latest = await refresh()
      const next = latest?.notes.find((n) => n.path === target.path)
      if (
        !current ||
        !next ||
        latest?.libraryId !== data.libraryId ||
        status(reference(current), next)
      )
        throw Error('资料已变化，请核对后再打开。')
    } else {
      const [result] = await api<Snapshot[]>('combinations/resolve', {
        libraryId: data.libraryId,
        ids: [target.plugin],
      })
      const reason = snapshotError(target, result)
      if (reason) {
        snapshots.retry()
        throw Error(reason)
      }
    }
    if (heading.current?.isConnected)
      visit(target, { item, chosen, skipped, focus: memberKey(target) })
  }
  return (
    <>
      <Dialog close={close} busy={busy} wide>
        <div className="manage-panel task-panel">
          <div className="manage-header">
            <span className="manage-icon">
              <Layers3 />
            </span>
            <div>
              <h2 ref={heading} tabIndex={-1} data-first>
                {item.name}
              </h2>
              <p>{sceneLabel(item.scene)} · 勾选和排序只影响本次使用</p>
            </div>
          </div>
          <div className="manage-body">
            <div className="task-columns task-use">
              <section>
                <h3>
                  可复制的内容{' '}
                  <small>
                    {selected.length}/{chosen.length}
                  </small>
                </h3>
                {!chosen.length && <p>此组合只有配套资料。</p>}
                <ol className="task-members">
                  {chosen.map((x, i) => {
                    const n = byPath.get(x.path)
                    const change = status(x, n)
                    const checked = !skipped.includes(x.path)
                    return (
                      <li key={x.path}>
                        <div className="task-row">
                          <label>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSkipped(
                                  checked
                                    ? [...skipped, x.path]
                                    : skipped.filter((path) => path !== x.path),
                                )
                              }
                            />
                            <MemberLabel entry={x} />
                          </label>
                          <Order
                            index={i}
                            total={chosen.length}
                            reorder={(delta) => setChosen(move(chosen, i, delta))}
                          />
                        </div>
                        {change && n && (
                          <details>
                            <summary>版本已变化 · 核对新版本</summary>
                            <pre className="material-text">{n.content}</pre>
                            <button
                              className="secondary"
                              onClick={() =>
                                setChosen(chosen.map((y) => (x === y ? reference(n) : y)))
                              }
                            >
                              使用新版本
                            </button>
                          </details>
                        )}
                        {change && checked && (
                          <p className="task-warning">
                            {n ? '请核对新版本或取消勾选。' : '请取消勾选，或返回编辑组合。'}
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </section>
              <section>
                <h3>
                  配套能力与参考 <small>{item.companions.length}</small>
                </h3>
                {!item.companions.length && <p>未添加配套资料</p>}
                {snapshots.error && (
                  <p role="alert">
                    {snapshots.error}
                    <button className="link" onClick={snapshots.retry}>
                      重试
                    </button>
                  </p>
                )}
                {item.companions.map((x) => {
                  const plugin = 'plugin' in x
                  const n = plugin ? undefined : byPath.get(x.path)
                  const found = plugin ? snapshots.resolve(x) : undefined
                  const available = plugin ? found && !found.error : !!n
                  const changed = !plugin && n && status(x, n)
                  return (
                    <div className="task-row" key={memberKey(x)}>
                      <MemberLabel entry={x} snapshots={snapshots} />
                      <button
                        ref={initial.focus === memberKey(x) ? returnButton : undefined}
                        className="link"
                        disabled={busy || !available}
                        onClick={() => run(() => open(x))}
                      >
                        {changed ? '版本已变化 · 查看当前版本' : '查看'}
                        <ArrowRight />
                      </button>
                    </div>
                  )
                })}
              </section>
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
          <div className="manage-footer">
            <button className="link" disabled={busy} onClick={close}>
              返回
            </button>
            <button
              className="primary"
              disabled={busy || !ready}
              onClick={() => setPreview(selected.map((x) => byPath.get(x.path)!))}
            >
              预览组合
            </button>
          </div>
        </div>
      </Dialog>
      {preview && (
        <Composer
          data={data}
          sessionNotes={preview}
          close={() => {
            setPreview(undefined)
            void refresh()
          }}
        />
      )}
    </>
  )
}

function DeleteCombination({
  item,
  close,
  done,
}: {
  item: Combination
  close: () => void
  done: () => void
}) {
  const { combos } = useTasks()
  const [revision] = useState<Revision>(combos.list!.revision)
  const { run, busy, error } = useMaterialTask('remove')
  return (
    <Dialog close={close} busy={busy}>
      <h2>删除组合</h2>
      <p className="help">
        将删除「{item.scene}」中的「{item.name}」。原资产、插件和手动关联均会保留。
      </p>
      {error && (
        <p role="alert">
          {error}
          <button
            className="link"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (await combos.read()) close()
                else throw Error('读取失败，请重试。')
              })
            }
          >
            重新读取
          </button>
        </p>
      )}
      <div className="task-actions">
        <button className="secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button
          className="primary task-delete"
          disabled={busy || !!error}
          onClick={() =>
            run(async () => {
              await combos.write('remove', revision, { id: item.id })
              done()
            })
          }
        >
          确认删除
        </button>
      </div>
    </Dialog>
  )
}

export function Combinations({
  view,
  data,
  close,
  visit,
}: {
  view: TaskView
  data: Data
  close: () => void
  visit: Visit
}) {
  const { combos, forScene, refresh, used } = useTasks()
  const { scene } = view
  const items = forScene(scene)
  const [editor, setEditor] = useState<Combination | 'new'>()
  const [remove, setRemove] = useState<Combination>()
  const [session, setSession] = useState<Session>()
  const [message, notify] = useState('')
  const { busy, error, run, heading } = useMaterialTask('list')
  const opener = useRef<HTMLButtonElement>(null)
  function start(id: string, resume?: Session) {
    notify('')
    void run(async () => {
      const [latest, fresh] = await Promise.all([combos.read(), refresh()])
      if (!fresh || fresh.libraryId !== data.libraryId) throw Error('无法核对当前资料库，请重试。')
      const item = resume?.item || latest?.items.find((x) => x.id === id)
      if (!item) throw Error(latest ? '组合已不存在，请重新选择。' : '无法读取组合，请重试。')
      used(item.id)
      setSession(resume || { item, chosen: item.materials, skipped: [] })
    })
  }
  useEffect(() => {
    const id = view.session?.item.id || view.id
    if (id) start(id, view.session)
    else void combos.read()
  }, [])
  const disabled = !combos.list || !!combos.error || busy
  return (
    <>
      <Dialog close={close} busy={busy}>
        <div className="manage-panel task-panel">
          <div className="manage-header">
            <span className="manage-icon">
              <Layers3 />
            </span>
            <div>
              <h2 ref={heading} data-first tabIndex={-1}>
                任务组合
              </h2>
              <p>{sceneLabel(scene)}</p>
            </div>
          </div>
          <div className="manage-body">
            <TaskError source="combos" />
            {!combos.error && !combos.list && <p role="status">正在读取…</p>}
            {!!combos.list && !combos.error && !items.length && (
              <div className="task-empty">
                <strong>暂无任务组合</strong>
                <p>把常用材料和配套能力放在一起，下次直接使用。</p>
              </div>
            )}
            {items.map((c) => (
              <div className="task-row" key={c.id}>
                <button
                  className="task-open"
                  ref={session?.item.id === c.id ? opener : undefined}
                  disabled={disabled}
                  onClick={() => start(c.id)}
                >
                  <span className="task-label">
                    <strong>{c.name}</strong>
                    <small>
                      {c.materials.length} 项文字 · {c.companions.length} 项参考
                    </small>
                  </span>
                  <ArrowRight />
                </button>
                <button
                  className="icon"
                  title="编辑"
                  aria-label={'编辑「' + c.name + '」'}
                  disabled={disabled}
                  onClick={() => {
                    notify('')
                    setEditor(c)
                  }}
                >
                  <Pencil />
                </button>
                <button
                  className="icon"
                  title="删除组合"
                  aria-label={'删除组合「' + c.name + '」'}
                  disabled={disabled}
                  onClick={() => {
                    notify('')
                    setRemove(c)
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {message && <p role="status">{message}</p>}
            {error && <p role="alert">{error}</p>}
          </div>
          <div className="manage-footer">
            <button className="link" onClick={close} disabled={busy}>
              返回
            </button>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => {
                notify('')
                setEditor('new')
              }}
            >
              <Plus />
              新建组合
            </button>
          </div>
        </div>
      </Dialog>
      {editor && (
        <CombinationEditor
          original={editor === 'new' ? undefined : editor}
          scene={scene}
          close={() => setEditor(undefined)}
          done={(name) => {
            setEditor(undefined)
            notify('已保存组合「' + name + '」')
          }}
        />
      )}
      {remove && (
        <DeleteCombination
          item={remove}
          close={() => setRemove(undefined)}
          done={() => {
            setRemove(undefined)
            notify('已删除组合「' + remove.name + '」')
            requestAnimationFrame(() => heading.current?.focus())
          }}
        />
      )}
      {session && (
        <UseCombination
          data={data}
          initial={session}
          visit={visit}
          close={() => {
            const button = opener.current
            setSession(undefined)
            if (view.id) close()
            else
              requestAnimationFrame(() =>
                (button?.isConnected && !button.disabled ? button : heading.current)?.focus(),
              )
          }}
        />
      )}
    </>
  )
}
