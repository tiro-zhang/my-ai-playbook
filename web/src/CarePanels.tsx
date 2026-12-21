import { useState, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { CareContext, useCare, type CareView, type Layer } from './Care'
import { CareDialog } from './CareDialog'
import { VersionHistory } from './VersionHistory'
import { SyncStatus, CopySummary } from './SyncStatus'
import { HealthCheck } from './HealthCheck'
import { useTasks } from './TaskLibrary'
import { TrashDialog } from './TrashDialog'
import { Editor } from './Editor'
import { Relationships } from './Relationships'
import { CombinationEditor } from './CombinationEditor'
import { Preview } from './Reader'
import { kind, type Data } from './model'

type Actions = { copy: (text: string) => void; notify: (message: string) => void; offline: string }
function Panel({
  data,
  view,
  copy,
  notify,
  offline,
  ...layer
}: Layer & Actions & { view: CareView; data: Data }) {
  const { byPath, refresh, combos } = useTasks()
  const { close } = layer
  const open = useCare()
  const [raw, showRaw] = useState(false)
  const [notice, message] = useState('')
  switch (view.type) {
    case 'history':
      return <VersionHistory {...layer} {...view} />
    case 'health':
      return <HealthCheck {...layer} />
    case 'status':
      return <SyncStatus {...layer} {...view} />
    case 'trash':
      return <TrashDialog close={close} refresh={refresh} />
    case 'combo':
      return combos.list ? (
        <CombinationEditor
          scene={view.item.scene}
          original={view.item}
          close={close}
          done={close}
        />
      ) : (
        <CareDialog title="任务组合不可用" icon={FileText} close={close}>
          请返回复检。
        </CareDialog>
      )
  }
  const note = byPath.get(view.path)
  if (!note)
    return (
      <CareDialog title="原件不可用" icon={FileText} subtitle={view.path} close={close}>
        请核对原文件或回收站。
      </CareDialog>
    )
  if (view.type === 'edit')
    return (
      <Editor
        {...{ category: kind(note), note, data, close, copy, refresh, offline }}
        saved={async (_, warning) => {
          await refresh()
          close()
          notify(warning || '已保存，请复检以更新结果。')
        }}
      />
    )
  const { path } = note
  const skill = kind(note) === 'skills'
  return (
    <CareDialog title={note.info.title} subtitle={path} icon={FileText} close={close}>
      <div className="care-links">
        <button className="secondary" onClick={() => open({ type: 'history', path })}>
          版本历史
        </button>
        {skill && (
          <button className="secondary" onClick={() => open({ type: 'status', path })}>
            同步状态
          </button>
        )}
        <button className="secondary" onClick={() => open({ type: 'edit', path })}>
          编辑原件
        </button>
        <button className="link" onClick={() => showRaw(!raw)}>
          {raw ? '预览' : '查看源码'}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {skill && <CopySummary {...layer} path={path} />}
      <Relationships
        note={note}
        open={(n) => open({ type: 'details', path: n.path })}
        notify={message}
      />
      {raw ? (
        <pre className="care-raw" tabIndex={0}>
          {note.content}
        </pre>
      ) : (
        <Preview isolated path={path} content={note.content} />
      )}
    </CareDialog>
  )
}

// Keep the parent mounted so returning from a nested review preserves its filters, scroll and focus.
export function CarePanels({
  children,
  data,
  ...actions
}: Actions & { children: ReactNode; data?: Data }) {
  const [stack, setStack] = useState<CareView[]>([])
  return (
    <CareContext.Provider value={(view) => setStack((prev) => [...prev, view])}>
      {children}
      {data &&
        stack.map((view, index) => (
          <Panel
            key={index}
            data={data}
            view={view}
            {...actions}
            libraryId={data.libraryId}
            active={index === stack.length - 1}
            close={() => setStack((prev) => prev.slice(0, index))}
          />
        ))}
    </CareContext.Provider>
  )
}
