import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api, type Data, type Note } from './model'
import { sceneKey } from '../shared/scenes.mjs'
import {
  combinationVisitsKey,
  readCombinationVisits,
  recentCombinations,
  rememberCombinationVisit,
  type CombinationVisit,
} from '../shared/combination-visits.mjs'

export type PersonalRef = { path: string; version: string; generation: number }
export type PluginRef = { plugin: string; name: string; version: string }
export type Member = PersonalRef | PluginRef
export type Pair = [PersonalRef, PersonalRef]
export type Combination = {
  id: string
  scene: string
  name: string
  materials: PersonalRef[]
  companions: Member[]
}
export type Session = {
  item: Combination
  chosen: PersonalRef[]
  skipped: string[]
  focus?: string
}
export type TaskView = { scene: string; id?: string; session?: Session; manager?: boolean }
export type Revision = string | null
type List<T> = { revision: Revision; items: T[] }

export function reference(n: Note): PersonalRef {
  return { path: n.path, generation: n.generation ?? 0, version: n.copyRevision ?? n.revision }
}
export function status(ref: PersonalRef, current?: Note) {
  if (!current) return '已移走或不可用'
  return ref.version === reference(current).version && ref.generation === (current.generation ?? 0)
    ? ''
    : '版本已变化'
}
export const memberKey = (ref: Member) => ('plugin' in ref ? ref.plugin : ref.path)

function useRecords<T>(source: string, data?: Data) {
  const [list, setList] = useState<List<T>>()
  const [error, setError] = useState('')
  const latest = useRef<Promise<List<T> | undefined>>(undefined)
  const libraryId = data?.libraryId
  function read(): Promise<List<T> | undefined> {
    if (!libraryId) return Promise.resolve(undefined)
    // An explicit re-read and a focus refresh may overlap. The caller opening a
    // session must use the same response as the list, even if its own read is late.
    const pending: Promise<List<T> | undefined> = api<List<T>>(
      source + '/list?libraryId=' + encodeURIComponent(libraryId),
    ).then(
      (value) => {
        if (pending !== latest.current) return latest.current
        setList(value)
        setError('')
        return value
      },
      (e: Error) => {
        if (pending !== latest.current) return latest.current
        const name = source === 'relationships' ? '手动关联' : '任务组合'
        setError('status' in e ? e.message : '无法读取' + name + '，请检查本机服务后重试。')
      },
    )
    latest.current = pending
    return pending
  }
  useEffect(() => {
    void read()
    return () => {
      latest.current = undefined
    }
  }, [data?.notes, libraryId])
  async function write(op: string, revision: Revision, fields: object) {
    const before = latest.current
    const value = await api<List<T>>(source + '/' + op, { libraryId, revision, ...fields }).catch(
      (cause: Error) => {
        if ('status' in cause) throw cause
        // A lost response can follow a successful atomic write.
        throw new Error('无法确认写入结果，请重新读取后核对。', { cause })
      },
    )
    if (!latest.current) return
    // A concurrent refresh may have observed either side of the write.
    if (latest.current !== before) return read()
    latest.current = Promise.resolve(value)
    setList(value)
    setError('')
    return value
  }
  return { list, items: list?.items || [], error, read, write }
}

type Props = {
  data?: Data
  byPath: Map<string, Note>
  refresh: () => Promise<Data | undefined>
  open: (view: TaskView) => void
  scene?: string
}
// Build both directions from the saved definitions. No second copy to update on removal.
function indexBy<T>(items: T[], keys: (item: T) => string[]) {
  const map = new Map<string, T[]>()
  for (const item of items) {
    for (const key of keys(item)) {
      const group = map.get(key)
      if (group) group.push(item)
      else map.set(key, [item])
    }
  }
  return (key: string) => map.get(key) || []
}
function useLibrary({ data, byPath, refresh, open, scene }: Props) {
  const relations = useRecords<Pair>('relationships', data)
  const combos = useRecords<Combination>('combinations', data)
  const libraryId = data?.libraryId
  const visitsKey = combinationVisitsKey(libraryId || '')
  const [visits, setVisits] = useState<CombinationVisit[]>(() => readCombinationVisits(visitsKey))
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === visitsKey) setVisits(readCombinationVisits(visitsKey))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [visitsKey])
  function used(id: string) {
    if (!libraryId) return
    setVisits((current) => rememberCombinationVisit(visitsKey, current, id))
  }
  const recent = useMemo(() => recentCombinations(visits, combos.items), [visits, combos.list])
  const notes = data?.notes || []
  const pairsFor = useMemo(
    () => indexBy(relations.items, (pair) => pair.map((x) => x.path)),
    [relations.list],
  )
  const { byScene, forNote } = useMemo(
    () => ({
      byScene: indexBy(combos.items, (c) => [sceneKey(c.scene)]),
      forNote: indexBy(combos.items, (c) =>
        [...c.materials, ...c.companions].flatMap((x) => ('path' in x ? [x.path] : [])),
      ),
    }),
    [combos.list],
  )
  return {
    relations,
    combos,
    recent,
    used,
    notes,
    byPath,
    pairsFor,
    forNote,
    forScene: (name: string) => byScene(sceneKey(name)),
    open,
    scene,
    refresh,
    libraryId: data?.libraryId,
  }
}
const Context = createContext<ReturnType<typeof useLibrary> | null>(null)
export function TaskProvider({ children, ...props }: Props & { children: ReactNode }) {
  const value = useLibrary(props)
  return <Context.Provider value={value}>{children}</Context.Provider>
}
export const useTasks = () => useContext(Context)!

export function TaskError({ source }: { source: 'relations' | 'combos' }) {
  const { error, read } = useTasks()[source]
  if (!error) return null
  return (
    <div className="task-error" role="alert">
      {error}{' '}
      <button className="link" onClick={() => void read()}>
        重试
      </button>
    </div>
  )
}
