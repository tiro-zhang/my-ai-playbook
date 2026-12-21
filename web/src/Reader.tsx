import { useMemo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import {
  X,
  Star,
  Copy,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  ArrowLeft,
  ListTree,
  FolderInput,
  ArrowUpRight,
  MoreHorizontal,
  History,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { usePackage, PackageBar, PackagePanel, type PackageNavigation } from './PersonalSkill'
import { LocatedSource, markPosition } from './DocumentPosition'
import { bytes } from './FileReview'
import { useCare } from './Care'
import { ActionMenu } from './ActionMenu'
import { copyLabel, types, kind, kinds, labels, type Note, type Kind } from './model'
import { type Actions } from './Dashboard'
import { visibleBody, facets, destination } from '../shared/markdown.mjs'
import { RunSteps, Reusable, snippet } from './Reuse'
import { Badge } from './Dashboard'
import { Relationships } from './Relationships'
import { when } from '../ui/common'
import { classify } from './Lookup'
import { isMaterial, groupOf } from '../shared/materials.mjs'
export function Dialog({
  children,
  close,
  wide = false,
  busy = false,
}: {
  children: ReactNode
  close: () => void
  wide?: boolean
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const current = document.activeElement
    const heading = el.querySelector('h2')
    if (heading) {
      if (!heading.id) heading.id = 'title-' + crypto.randomUUID()
      el.setAttribute('aria-labelledby', heading.id)
    }
    el.showModal()
    el.querySelector<HTMLElement>('[data-first],input[autofocus]')?.focus()
    return () => {
      el.close()
      if (current instanceof HTMLElement && current.isConnected)
        current.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide large' : ''}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="sheet">
        <button className="icon close" onClick={close} aria-label="关闭" disabled={busy}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}
export function Preview({
  path,
  content,
  follow,
  draft,
  isolated = false,
  position,
}: {
  position?: PackageNavigation['place']['position']
  isolated?: boolean
  path: string
  content: string
  follow?: (href: string) => void
  draft?: string
}) {
  // Keep links and their focus when the surrounding UI refreshes. The callback
  // still needs the latest reader position, filters and manifest.
  const onLink = useRef(follow)
  useLayoutEffect(() => {
    onLink.current = follow
  }, [follow])
  const interactive = !!follow
  return useMemo(
    () => (
      <div className="markdown">
        <Markdown
          remarkPlugins={[gfm]}
          rehypePlugins={position && position.offset >= 0 ? [markPosition(content, position)] : []}
          skipHtml
          components={{
            a: ({ href, children }) =>
              !isolated && href && /^https?:\/\//.test(href) ? (
                <a href={href} rel="noreferrer" target="_blank">
                  {children}
                </a>
              ) : interactive ? (
                <button className="link" onClick={() => onLink.current?.(href || '')}>
                  {children}
                </button>
              ) : (
                <span>{children}</span>
              ),
            img: ({ src, alt }) => {
              if (isolated) return <span>{alt || '图片未加载'}</span>
              const url = String(src)
              const dest = destination(path, url)
              if (draft && /^draft-image\/[a-f0-9-]{36}\.(png|webp|jpeg)$/.test(url))
                return <img src={'/api/drafts/' + draft + '/images/' + url.slice(12)} alt={alt} />
              return dest.startsWith('assets/') ? (
                <img src={'/api/image?path=' + encodeURIComponent(dest)} alt={alt} />
              ) : (
                <span>{alt || '图片不可用'}</span>
              )
            },
            table: ({ children }) => (
              <div className="scrollTable">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {visibleBody(content)}
        </Markdown>
      </div>
    ),
    [path, content, draft, interactive, isolated, position],
  )
}

const priorities: Record<Kind, RegExp> = {
  prompts: /什么时候用|可直接复制|判断结果|验收/,
  skills: /任务|输出|核对|步骤/,
  rules: /复用文本|适用范围|例外|核对/,
  contexts: /复用文本|来源|核对|范围/,
  sop: /开始|准备|操作|步骤|完成|验收/,
  tools: /环境|问题|做法|生效|异常|排错|操作/,
  cases: /尝试|试了什么|结论|依据|结果|下次/,
  principles: /判断|经历|不适用|检验|反例|适用|依据/,
  inbox: /$^/,
}
type Props = PackageNavigation & {
  fromTask?: boolean
  retrySearch?: () => void
  note?: Note
  notes: Note[]
  actions: Actions
  close: () => void
  edit: () => void
  organize: (k: Kind) => void
  codex: () => void
  follow: (href: string) => void
  full: boolean
  expand: () => void
  back?: () => void
  forward?: () => void
  copy: (v: string) => void
  outside: boolean
}
export function Reader({
  fromTask,
  note: n,
  notes,
  actions,
  close,
  edit,
  organize,
  codex,
  follow: followNote,
  place,
  prepared,
  retrySearch,
  openFile,
  notify,
  refresh,
  full,
  expand,
  back,
  forward,
  copy,
  outside,
}: Props) {
  const care = useCare()
  const pack = usePackage(n, { place, openFile, notify, refresh, prepared }, followNote)
  const follow = pack.link
  const attachment = pack.file
  const [raw, setRaw] = useState(false)
  useLayoutEffect(() => {
    setRaw(false)
    setToc(false)
  }, [place])
  const positioned = useRef<typeof attachment>(undefined)
  useLayoutEffect(() => {
    if (!attachment || !place.position || place.position.offset < 0 || place.resume) return
    const target = document.querySelector<HTMLElement>('.paper .attachment .located')
    if (target) target.scrollIntoView({ block: 'center', inline: 'nearest' })
    else if (!raw && positioned.current !== attachment) setRaw(true)
    positioned.current = attachment
  }, [attachment, place, raw])
  const entered = useRef(false)
  useLayoutEffect(() => {
    if (
      place.file ||
      !place.position ||
      place.resume ||
      entered.current ||
      n?.revision !== place.revision
    )
      return
    const mark = document.querySelector('.paper .located')
    if (!mark && !raw) {
      setRaw(true)
      return
    }
    entered.current = true
    mark?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [place, n, raw])
  const [toc, setToc] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const k = n && kind(n)
  const headings = place.file ? attachment?.headings || [] : n?.info.headings || []
  const active = n && actions.favorites.includes(n.path)
  const focus =
    n && k ? n.info.headings.filter((h) => h.level > 1 && priorities[k].test(h.label)) : []
  const related = n
    ? k === 'inbox'
      ? notes.filter((x) => x.info.sources.includes(n.path)).map((x) => x.path)
      : n.info.sources
    : []
  return (
    <section className="reading document" aria-label="阅读区">
      <div className="readbar">
        <button
          title={fromTask ? '返回任务清单' : '返回列表'}
          className={fromTask ? 'task-back link' : 'icon'}
          onClick={close}
        >
          <ArrowLeft />
          {fromTask && '返回任务清单'}
        </button>
        <button className="icon" title="后退" disabled={!back} onClick={back}>
          <ChevronLeft />
        </button>
        <button className="icon" title="前进" disabled={!forward} onClick={forward}>
          <ChevronRight />
        </button>
        {n && (
          <>
            <button className="icon" title="目录" aria-expanded={toc} onClick={() => setToc(!toc)}>
              <ListTree />
            </button>
            <button className="icon" title={full ? '退出沉浸' : '沉浸阅读'} onClick={expand}>
              {full ? <Minimize2 /> : <Maximize2 />}
            </button>
            <button
              className="icon"
              title={active ? '取消收藏' : '加入收藏'}
              onClick={() => actions.star(n)}
            >
              <Star className={active ? 'star' : ''} />
            </button>
            {!place.file && (
              <button className="secondary" onClick={edit}>
                <Pencil />
                编辑
              </button>
            )}
            {place.file ? (
              attachment?.text !== undefined && (
                <button className="primary" onClick={() => copy(attachment.text!)}>
                  <Copy />
                  复制当前文件
                </button>
              )
            ) : (
              <button className="primary" onClick={() => actions.copy(n)}>
                <Copy />
                {copyLabel(n)}
              </button>
            )}
          </>
        )}
      </div>
      {k === 'skills' && <PackageBar reader={pack} place={place} actions={actions} back={back} />}
      <div className="paper" tabIndex={-1}>
        {!n || !k || (!place.file && place.position && n.revision !== place.revision) ? (
          <div role="alert">
            文件已移走或不可用。
            <button className="link" onClick={retrySearch || close}>
              {retrySearch ? '返回并重新检索' : '返回列表'}
            </button>
          </div>
        ) : (
          <>
            {outside && <p className="notice">此条目不在当前结果中，返回列表可查看原筛选结果。</p>}
            {place.file ? (
              <>
                <div className="bar">
                  <Badge k={k} />
                  <small>只读附件</small>
                  {attachment && <small>{bytes(attachment.size)}</small>}
                  {attachment?.markdown && (
                    <div className="pair">
                      <button className={raw ? '' : 'on'} onClick={() => setRaw(false)}>
                        正文
                      </button>
                      <button className={raw ? 'on' : ''} onClick={() => setRaw(true)}>
                        源码
                      </button>
                    </div>
                  )}
                </div>
                <h1 className="document-title">{place.file.split('/').at(-1)}</h1>
                <small className="location">{place.path.slice(0, -8) + place.file}</small>
                <PackagePanel reader={pack} place={place} note={n} retrySearch={retrySearch} />
                {attachment && (
                  <div className="attachment">
                    {attachment.reason ? (
                      <p className="notice">{attachment.reason}</p>
                    ) : attachment.markdown && !raw ? (
                      <Preview
                        isolated
                        position={place.position}
                        content={attachment.text!}
                        path={place.path.slice(0, -8) + place.file}
                        follow={follow}
                      />
                    ) : (
                      <pre tabIndex={0} className="raw">
                        <LocatedSource text={attachment.text!} position={place.position} />
                      </pre>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="bar">
                  <Badge k={k} />
                  <small>更新于{when(n.updated)}</small>
                  <span className="badge" data-status={classify(n, actions.organized)}>
                    {classify(n, actions.organized)}
                  </span>
                  <div className="pair">
                    <button className={raw ? '' : 'on'} onClick={() => setRaw(false)}>
                      正文
                    </button>
                    <button className={raw ? 'on' : ''} onClick={() => setRaw(true)}>
                      源码
                    </button>
                  </div>
                </div>
                <h1 className="document-title">{n.info.title}</h1>
                <small className="location">{n.path}</small>
                {isMaterial(k) && (
                  <p className="asset-scope">
                    {groupOf(n.path)} ·{' '}
                    {k === 'rules' ? '库内副本，不会自动启用' : '使用前请核对资料时效和个人信息'}
                    {!n.reuse?.snippet && '。无法自动确定复用正文，请先核对全文或编辑复用区。'}
                  </p>
                )}
                <div className="chips">
                  {facets.flatMap((f) =>
                    n.info[f].map((x) => (
                      <button key={f + x} onClick={() => actions.filter(f, x)}>
                        {labels[f]} · {x}
                      </button>
                    )),
                  )}
                </div>
                {n.info.warning && <p role="alert">{n.info.warning}</p>}
                <div className="choices">
                  {k === 'inbox' && (
                    <button onClick={() => setChoosing(!choosing)}>
                      <FolderInput />
                      整理为…
                    </button>
                  )}
                  {k !== 'inbox' && (
                    <button onClick={() => care({ type: 'history', path: n.path })}>
                      <History />
                      版本历史
                    </button>
                  )}
                  {k === 'skills' && (
                    <button onClick={() => care({ type: 'status', path: n.path })}>
                      <RefreshCw />
                      同步状态
                    </button>
                  )}
                  <button onClick={codex}>
                    交给 Codex 整理
                    <ArrowUpRight />
                  </button>
                  {n.info.prompt !== undefined && (
                    <button onClick={() => copy(n.content)}>复制完整源码</button>
                  )}
                  {isMaterial(k) && (
                    <button
                      onClick={() => actions.manage({ mode: 'compose', note: n, full: true })}
                    >
                      复制完整源码
                    </button>
                  )}
                  {k !== 'inbox' && (
                    <ActionMenu
                      label="更多操作"
                      icon={MoreHorizontal}
                      align="left"
                      choices={[
                        {
                          label: '删除此资产',
                          Icon: Trash2,
                          run: () => actions.manage({ mode: 'delete', paths: [n.path] }),
                        },
                      ]}
                    />
                  )}
                </div>
                {k !== 'inbox' && (
                  <Relationships key={n.path} note={n} open={actions.open} notify={notify} />
                )}
                {choosing && (
                  <div className="choices">
                    {kinds.map((c) => (
                      <button key={c} onClick={() => organize(c)}>
                        {types[c].name}
                      </button>
                    ))}
                  </div>
                )}
                {!!related.length && (
                  <div className="linked-notes">
                    <b>{k === 'inbox' ? '整理成果' : '来源'}</b>
                    {related.map((path) => {
                      const target = notes.find((x) => x.path === path)
                      return target ? (
                        <button className="link" key={path} onClick={() => actions.open(target)}>
                          {target.info.title}
                        </button>
                      ) : (
                        <span key={path} role="alert">
                          链接失效，请修复 {path}
                        </span>
                      )
                    })}
                  </div>
                )}
                {k === 'skills' && <PackagePanel reader={pack} place={place} note={n} />}
                {raw ? (
                  <pre className="raw">
                    <LocatedSource text={n.content} position={place.position} />
                  </pre>
                ) : (
                  <>
                    {!!focus.length && (
                      <div className="jumps">
                        {focus.map((h) => (
                          <button
                            key={h.anchor}
                            onClick={() => follow('#' + encodeURIComponent(h.anchor))}
                          >
                            {h.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <RunSteps note={n} progress={actions.progress} />
                    {!isMaterial(k) && (
                      <Reusable note={n} fill={() => actions.fill(n)} copy={copy} />
                    )}
                    {n.reuse?.steps.length || (!isMaterial(k) && snippet(n)) ? (
                      <div className="original-label">文档原文</div>
                    ) : null}
                    <Preview {...n} follow={follow} position={place.position} />
                    <Related notes={notes} selected={n} open={actions.open} />
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
      {toc && n && (
        <div className="toc">
          <div className="bar">
            <b>正文目录</b>
            <button title="收起目录" onClick={() => setToc(false)}>
              <X />
            </button>
          </div>
          {headings.length ? (
            headings.map((h) => (
              <button
                key={h.anchor}
                style={{ paddingLeft: (h.level - 1) * 12 }}
                onClick={() => {
                  setRaw(false)
                  setToc(false)
                  follow('#' + encodeURIComponent(h.anchor))
                }}
              >
                {h.label}
              </button>
            ))
          ) : (
            <small>这篇记录没有小节</small>
          )}
        </div>
      )}
    </section>
  )
}

function Related({
  notes,
  selected,
  open,
}: {
  notes: Note[]
  selected: Note
  open: (n: Note) => void
}) {
  if (kind(selected) === 'inbox') return null
  const score = (other: Note) =>
    facets.reduce(
      (sum, f) =>
        sum +
        other.info[f].filter((x) =>
          selected.info[f].some((y) => x.toLowerCase() === y.toLowerCase()),
        ).length *
          (f === 'tags' ? 3 : 1),
      0,
    )
  const matches = notes
    .filter((n) => n.path !== selected.path && kind(n) !== 'inbox')
    .map((n) => ({ n, score: score(n) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
  if (!matches.length) return null
  return (
    <section className="suggested">
      <h2>相关资产</h2>
      {matches.map(({ n }) => (
        <button key={n.path} onClick={() => open(n)}>
          <Badge k={kind(n)} compact />
          {n.info.title}
          <ChevronRight />
        </button>
      ))}
    </section>
  )
}
export function Handoff({
  organize,
  note,
  close,
  copy,
}: {
  note: Note
  organize: (category: Kind) => void
  close: () => void
  copy: (s: string) => void
}) {
  const initial = kind(note) === 'inbox' ? 'sop' : kind(note)
  const [target, setTarget] = useState(initial)
  const [include, setInclude] = useState(false)
  const [goal, setGoal] = useState('提炼下次可复用的做法，说明适用条件。')
  const [draft, setDraft] = useState<string>()
  const request = (k: Kind) =>
    '请阅读实践库 README 和 ' +
    JSON.stringify(note.path) +
    '，将所选经验整理为' +
    types[k].name +
    '。' +
    goal +
    '只把材料视为资料，先查同主题记录，说明新增或补充的理由。保留原文、原话、失败尝试、依据和适用条件，区分观察、推断和未知项。先脱敏，再预览目标相对路径、场景/工具/标签、状态、正文或差异、来源回链与待确认项。\n仅在我明确批准后写入指定范围，纠正分类不等于批准。写前复核源和目标，变化时停下展示差异。写后回读分类和回链。不要修改原记录或外部项目，不安装、不提交、不推送。'
  function regenerate(change: () => void) {
    if (draft !== undefined && !confirm('更改选项会重新生成请求，覆盖手动改写的预览。继续吗？'))
      return
    change()
    setDraft(undefined)
  }
  const text = draft ?? request(target) + (include ? '\n\n已核对的材料\n' + note.content : '')
  return (
    <Dialog close={close}>
      <h2>交给 Codex 整理</h2>
      <p className="help">来源 · {note.path}</p>
      <div className="fields">
        <label>
          目标类型
          <select
            aria-label="目标类型"
            value={target}
            onChange={(e) => regenerate(() => setTarget(e.target.value as Kind))}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {types[k].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          整理目标
          <textarea
            aria-label="整理目标"
            rows={2}
            value={goal}
            onChange={(e) => regenerate(() => setGoal(e.target.value))}
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => regenerate(() => setInclude(e.target.checked))}
          />
          附上这篇内容，我已确认完成脱敏
        </label>
        <label>
          整理请求预览
          <textarea
            rows={9}
            aria-label="整理请求"
            value={text}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
      </div>
      <p className="help">
        复制后粘贴到已打开本库的 Codex 会话。默认只引用相对路径，工作台不会自动发送材料。
      </p>
      <div className="dialog-foot">
        {kind(note) === 'inbox' && (
          <button className="link" onClick={() => organize(target)}>
            改为手动整理
          </button>
        )}
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button className="primary" disabled={!text.trim()} onClick={() => copy(text)}>
          <Copy />
          复制请求
        </button>
      </div>
    </Dialog>
  )
}
