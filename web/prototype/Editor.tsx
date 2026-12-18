import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, BookOpenText, Check, CodeXml, Eye, FilePenLine } from 'lucide-react'
import { asMarkdown, kinds, scenes, splitValues, isAsset, type Kind, type Entry } from './library'
import { modeNames, uniqueId, type UI } from './useWorkspace'
import { Paper } from './Reading'
import { visuals } from './components'

const guidance: Record<Kind, string> = {
  提示词: '保存可以直接复制的指令',
  SOP: '为重复任务列出操作步骤',
  Skill: '保存能力与触发条件',
  工具经验: '记下配置、操作和排错办法',
  案例复盘: '对照原来的尝试和调整',
  通用原则: '提炼有依据的判断方法',
}
const placeholders: Record<Kind, string> = {
  提示词: '什么场景用？怎么检查回答是否可用？',
  SOP: '需要提前准备什么？遇到异常怎么办？用什么标准验收？',
  Skill: '什么时候触发？需要什么输入？输出如何核对？',
  工具经验: '使用环境、问题现象、有效做法，以及不生效时的检查方式…',
  案例复盘: '想解决什么？第一次试了什么？后来改了哪里？哪些结果有依据？',
  通用原则: '适用条件、支持依据、反例和不适用的情况…',
}
type EditorProps = {
  ui: UI
  entry?: Entry
  source?: Entry
  kind?: Kind
  onDirty: () => void
  cancel: () => void
  expand: () => void
}
export function Editor({ ui, entry, source, kind, onDirty, cancel, expand }: EditorProps) {
  const [choice, choose] = useState<Entry['kind'] | undefined>(entry?.kind || kind)
  const [title, setTitle] = useState(entry?.title || source?.title || '')
  const [summary, setSummary] = useState(entry?.summary || '')
  const [tools, setTools] = useState(entry?.tools.join('，') || '')
  const [tags, setTags] = useState(entry?.tags.join('，') || '')
  const [topics, setTopics] = useState(entry?.scenes || [])
  const [body, setBody] = useState(entry?.body || '')
  const [snippet, setSnippet] = useState(entry?.snippet || '')
  const [steps, setSteps] = useState(entry?.steps?.join('\n') || '')
  const [preview, setPreview] = useState<'原文' | '预览' | '源码'>(source ? '原文' : '预览')
  const [mobileEdit, setMobileEdit] = useState(true)
  const [error, setError] = useState('')
  const [id] = useState(() => entry?.id || uniqueId())
  if (!choice)
    return (
      <>
        <h2 id="dialog-title">新建资产</h2>
        <p className="help">选择一种类型，保存到{modeNames[ui.mode]}。</p>
        <div className="picker">
          {kinds.map((k) => {
            const { tone, Icon } = visuals[k]
            return (
              <button
                key={k}
                onClick={() => {
                  choose(k)
                  expand()
                }}
              >
                <span className={'kind ' + tone}>
                  <i>
                    <Icon />
                  </i>
                </span>
                <span>
                  <b>{k}</b>
                  <small>{guidance[k]}</small>
                </span>
                <ArrowRight />
              </button>
            )
          })}
        </div>
      </>
    )
  const draft: Entry = {
    id,
    title: title.trim(),
    kind: choice,
    body,
    summary:
      summary.trim() ||
      body
        .trim()
        .split('\n')
        .find((s) => s.trim() && !s.startsWith('#'))
        ?.slice(0, 76) ||
      snippet.trim().slice(0, 60) ||
      title.trim(),
    tools: splitValues(tools),
    tags: splitValues(tags),
    scenes: topics,
    snippet: snippet.trim() ? snippet : undefined,
    steps:
      choice === 'SOP'
        ? steps
            .split(/\n/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
    updated: Date.now(),
    source: source?.id || entry?.source,
  }
  const asset = isAsset(draft)
  const text = asMarkdown(draft)
  const toolChoices = [...new Set(ui.assets.flatMap((n) => n.tools))]
  function save(e: FormEvent) {
    e.preventDefault()
    const failed = !draft.title
      ? '请先填写标题。'
      : choice === 'SOP' && !draft.steps?.length
        ? '请填写至少一个操作步骤。'
        : (choice === 'Skill' || choice === '提示词') && !draft.snippet
          ? '请填写可复用的内容。'
          : !body.trim() && !draft.snippet && !draft.steps?.length
            ? '请先填写正文。'
            : ''
    if (failed) {
      setError(failed)
      setMobileEdit(true)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('.compose [aria-invalid=true]')?.focus(),
      )
      return
    }
    if (
      entry?.steps &&
      JSON.stringify(entry.steps) !== JSON.stringify(draft.steps) &&
      ui.data.progress[id]?.length
    ) {
      if (!confirm('操作步骤已变化。保存后将重置这份 SOP 的执行进度，继续吗？')) return
      ui.update({ progress: { ...ui.data.progress, [id]: [] } })
    }
    ui.save(draft)
  }
  const required = choice === 'Skill' || choice === '提示词'
  return (
    <form
      className="compose"
      onSubmit={save}
      onChange={() => {
        setError('')
        onDirty()
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.currentTarget.requestSubmit()
        }
      }}
    >
      <div className="compose-header">
        <h2 id="dialog-title">
          {entry ? '编辑' + entry.kind : source ? '整理成资产' : '新建' + choice}
        </h2>
        {!entry && (
          <select
            aria-label="资产类型"
            value={choice}
            onChange={(e) => {
              choose(e.target.value as Kind)
              onDirty()
            }}
          >
            {kinds.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        )}
      </div>
      <div className="editor-tabs">
        <b>编辑内容</b>
        <button
          type="button"
          className="mobile-edit"
          aria-pressed={mobileEdit}
          onClick={() => setMobileEdit(true)}
        >
          <FilePenLine />
          编辑
        </button>
        {source && (
          <button
            type="button"
            aria-pressed={preview === '原文'}
            onClick={() => {
              setPreview('原文')
              setMobileEdit(false)
            }}
          >
            <BookOpenText />
            原文
          </button>
        )}
        <button
          type="button"
          aria-pressed={preview === '预览'}
          onClick={() => {
            setPreview('预览')
            setMobileEdit(false)
          }}
        >
          <Eye />
          预览
        </button>
        <button
          type="button"
          aria-pressed={preview === '源码'}
          onClick={() => {
            setPreview('源码')
            setMobileEdit(false)
          }}
        >
          <CodeXml />
          源码
        </button>
      </div>
      <div className={'compose-grid ' + (mobileEdit ? 'write' : 'check')}>
        <div className="fields">
          <label>
            标题
            <input
              autoFocus
              data-first
              aria-label="标题"
              value={title}
              placeholder="给这次实践起一个容易找到的名字"
              onChange={(e) => setTitle(e.target.value)}
              aria-invalid={!!error && !draft.title}
            />
          </label>
          {asset && (
            <>
              <label>
                一句话概括
                <input
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="可选，留空会自动摘取正文"
                />
              </label>
              <fieldset>
                <legend>适用场景</legend>
                <div className="topic-pick">
                  {scenes.map((s) => (
                    <button
                      type="button"
                      key={s}
                      aria-pressed={topics.includes(s)}
                      onClick={() => {
                        onDirty()
                        setTopics(topics.includes(s) ? topics.filter((x) => x !== s) : [...topics, s])
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="double">
                <label>
                  工具
                  <input
                    list="tool-choices"
                    onChange={(e) => setTools(e.target.value)}
                    value={tools}
                    placeholder="如 Codex，多个用逗号"
                  />
                </label>
                <datalist id="tool-choices">
                  {toolChoices.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <label>
                  标签
                  <input
                    onChange={(e) => setTags(e.target.value)}
                    value={tags}
                    placeholder="多个用逗号分隔"
                  />
                </label>
              </div>
              {choice === 'SOP' && (
                <label>
                  操作步骤
                  <textarea
                    aria-label="操作步骤"
                    rows={4}
                    value={steps}
                    aria-invalid={!!error && !draft.steps?.length}
                    onChange={(e) => setSteps(e.target.value)}
                    placeholder="每行写一个步骤，保存后可以逐项勾选"
                  />
                </label>
              )}
              <label>
                {choice === 'Skill'
                  ? 'SKILL.md 内容'
                  : choice === '提示词'
                    ? '提示词内容'
                    : '复用文本（选填）'}
                <textarea
                  aria-label={
                    choice === 'Skill'
                      ? 'SKILL.md 内容'
                      : choice === '提示词'
                        ? '提示词内容'
                        : '复用文本（选填）'
                  }
                  rows={required ? 6 : 3}
                  aria-invalid={!!error && required && !draft.snippet}
                  value={snippet}
                  onChange={(e) => setSnippet(e.target.value)}
                  placeholder={
                    choice === 'Skill'
                      ? '粘贴带名称、触发条件和步骤的 Skill 源码'
                      : '用 {{材料}} 标记每次复用时要填写的位置'
                  }
                />
              </label>
            </>
          )}
          <label>
            {asset ? '正文 · Markdown' : '随手记内容'}
            <textarea
              aria-label={asset ? '正文 · Markdown' : '随手记内容'}
              value={body}
              aria-invalid={!!error && !body.trim() && !required && choice !== 'SOP'}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              placeholder={choice === '随手记' ? '写下这次实践…' : placeholders[choice]}
            />
          </label>
        </div>
        <div className="preview">
          {preview === '原文' && source ? (
            <>
              <small>原文只读 · 保存后自动关联</small>
              <h3>{source.title}</h3>
              <p className="original">{source.body}</p>
              <button
                type="button"
                className="link"
                onClick={() => {
                  setBody(body ? body + '\n\n' + source.body : source.body)
                  onDirty()
                  setPreview('预览')
                  setMobileEdit(true)
                }}
              >
                <ArrowLeft />
                引用到正文
              </button>
            </>
          ) : preview === '源码' ? (
            <pre>{text}</pre>
          ) : (
            <>
              <h3>{draft.title || '未命名'}</h3>
              {summary && <p className="lead">{summary}</p>}
              <small>{[...draft.scenes, ...draft.tools, ...draft.tags].join(' · ')}</small>
              {draft.steps?.map((s, i) => (
                <div className="step-preview" key={i}>
                  <span>{i + 1}</span>
                  {s}
                </div>
              ))}
              {draft.snippet && <pre className="source">{draft.snippet}</pre>}
              <Paper
                text={body || (!draft.snippet && !draft.steps?.length ? '预览会随输入更新。' : '')}
              />
            </>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="dialog-foot">
        <small>只保存到{modeNames[ui.mode]}，请先脱敏</small>
        <button type="button" className="secondary" onClick={cancel}>
          取消
        </button>
        <button type="submit" className="primary">
          <Check />
          保存{source ? '并关联原文' : ''}
        </button>
      </div>
    </form>
  )
}
