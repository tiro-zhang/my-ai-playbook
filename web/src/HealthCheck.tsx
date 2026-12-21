import { useEffect, useRef, useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'
import { api } from './model'
import { CareDialog } from './CareDialog'
import { checkedTime, useCare, type Layer } from './Care'
import { useTasks } from './TaskLibrary'
import { readTools, type Tool } from './SkillTools'
import { useMaterialTask } from './useMaterialTask'

const labels = {
  files: '资产完整性',
  relationships: '手动关联',
  combinations: '任务组合',
  sync: '同步一致性',
  verification: '验证状态',
}
type Group = keyof typeof labels
const groups = Object.keys(labels) as Group[]
type Issue = {
  key: string
  group: Group
  impact: 'blocked' | 'review'
  reason: string
  path?: string
  target?: string
  other?: string
  combo?: string
  scene?: string
  name?: string
  plugin?: string
  tool?: string
  toolIds?: string[]
  at?: number
  detail?: string
  basis?: string
  verifiedAt?: number
  retained?: boolean
  recovery?: boolean
}
type Report = {
  group: Group
  issues: Issue[]
  checked: number
  failures: string[]
  revision?: string | null
  counts: Record<string, number>
  at: number
  observations?: { tool: string; at: number }[]
  unchecked?: string[]
}
type Results = Partial<Record<Group, Report>>
const count = (report?: Report) => {
  if (!report) return '未检查'
  if (report.failures.length) return '部分检查未完成'
  if (report.issues.length)
    return '已查 ' + report.checked + ' 项 · ' + report.issues.length + ' 项问题'
  if (!report.checked) return report.counts.unchecked ? '未检查' : '无适用对象'
  return '已检查 ' + report.checked + ' 项'
}
const actionNames = {
  files: '查看原文',
  relationships: '核对关联',
  combinations: '核对组合',
  sync: '查看同步状态',
  verification: '查看版本',
}
type Action = 'view' | 'edit' | 'trash'

export function HealthCheck({ libraryId, close, active }: Layer) {
  const open = useCare()
  const { refresh, byPath, combos, relations } = useTasks()
  const { run, busy, error } = useMaterialTask('health')
  const [tools, setTools] = useState<Tool[]>([])
  const [data, setData] = useState<Results>({})
  const [group, filter] = useState<Group>()
  const [impact, narrow] = useState('')
  const [step, setStep] = useState<Group>()
  const [returned, setReturned] = useState(false)
  const last = useRef('')
  const heading = useRef<HTMLHeadingElement>(null)
  const running = useRef(true)
  const reports = groups.flatMap((k) => data[k] ?? [])
  const issues = reports.flatMap((r) => r.issues)
  const visible = issues.filter(
    (i) => (!group || i.group === group) && (!impact || impact === i.impact),
  )
  const partial = reports.some((r) => r.failures.length)
  const covered = reports.some((r) => r.checked)
  const done = reports.length === groups.length
  const nameOf = (id: string) => tools.find((t) => t.id === id)?.label ?? id
  const summary = step
    ? '检查中 · ' + labels[step] + '（' + (groups.indexOf(step) + 1) + '/5）'
    : !done
      ? '未检查'
      : partial
        ? '部分检查未完成'
        : issues.length
          ? '发现 ' + issues.length + ' 项问题'
          : covered
            ? '已检查范围内未发现问题'
            : '无适用对象'
  useEffect(() => {
    running.current = true
    return () => {
      running.current = false
    }
  }, [])
  useEffect(() => {
    if (!active) setReturned(true)
  }, [active])
  function read(group: Group) {
    return api<Report>('health/check', { libraryId, group })
  }
  function inspect() {
    void run(async () => {
      setReturned(false)
      void readTools()
        .then((c) => setTools(c.tools))
        .catch(() => setTools([]))
      const next: Results = {}
      for (const group of groups) {
        if (!running.current) return
        setStep(group)
        let report: Report
        try {
          report = await read(group)
        } catch (e) {
          if (e instanceof Error && 'status' in e && e.status === 409) {
            setStep(undefined)
            setData({})
            await refresh()
            throw Error('资料库已切换，请在当前库重新检查。')
          }
          report = {
            group,
            checked: 0,
            counts: {},
            failures: ['未能读取检查结果，请检查本机服务后复检。'],
            at: Date.now(),
            issues: [],
          }
        }
        if (!running.current) return
        if (report.failures.length) {
          const unresolved =
            data[group]?.issues.filter((i) => !report.issues.some((x) => x.key === i.key)) ?? []
          report.issues.push(...unresolved.map((i) => ({ ...i, retained: true })))
        }
        next[group] = report
        setData({ ...next })
      }
      setStep(undefined)
      if (done)
        requestAnimationFrame(() => {
          const prior = last.current && document.getElementById('issue-' + last.current)
          if (prior) prior.focus()
          else heading.current?.focus()
        })
    })
  }
  function visit(i: Issue, action: Action) {
    if (busy) return
    last.current = i.key
    void run(async () => {
      const fresh = await refresh()
      if (!running.current) return
      const stale = Error('对象、权限或记录已变化，请先复检。')
      if (fresh?.libraryId !== libraryId) throw stale
      const check = await read(i.group)
      if (!running.current) return
      if (
        !check.issues.some((row) => row.key === i.key) ||
        check.revision !== data[i.group]?.revision
      )
        throw stale
      if (i.recovery && i.path) return open({ type: 'history', path: i.path })
      if (action === 'trash') return open({ type: 'trash' })
      if (i.group === 'sync')
        return open({ type: 'status', tool: i.tool, name: i.path?.split('/')[1] })
      if (i.combo) {
        const list = await combos.read()
        const item = list?.items.find((x) => x.id === i.combo)
        if (!item || list?.revision !== check.revision) throw stale
        if (running.current) open({ type: 'combo', item })
        return
      }
      if (i.group === 'relationships' && (await relations.read())?.revision !== check.revision)
        throw stale
      const target = [i.path, i.other].find(
        (path) => path && fresh.notes.some((n) => n.path === path),
      )
      const current = fresh.notes.find((n) => n.path === target)
      if (
        !target ||
        !current ||
        current.revision !== byPath.get(target)?.revision ||
        current.generation !== byPath.get(target)?.generation
      )
        throw stale
      if (!running.current) return
      if (action === 'edit') open({ type: 'edit', path: target })
      else if (i.group === 'verification') open({ type: 'history', path: target, basis: i.basis })
      else open({ type: 'details', path: target })
    })
  }

  const counts = data.verification?.counts
  const sync = data.sync
  return (
    <CareDialog
      title="健康检查"
      subtitle={'本机资料库 · ' + libraryId.slice(0, 8)}
      close={close}
      icon={Activity}
      busy={busy}
      footer={
        <button className="primary" disabled={busy} onClick={inspect}>
          <RefreshCw />
          {step ? '检查中…' : done ? '复检' : '开始检查'}
        </button>
      }
    >
      <div className="care-feature">
        <div>
          <h3 role="status">{summary}</h3>
          <p>核对八类正式资产、直接引用、验证依据和已有同步记录。只读检查，不访问工具目录。</p>
          {done && !step && <p>本次检查 · {checkedTime(reports.at(-1)?.at)}</p>}
        </div>
      </div>
      <div className="care-groups" aria-label="按问题类型筛选">
        {groups.map((k) => (
          <button
            className="care-group"
            key={k}
            disabled={!done || busy}
            aria-pressed={group === k}
            onClick={() => filter(group === k ? undefined : k)}
          >
            <strong>{labels[k]}</strong>
            <span>{step === k ? '检查中…' : count(data[k])}</span>
          </button>
        ))}
      </div>
      {reports.map(
        (r) =>
          r.failures.length > 0 && (
            <div key={r.group} className="care-risk">
              <strong>{labels[r.group]} · 未完成</strong>
              {r.failures.map((problem) => (
                <p key={problem}>{problem}</p>
              ))}
              <p>请核对这些位置的权限和本机记录后复检。旧问题保留至重新核对。</p>
            </div>
          ),
      )}
      {sync && (
        <div className="care-info">
          <strong>工具上次检查</strong>
          <p>
            {sync.observations?.map((o) => nameOf(o.tool) + ' · ' + checkedTime(o.at)).join('，') ||
              '暂无可用记录'}
          </p>
          {!!sync.counts.unchecked && (
            <p>
              {sync.counts.unchecked} 个副本未检查，未计入一致结果。涉及
              {sync.unchecked?.map(nameOf).join('、')}。
            </p>
          )}
          <button className="link" disabled={busy} onClick={() => open({ type: 'status' })}>
            进入同步状态
          </button>
        </div>
      )}
      {counts && counts.verified !== undefined && (
        <p className="care-muted">
          验证依据对应 {counts.verified} · 需复查 {counts.review} · 待验证 {counts.never} · 缺少依据{' '}
          {counts.unknown}
        </p>
      )}
      {returned && done && <p className="care-muted">当前保留上次结果。完成处理后请复检。</p>}
      {error && <p role="alert">{error}</p>}
      {done && (
        <>
          <div className="care-bar">
            <h3 ref={heading} tabIndex={-1}>
              问题列表 · {visible.length}
            </h3>
            <div className="care-filters">
              <select
                aria-label="问题类型"
                value={group ?? ''}
                onChange={(e) => filter((e.target.value as Group) || undefined)}
              >
                <option value="">全部类型</option>
                {groups.map((k) => (
                  <option key={k} value={k}>
                    {labels[k]}
                  </option>
                ))}
              </select>
              <select aria-label="问题影响" value={impact} onChange={(e) => narrow(e.target.value)}>
                <option value="">全部影响</option>
                <option value="blocked">受阻</option>
                <option value="review">需核对</option>
              </select>
            </div>
          </div>
          {!visible.length && !!issues.length && <p className="care-empty">当前筛选下没有问题。</p>}
          <ul className="care-list">
            {visible.map((i) => {
              const available = !!(
                (i.path && byPath.has(i.path)) ||
                (i.other && byPath.has(i.other))
              )
              const fallback = !available && !i.tool && !i.combo && !i.recovery
              return (
                <li className="care-row" tabIndex={-1} key={i.key} id={'issue-' + i.key}>
                  <div>
                    <span className={'care-tag ' + (i.impact === 'blocked' ? 'danger' : '')}>
                      {i.impact === 'blocked' ? '受阻' : '需核对'}
                    </span>
                    <strong>
                      {labels[i.group]} · {i.reason}
                    </strong>
                    {i.path && <p>{i.path}</p>}
                    {i.target && <p>引用目标 · {i.target}</p>}
                    {i.other && <p>关联对象 · {i.other}</p>}
                    {i.combo && (
                      <p>
                        {i.scene} / {i.name}
                        {i.plugin && ' · ' + i.plugin}
                      </p>
                    )}
                    {i.tool && (
                      <p>
                        {i.toolIds?.map(nameOf).join('、')} · {checkedTime(i.at)}
                      </p>
                    )}
                    {i.detail && <p>{i.detail}</p>}
                    {i.verifiedAt && <p>原验证依据 · {checkedTime(i.verifiedAt)}</p>}
                    {fallback && <p>请核对原位置、访问权限或回收站。</p>}
                    {i.retained && <p>上次结果，本次未能确认。</p>}
                  </div>
                  {!i.retained && (
                    <div className="care-links">
                      <button
                        className="link"
                        disabled={!!step}
                        aria-disabled={busy}
                        onClick={() => visit(i, fallback ? 'trash' : 'view')}
                      >
                        {fallback ? '查看回收站' : i.recovery ? '查看版本' : actionNames[i.group]}
                      </button>
                      {i.group === 'verification' && available && (
                        <button
                          className="link"
                          disabled={!!step}
                          aria-disabled={busy}
                          onClick={() => visit(i, 'edit')}
                        >
                          编辑验证状态
                        </button>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </CareDialog>
  )
}
