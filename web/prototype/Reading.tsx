import { useState } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Braces,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  ListChecks,
  Pencil,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { asMarkdown, isAsset, when, hasVariables, type Entry } from './library'
import { Badge, StarButton, Empty, copyEntry, copyWhat } from './components'
import { type UI } from './useWorkspace'

export function Paper({ text }: { text: string }) {
  return (
    <div className="markdown">
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        components={{
          img: ({ alt }) => <span>{alt || '图片'}（体验版不加载图片）</span>,
          a: ({ children }) => <span className="reference">{children}</span>,
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
function RunSteps({ entry: n, ui }: { entry: Entry; ui: UI }) {
  const steps = n.steps || [],
    done = ui.data.progress[n.id] || []
  const progress = (which: number[]) => ui.update({ progress: { ...ui.data.progress, [n.id]: which } })
  return (
    <section className="steps">
      <div className="between">
        <h2>操作步骤</h2>
        <div className="flex">
          <small role="status">
            {done.length === steps.length
              ? '已完成全部步骤'
              : done.length + ' / ' + steps.length + ' 已完成'}
          </small>
          {!!done.length && (
            <button className="link" onClick={() => progress([])}>
              <RotateCcw />
              重置进度
            </button>
          )}
        </div>
      </div>
      <progress value={done.length} max={steps.length} aria-label="执行进度" />
      {steps.map((step, i) => (
        <label key={i}>
          <input
            type="checkbox"
            checked={done.includes(i)}
            onChange={(e) => progress(e.target.checked ? [...done, i] : done.filter((j) => i !== j))}
          />
          <span>{step}</span>
        </label>
      ))}
    </section>
  )
}
function References({ title, items, ui }: { title: string; items: Entry[]; ui: UI }) {
  if (!items.length) return null
  return (
    <section className="relations">
      <h3>{title}</h3>
      {items.map((entry) => (
        <button key={entry.id} onClick={() => ui.open(entry)}>
          <Badge entry={entry} compact />
          <span>{entry.title}</span>
          <ChevronRight />
        </button>
      ))}
    </section>
  )
}
function Reuse({ ui, entry: n }: { ui: UI; entry: Entry }) {
  const fill = hasVariables(n)
  return (
    <section className="reuse">
      <div className="between">
        <h2>{n.kind === '提示词' ? '提示词' : n.kind === 'Skill' ? 'SKILL.md' : '可复用文本'}</h2>
        <div className="flex">
          {fill && (
            <button className="primary" onClick={() => ui.popup({ view: 'fill', entry: n })}>
              <Braces />
              填入变量
            </button>
          )}
          <button className="secondary" onClick={() => ui.copy(n.snippet!, '已复制复用文本')}>
            <Copy />
            复制{fill ? '原文' : '内容'}
          </button>
        </div>
      </div>
      <pre>
        {n.snippet!.split(/(\{\{[^{}\n]+\}\})/).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x))}
      </pre>
    </section>
  )
}
export function Reading({ ui }: { ui: UI }) {
  const [raw, setRaw] = useState(false)
  const n = ui.map.get(ui.route.id || '')
  if (!n)
    return (
      <div className="frame secondary-layout">
        <Empty
          ui={ui}
          title="找不到这篇内容"
          hint="体验库可能已经重置。"
          action={
            <button className="primary" onClick={() => ui.move({ page: 'home' })}>
              返回工作台
            </button>
          }
        />
      </div>
    )
  const source = n.source && ui.map.get(n.source)
  const results = ui.assets.filter((x) => x.source === n.id)
  function relatedScore(other: Entry) {
    return (
      other.tags.filter((t) => n!.tags.includes(t)).length * 3 +
      other.scenes.filter((v) => n!.scenes.includes(v)).length +
      other.tools.filter((t) => n!.tools.includes(t)).length
    )
  }
  const related = ui.assets
    .filter((x) => x.id !== n.id && x.source !== n.id && relatedScore(x) > 0)
    .sort((a, b) => relatedScore(b) - relatedScore(a))
    .slice(0, 4)
  const filters = (
    <div className="topics">
      {n.scenes.map((s) => (
        <button key={'s' + s} onClick={() => ui.move({ page: 'library', scene: s })}>
          {s}
        </button>
      ))}
      {n.tools.map((t) => (
        <button key={'t' + t} onClick={() => ui.move({ page: 'library', tool: t })}>
          {t}
        </button>
      ))}
      {n.tags.map((t) => (
        <button key={'k' + t} onClick={() => ui.move({ page: 'library', tag: t })}>
          #{t}
        </button>
      ))}
    </div>
  )
  return (
    <article className="frame reading">
      <div className="reader-bar between">
        <button className="back" onClick={ui.goBack}>
          <ArrowLeft />
          返回
        </button>
        <div className="flex">
          {isAsset(n) && <StarButton entry={n} ui={ui} />}
          <button className="secondary" onClick={() => ui.popup({ view: 'edit', entry: n })}>
            <Pencil />
            编辑
          </button>
          <button className="secondary" onClick={() => ui.popup({ view: 'handoff', entry: n })}>
            <Sparkles />
            交给 Codex<span className="wide-only"> 整理</span>
          </button>
          {isAsset(n) ? (
            <button className="primary" onClick={() => copyEntry(ui, n)}>
              <Copy />
              {copyWhat(n)}
            </button>
          ) : (
            <button
              className="primary"
              onClick={() => ui.popup({ view: 'edit', source: n, kind: 'SOP' })}
            >
              <ListChecks />
              整理为资产
            </button>
          )}
        </div>
      </div>
      <div className="reading-layout">
        <div className="reading-main">
          <div className="between">
            <div className="flex">
              <Badge entry={n} />
              <small>更新于{when(n.updated)}</small>
            </div>
            <button className="link" aria-pressed={raw} onClick={() => setRaw(!raw)}>
              {raw ? (
                <>
                  <FileText />
                  正文
                </>
              ) : (
                <>
                  <Code2 />
                  源码
                </>
              )}
            </button>
          </div>
          <h1>{n.title}</h1>
          {isAsset(n) && <p className="lead">{n.summary}</p>}
          {filters}
          {raw ? (
            <>
              <button className="link" onClick={() => ui.copy(asMarkdown(n))}>
                <Copy />
                复制完整源码
              </button>
              <pre className="source">{asMarkdown(n)}</pre>
            </>
          ) : (
            <>
              {n.kind === 'SOP' && !!n.steps?.length && <RunSteps entry={n} ui={ui} />}
              {n.snippet && <Reuse ui={ui} entry={n} />}
              {isAsset(n) ? <Paper text={n.body} /> : <div className="original">{n.body}</div>}
            </>
          )}
        </div>
        <aside className="read-side">
          <References title="收件箱原文" items={source ? [source] : []} ui={ui} />
          <References title="整理成果" items={results} ui={ui} />
          {!isAsset(n) && !results.length && (
            <section className="next">
              <h3>还没整理这条记录</h3>
              <p>选一种类型，把做法整理成下次可以直接用的内容。原文会保留在收件箱。</p>
              <button
                className="link"
                onClick={() => ui.popup({ view: 'edit', source: n, kind: '提示词' })}
              >
                整理成提示词
                <ArrowRight />
              </button>
            </section>
          )}
          <References title="相关资产" items={related} ui={ui} />
          {isAsset(n) && (
            <button className="browse-all" onClick={() => ui.move({ page: 'library', type: n.kind })}>
              查看全部{n.kind}
              <ArrowUpRight />
            </button>
          )}
        </aside>
      </div>
    </article>
  )
}
