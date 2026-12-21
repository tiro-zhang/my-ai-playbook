import { useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react'
import { api, labels, statuses, types, title, type Data, type Note, type Kind } from './model'
import {
  inspect,
  relative,
  relocateLinks,
  setState,
  setFields,
  facets,
  unique,
} from '../shared/markdown.mjs'
import { AssetFields, composeAsset, emptyForm, stepLines, type FormValues } from './AssetFields'
import { useScenes } from './Scenes'
import { facetValue, parseValues } from '../shared/scenes.mjs'
import { Dialog, Preview } from './Reader'
import { useDraft, stage, type Fields, type Stored } from './useDraft'
import { editFields, groups, isMaterial, nameIssue, templates } from '../shared/materials.mjs'

export type Edit = {
  category: Kind
  guided?: boolean
  note?: Note
  original?: Note
  stored?: Stored
}
interface Props extends Edit {
  data: Data
  close: () => void
  saved: (path: string, warning?: string) => void
  copy: (text: string) => void
  refresh: () => Promise<unknown>
  offline: string
}

function setup(data: Data, { note, original, category, stored, guided }: Edit): Fields {
  if (stored) return stored.fields
  if (note) return editFields(category, title(note), note.path, note.revision, note.content)
  let template = category === 'inbox' ? '' : data.templates[templates[category]] || ''
  const useFields = guided || (isMaterial(category) && !template)
  const form = useFields && !['skills', 'inbox'].includes(category) ? emptyForm() : undefined
  if (category === 'skills')
    template = template.replace(
      /^---[\s\S]*?\n---/,
      '---\nname: {{name}}\ndescription: 说明能力及触发场景\n---',
    )
  return {
    category,
    name: original ? title(original) : '',
    form,
    text: form ? '' : template.replace(/^# .*/m, '# {{title}}'),
    folder: isMaterial(category)
      ? '项目'
      : !form &&
          ['prompts', 'sop', 'tools'].includes(category) &&
          data.folders[category].length === 1
        ? data.folders[category][0] || ''
        : '',
    slug: '',
    source: original && {
      path: original.path,
      revision: original.revision,
      content: original.content,
    },
  }
}
function targetPath({ name, category, folder, slug, path }: Fields) {
  return (
    path ||
    (category === 'skills'
      ? 'skills/' + slug + '/SKILL.md'
      : [category, folder.trim(), name.trim() + '.md'].filter(Boolean).join('/'))
  )
}
function render(f: Fields) {
  const { name, category, slug, text, source } = f
  const path = targetPath(f)
  let content = f.form ? composeAsset(category, f.form, text) : text
  if (!f.path) {
    if (category === 'inbox') content = f.duplicate ? text : '# ' + name.trim() + '\n\n' + text
    else {
      // Only substitute the template's initial heading, never a sample or a fenced variable.
      content = content.replace(
        /^((?:---\r?\n[\s\S]*?\r?\n---\r?\n)?(?:[ \t]*\r?\n|<!-- playbook:v1 .* -->\r?\n)*)# \{\{title\}\}(?=\r?$|\r?\n)/,
        (_, prefix) => prefix + '# ' + (name.trim() || '未命名'),
      )
      if (category === 'skills')
        content = content.replace(
          /^(---\r?\n(?:(?!---\r?\n)[^\n]*\n)*?)name: \{\{name\}\}(?=\r?\n)/,
          (_, prefix) => prefix + 'name: ' + slug,
        )
      if (source && !inspect(path, content).sources.includes(source.path))
        content += '\n\n[收件箱原文](' + relative(path, source.path) + ')\n'
    }
  }
  return { path, content }
}
function MultiValue({
  label,
  options,
  values,
  change,
  disabled,
}: {
  label: string
  options: string[]
  values: string[]
  change: (v: string[]) => void
  disabled: boolean
}) {
  const [input, set] = useState<string>()
  return (
    <label>
      {label}
      <input
        aria-label={label}
        disabled={disabled}
        list={'options-' + label}
        placeholder="多个用逗号分隔"
        value={input ?? values.map(facetValue).join('，')}
        onChange={(e) => {
          set(e.target.value)
          change(parseValues(e.target.value))
        }}
        onBlur={() => set(undefined)}
      />
      <datalist id={'options-' + label}>
        {options.map((x) => (
          <option key={x} value={facetValue(x)} />
        ))}
      </datalist>
    </label>
  )
}
export function Editor(props: Props) {
  const { category: k, stored, data, close, saved, copy, refresh, offline } = props
  const { names: sceneNames } = useScenes()
  const [initial] = useState(() => setup(data, props))
  const {
    fields: f,
    change,
    persist,
    discard,
    pending,
    status,
    ref,
    failure,
  } = useDraft(initial, stored)
  const { path, content } = render(f)
  const info = inspect(path, content)
  const latest = data.notes.find((n) => n.path === f.path)
  const conflict = !!f.path && latest?.revision !== f.base
  const sourceStale =
    f.source && data.notes.find((n) => n.path === f.source?.path)?.revision !== f.source.revision
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pane, setPane] = useState(f.source ? '原文' : '预览')
  const [editing, setEditing] = useState(true)
  const [confirmed, confirmState] = useState<{ path: string; content: string; stamp?: string }>()
  const [leaving, setLeaving] = useState(false)
  const quick = k === 'inbox' && !f.path && !f.duplicate
  const input = useRef<HTMLTextAreaElement>(null)
  const snippetInput = useRef<HTMLTextAreaElement>(null)
  const locked = useRef(false)
  const inserted = useRef<'snippet' | 'body' | null>(null)
  // Place the caret during this render. A later frame could steal the user's next field.
  useLayoutEffect(() => {
    if (!inserted.current) return
    const field = (inserted.current === 'snippet' ? snippetInput : input).current
    inserted.current = null
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  })
  function changeFolder(folder: string, form = f.form) {
    const next = targetPath({ ...f, folder })
    const text =
      f.source && path.split('/').length !== next.split('/').length
        ? relocateLinks(f.text, path, next)
        : f.text
    change({ folder, form, text })
  }
  function updateForm(patch: Partial<FormValues>) {
    const form = { ...f.form!, ...patch }
    // Suggest an existing matching directory until the user picks or clears one manually.
    if (patch.metadata && !form.customFolder && !isMaterial(k)) {
      const values =
        k === 'tools'
          ? form.metadata.tools
          : ['prompts', 'sop'].includes(k)
            ? form.metadata.scenes
            : undefined
      const match = values
        ?.map((v) => data.folders[k].find((dir) => dir.toLowerCase() === v.toLowerCase()))
        .find(Boolean)
      changeFolder(match || '', form)
    } else change({ form })
  }
  function leave() {
    if (busy) return
    if (pending || ref) setLeaving(true)
    else close()
  }
  async function run(task: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError((e as Error).message)
      if ((e as { status: number }).status === 409) await refresh()
    } finally {
      setBusy(false)
      locked.current = false
    }
  }
  async function verify(fields: Fields) {
    const candidate = render(fields)
    const stamp = fields.path
      ? (
          await api<{ stamp: string }>('history/list', {
            libraryId: data.libraryId,
            path: fields.path,
          })
        ).stamp
      : undefined
    if (!confirm('请确认已实际验证当前内容，结果和条件已记录。Skill 的验证包括脚本和资源。')) return
    const proof = { ...candidate, stamp }
    confirmState(proof)
    return proof
  }
  function chooseState(value: string) {
    const patch = f.form ? { form: { ...f.form, state: value } } : { text: setState(f.text, value) }
    if (value !== '已验证') {
      confirmState(undefined)
      change(patch)
      return
    }
    void run(async () => {
      if (await verify({ ...f, ...patch })) change(patch)
    })
  }
  function save() {
    if (isMaterial(k)) {
      const issue = !f.path && nameIssue(f.name.trim())
      if (issue) return setError(issue)
      if (f.form && !f.form.snippet.trim())
        return setError(k === 'rules' ? '请填写规则正文' : '请填写背景正文')
    }
    if (!f.path && (!f.name.trim() || /[\\/\n\r]/.test(f.name)))
      return setError('请输入标题，不能包含斜杠')
    if (!f.path && k === 'skills' && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug))
      return setError('请填写 Skill 标识，例如 meeting-actions')
    if (f.form && k === 'sop' && !stepLines(f.form.steps).length)
      return setError('请填写至少一个操作步骤。')
    if (f.form && k === 'prompts' && !f.form.snippet.trim()) return setError('请填写提示词内容。')
    if (!f.text.trim() && !f.form?.snippet.trim() && !f.form?.steps.trim())
      return setError('请先填写内容')
    if (conflict) return setError('文件已变化，请先处理版本冲突。')
    if (sourceStale) return setError('原记录有变化，请重新核对原文。')
    if (f.source && !info.sources.includes(f.source.path))
      return setError('来源链接不在独立段落，请检查未闭合的代码块。')
    void run(async () => {
      let verification
      if (
        k !== 'inbox' &&
        info.state === '已验证' &&
        (latest?.info.state !== '已验证' || confirmed)
      ) {
        const proof =
          confirmed?.path === path && confirmed.content === content ? confirmed : await verify(f)
        if (!proof) return
        verification = { libraryId: data.libraryId, stamp: proof.stamp }
      }
      const draft = await persist()
      const result = await api<{ path: string; warning?: string }>('save', {
        path,
        content,
        revision: f.base,
        draft,
        verification,
      })
      saved(path, result.warning)
    })
  }
  function normalize(text: string) {
    return f.text.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text
  }
  function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const file = e.clipboardData.files[0]
    if (!file) return
    e.preventDefault()
    const { selectionStart: a, selectionEnd: b, value } = e.currentTarget
    void run(async () => {
      const link = await stage(file, persist)
      change({ text: normalize(value.slice(0, a) + link + value.slice(b)) })
      setPane('预览')
      requestAnimationFrame(() => {
        input.current?.focus()
        input.current?.setSelectionRange(a + link.length, a + link.length)
      })
    })
  }
  function saveAs() {
    const slug = k === 'skills' ? f.slug + '-copy' : f.slug
    const text = k === 'skills' ? f.text.replace(/^name:[^\r\n]+/m, 'name: {{name}}') : f.text
    change({
      duplicate: true,
      path: undefined,
      base: undefined,
      name: f.name + '-副本',
      slug,
      text,
    })
    setError('')
  }
  const bodyInput = (
    <textarea
      ref={input}
      className={quick ? 'quick' : ''}
      aria-label={f.form && isMaterial(k) ? (k === 'rules' ? '例外与核对条件' : '备注') : '正文'}
      placeholder={f.form && isMaterial(k) ? '选填，不随正文复制' : '记下你的做法、结果和疑问…'}
      value={f.text}
      onChange={(e) => change({ text: normalize(e.target.value) })}
      onPaste={paste}
      rows={6}
    />
  )
  return (
    <Dialog wide={!quick} close={leave}>
      <div
        className={'workspace ' + (quick ? 'short' : 'long')}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            save()
          }
        }}
      >
        <h2>
          {quick ? '快速记录' : (f.path ? '编辑' : f.source ? '整理为' : '新建') + types[k].name}{' '}
          <small role="status">{status}</small>
        </h2>
        <fieldset disabled={busy}>
          <div className="settings">
            {!f.path && (
              <label>
                标题
                <input
                  data-first
                  autoFocus
                  aria-label="标题"
                  placeholder="给这条经验起个名字"
                  value={f.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
            )}
            {!f.path &&
              !quick &&
              (k === 'skills' ? (
                <label>
                  Skill 标识
                  <input
                    aria-label="Skill 标识"
                    placeholder="meeting-actions"
                    value={f.slug}
                    onChange={(e) => change({ slug: e.target.value })}
                  />
                </label>
              ) : isMaterial(k) ? (
                <label>
                  分类
                  <select
                    aria-label="分类"
                    value={f.folder}
                    onChange={(e) => changeFolder(e.target.value)}
                  >
                    {unique([...groups[k], ...(data.folders[k] || [])]).map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                    <option value="">未分类</option>
                  </select>
                </label>
              ) : (
                <label>
                  存放目录
                  <input
                    aria-label="存放目录"
                    list="dirs"
                    placeholder="可留空"
                    value={f.folder}
                    onChange={(e) =>
                      changeFolder(e.target.value, f.form && { ...f.form, customFolder: true })
                    }
                  />
                  <datalist id="dirs">
                    {data.folders[k].map((x) => (
                      <option value={x} key={x} />
                    ))}
                  </datalist>
                </label>
              ))}
            {k !== 'inbox' && (
              <>
                {facets.map((key) => (
                  <MultiValue
                    key={key}
                    label={labels[key]}
                    values={info[key]}
                    options={
                      key === 'scenes' ? sceneNames : unique(data.notes.flatMap((n) => n.info[key]))
                    }
                    disabled={!!info.warning}
                    change={(v) =>
                      f.form
                        ? updateForm({ metadata: { ...f.form.metadata, [key]: unique(v) } })
                        : change({ text: setFields(f.text, { [key]: v }) })
                    }
                  />
                ))}
                <label>
                  验证状态
                  <select
                    aria-label="验证状态"
                    value={info.state}
                    onChange={(e) => chooseState(e.target.value)}
                  >
                    {statuses.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
          {k !== 'inbox' && latest?.info.state === '已验证' && info.state === '已验证' && (
            <div className="proof-control">
              <button
                className="link"
                type="button"
                onClick={() => {
                  if (confirmed) confirmState(undefined)
                  else
                    void run(async () => {
                      await verify(f)
                    })
                }}
              >
                {confirmed ? '取消本次验证' : '重新确认验证'}
              </button>
              <span>
                {confirmed ? '保存时记录本次验证依据。' : '如已实际验证新版，可在保存时更新依据。'}
              </span>
            </div>
          )}
          <small className="target">
            保存到{' '}
            {!f.path && !f.name.trim() && k !== 'skills' ? path.slice(0, -3) + '〈标题〉.md' : path}
            {f.source && '　·　原文 ' + f.source.path}
            {k === 'rules' && '　·　仅保存库内副本，选择全局也不会启用规则'}
            {k === 'contexts' && '　·　复制时只取背景正文'}
          </small>
          {info.warning && <p role="alert">{info.warning}</p>}
          {conflict && (
            <div className="notice">
              版本冲突 ·{' '}
              {latest ? '文件已被外部修改，左侧保留我的草稿。' : '原路径已移走或不可用。'}
              {latest && (
                <button
                  className="link"
                  onClick={() => {
                    change({ base: latest.revision })
                    setError('请在草稿中手动合并，再明确保存。')
                  }}
                >
                  以磁盘版为基准手动合并
                </button>
              )}
              <button className="link" onClick={saveAs}>
                另存为
              </button>
            </div>
          )}
          {sourceStale && (
            <p role="alert">
              原记录已移走或更新。
              {data.notes.some((n) => n.path === f.source?.path) && (
                <button
                  className="link"
                  onClick={() => {
                    const n = data.notes.find((n) => n.path === f.source?.path)!
                    change({ source: { path: n.path, content: n.content, revision: n.revision } })
                    setPane('原文')
                    setEditing(false)
                  }}
                >
                  载入最新原文核对
                </button>
              )}
            </p>
          )}
          {!quick && (
            <div className="viewTabs">
              <b>
                {conflict
                  ? '我的草稿'
                  : f.form
                    ? '编辑内容'
                    : k === 'skills'
                      ? 'SKILL.md 内容'
                      : 'Markdown'}
              </b>
              <button
                className={'editTab ' + (editing ? 'on' : '')}
                onClick={() => setEditing(true)}
              >
                编辑
              </button>
              {(conflict ? ['磁盘最新内容'] : [...(f.source ? ['原文'] : []), '预览', '源码']).map(
                (tab) => (
                  <button
                    className={conflict || pane === tab ? 'on' : ''}
                    key={tab}
                    onClick={() => {
                      setEditing(false)
                      setPane(tab)
                    }}
                  >
                    {tab}
                  </button>
                ),
              )}
            </div>
          )}
          <div className={'panes ' + (editing ? 'writing' : 'viewing')}>
            {f.form ? (
              <AssetFields
                form={f.form}
                kind={k}
                scenes={info.scenes}
                change={updateForm}
                snippetInput={snippetInput}
              >
                {bodyInput}
              </AssetFields>
            ) : (
              bodyInput
            )}
            {!quick && (
              <div className="proof">
                {conflict ? (
                  <pre>{latest?.content || '文件不可用'}</pre>
                ) : pane === '原文' && f.source ? (
                  <div className="source-block">
                    <small>原文只读 · 保存后自动关联</small>
                    <Preview {...f.source} />
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        const source = f.source!
                        const reusable = isMaterial(k) && f.form
                        if (reusable) {
                          const previous = reusable.snippet
                          updateForm({
                            snippet: previous + (previous ? '\n\n' : '') + source.content,
                          })
                        } else {
                          const quote = relocateLinks(source.content, source.path, path)
                            .trim()
                            .split(/\r?\n/)
                            .map((line) => '> ' + line)
                            .join('\n')
                          change({ text: normalize(f.text + (f.text ? '\n\n' : '') + quote) })
                        }
                        setPane('预览')
                        setEditing(true)
                        inserted.current = reusable ? 'snippet' : 'body'
                      }}
                    >
                      {k === 'rules'
                        ? '带入规则正文'
                        : k === 'contexts'
                          ? '带入背景正文'
                          : '引用到正文'}
                    </button>
                  </div>
                ) : pane === '源码' ? (
                  <pre>{content}</pre>
                ) : (
                  <Preview path={path} content={content} draft={ref?.id} />
                )}
              </div>
            )}
          </div>
          {quick && f.text.includes('draft-image/') && (
            <div className="thumbs">
              <Preview path={path} content={content} draft={ref?.id} />
            </div>
          )}
          <small>
            粘贴前请给文字和截图脱敏。草稿在本机明文暂存，静态 PNG、JPEG、WebP 每张最多 4 MiB。
          </small>
          {offline && (
            <p role="alert">
              {offline}
              <button className="link" onClick={refresh}>
                重试读取
              </button>
            </p>
          )}
          {failure && (
            <p role="alert">
              暂存失败，尚未保存 · {failure}{' '}
              <button onClick={() => run(persistAndStay)} className="link">
                重试暂存
              </button>
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {leaving && (
            <div className="notice">
              尚未正式保存。放弃将删除这份草稿和暂存图。
              <button className="link" onClick={() => setLeaving(false)}>
                继续编辑
              </button>
            </div>
          )}
          <footer>
            <button onClick={() => copy(content)}>复制草稿</button>
            <button
              onClick={() => {
                if (confirm('确认放弃这份草稿及其暂存图片？'))
                  void run(async () => {
                    await discard()
                    close()
                  })
              }}
            >
              放弃草稿
            </button>
            <button
              onClick={() =>
                run(async () => {
                  await persist()
                  close()
                })
              }
            >
              保留草稿退出
            </button>
            <button className="primary" onClick={save}>
              {quick ? '保存到收件箱' : '保存'}
            </button>
          </footer>
        </fieldset>
      </div>
    </Dialog>
  )
  async function persistAndStay() {
    await persist()
  }
}
