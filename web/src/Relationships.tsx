import { useRef, useState } from 'react'
import { ArrowRight, Link2, Plus, Unlink, Layers3 } from 'lucide-react'
import { kind, types, type Note } from './model'
import { Dialog } from './Reader'
import { useMaterialTask } from './useMaterialTask'
import {
  reference,
  status,
  memberKey,
  TaskError,
  useTasks,
  type Pair,
  type Revision,
} from './TaskLibrary'

export function NoteLabel({ note }: { note: Note }) {
  return (
    <span className="task-label">
      <strong>{note.info.title}</strong>
      <small>
        {types[kind(note)].name} · {note.path}
      </small>
    </span>
  )
}

function RelationshipDialog({
  source,
  remove,
  close,
  finish,
}: {
  source: Note
  remove?: Pair
  close: () => void
  finish: (message: string) => void
}) {
  const { relations, notes, byPath, refresh, pairsFor } = useTasks()
  const [revision, setRevision] = useState<Revision>(relations.list!.revision)
  const [origin, setOrigin] = useState(source)
  const [target, setTarget] = useState<Note>()
  const [query, setQuery] = useState('')
  const { busy, run, error, setError, heading } = useMaterialTask(
    remove ? 'remove' : target ? 'confirm' : 'choose',
  )
  const taken = new Set(
    pairsFor(origin.path)
      .flat()
      .map((x) => x.path),
  )
  const words = query.trim().toLowerCase().split(/\s+/)
  const choices = notes.filter(
    (n) =>
      kind(n) !== 'inbox' &&
      n.path !== origin.path &&
      words.every((w) =>
        [n.path, n.info.title, types[kind(n)].name].join(' ').toLowerCase().includes(w),
      ),
  )
  const pair = remove || (target ? [reference(origin), reference(target)] : undefined)
  async function submit() {
    await relations.write(remove ? 'remove' : 'add', revision, { pair })
    finish(remove ? '已解除关联' : '已添加关联')
  }
  async function reload() {
    const [latest, updated] = await Promise.all([relations.read(), refresh()])
    const here = updated?.notes.find((n) => n.path === source.path)
    if (!latest || !here) throw Error('无法核对原资产，请关闭后重新打开。')
    if (remove) {
      close()
      return
    }
    setRevision(latest.revision)
    setOrigin(here)
    setTarget(undefined)
  }
  return (
    <Dialog busy={busy} close={close}>
      <div className="relation-dialog">
        <h2 ref={heading} tabIndex={-1}>
          {remove ? '解除关联' : target ? '核对关联' : '添加关联'}
        </h2>
        {pair ? (
          <>
            <p className="help">
              {remove
                ? '仅解除这两份资产的关联，原文和任务组合都会保留。'
                : '保存后，两份资产都可以找到对方。'}
            </p>
            {pair.map((ref) => {
              const n = byPath.get(ref.path)
              return (
                <div className="task-row" key={ref.path}>
                  {n ? <NoteLabel note={n} /> : <span className="task-label">{ref.path}</span>}
                  {status(ref, n) && <small className="task-warning">{status(ref, n)}</small>}
                </div>
              )
            })}
          </>
        ) : (
          <>
            <p className="help">为「{origin.info.title}」选择一份常用搭配</p>
            <input
              aria-label="查找关联资产"
              className="task-input"
              placeholder="搜索标题、类型或路径"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="relation-options">
              {choices.map((n) => (
                <button
                  key={n.path}
                  disabled={busy || taken.has(n.path)}
                  onClick={() => {
                    setTarget(n)
                    setError('')
                  }}
                >
                  <NoteLabel note={n} />
                  {taken.has(n.path) ? <small>已关联</small> : <ArrowRight />}
                </button>
              ))}
              {!choices.length && <p className="help">没有可选的资产</p>}
            </div>
          </>
        )}
        {error && (
          <p role="alert">
            {error}{' '}
            <button className="link" disabled={busy} onClick={() => run(reload)}>
              重新读取
            </button>
          </p>
        )}
        <div className="task-actions">
          <button className="link" disabled={busy} onClick={close}>
            取消
          </button>
          {target && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setTarget(undefined)
                setError('')
              }}
            >
              重新选择
            </button>
          )}
          {pair && (
            <button
              className={remove ? 'secondary task-danger' : 'primary'}
              disabled={busy || !!error}
              onClick={() => run(submit)}
            >
              {remove ? '确认解除' : '确认关联'}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}

export function Relationships({
  note,
  open,
  notify,
}: {
  note: Note
  open: (n: Note) => void
  notify: (s: string) => void
}) {
  const {
    relations,
    combos,
    byPath,
    open: show,
    refresh,
    libraryId,
    pairsFor,
    forNote,
  } = useTasks()
  const [dialog, setDialog] = useState<Pair | 'add'>()
  const addButton = useRef<HTMLButtonElement>(null)
  const pairs = pairsFor(note.path)
  const links = forNote(note.path)
  async function visit(pair: Pair, path: string) {
    const latest = await refresh()
    if (!addButton.current?.isConnected || (latest && latest.libraryId !== libraryId)) return
    const notes = latest?.notes || []
    const other = notes.find((n) => n.path === path)
    if (
      !other ||
      pair.some((ref) =>
        status(
          ref,
          notes.find((n) => n.path === ref.path),
        ),
      )
    )
      return notify('关联对象已变化，请重新核对。')
    open(other)
  }
  return (
    <div className="asset-relations">
      <section aria-label="手动关联">
        <div className="task-line">
          <strong>
            <Link2 />
            手动关联{pairs.length ? ' · ' + pairs.length : ''}
          </strong>
          <button
            className="link"
            disabled={!relations.list || !!relations.error}
            ref={addButton}
            onClick={() => setDialog('add')}
          >
            <Plus />
            添加关联
          </button>
        </div>
        <TaskError source="relations" />
        {pairs.map((pair) => {
          const other = pair.find((x) => x.path !== note.path)!
          const target = byPath.get(other.path)
          const reason =
            status(other, target) || status(pair.find((x) => x.path === note.path)!, note)
          return (
            <div className="task-row" key={other.path}>
              <button
                className="task-open"
                disabled={!!reason}
                onClick={() => void visit(pair, other.path)}
              >
                {target ? (
                  <NoteLabel note={target} />
                ) : (
                  <span className="task-label">{other.path}</span>
                )}
                {reason && <small className="task-warning">{reason}，请重新关联</small>}
              </button>
              <button
                className="icon"
                aria-label={'解除关联「' + other.path + '」'}
                title="解除关联"
                disabled={!!relations.error}
                onClick={() => setDialog(pair)}
              >
                <Unlink />
              </button>
            </div>
          )
        })}
      </section>
      {(!!links.length || !!combos.error) && (
        <section aria-label="所属任务组合">
          <div className="task-line">
            <strong>
              <Layers3 />
              所属任务组合
            </strong>
          </div>
          <TaskError source="combos" />
          {links.map((c) => {
            const ref = [...c.materials, ...c.companions].find((x) => memberKey(x) === note.path)!
            return (
              <button
                key={c.id}
                className="task-open task-row"
                data-task-id={c.id}
                onClick={() => show({ scene: c.scene, id: c.id })}
              >
                <span className="task-label">
                  <strong>{c.name}</strong>
                  <small>
                    {c.scene}
                    {'path' in ref && status(ref, note) ? ' · 待核对' : ''}
                  </small>
                </span>
                <ArrowRight />
              </button>
            )
          })}
        </section>
      )}
      {dialog && (
        <RelationshipDialog
          source={note}
          remove={dialog === 'add' ? undefined : dialog}
          close={() => setDialog(undefined)}
          finish={(message) => {
            setDialog(undefined)
            if (dialog !== 'add') requestAnimationFrame(() => addButton.current?.focus())
            notify(message)
          }}
        />
      )}
    </div>
  )
}
