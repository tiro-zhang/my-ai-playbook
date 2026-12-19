import { type ReactNode, type Ref } from 'react'
import { type Fields as Metadata, setFields, setState } from '../shared/markdown.mjs'
import { type Kind } from './model'
import { useScenes } from './Scenes'
import { isMaterial, materialSection, textBlock } from '../shared/materials.mjs'

export type FormValues = {
  summary: string
  steps: string
  snippet: string
  metadata: Partial<Metadata>
  state?: string
  customFolder?: boolean
  reference?: string
  checkedAt?: string
}
export const emptyForm = (): FormValues => ({ summary: '', steps: '', snippet: '', metadata: {} })
export function stepLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:(?:[-+*]|\d+[.)])\s+)?(?:\[[xX ]\]\s+)?/, ''))
    .filter(Boolean)
}
export function composeAsset(category: Kind, form: FormValues, body: string) {
  const steps = category === 'sop' ? stepLines(form.steps) : []
  const first = '# {{title}}'
  const header = Object.keys(form.metadata).length ? setFields(first, form.metadata) : first
  const material = isMaterial(category)
  const rule = category === 'rules'
  const parts = [header]
  if (material) {
    parts.push(
      rule ? '## 适用范围' : '## 背景范围',
      form.summary.trim(),
      materialSection(form.snippet),
    )
    if (rule) parts.push('## 例外与核对条件')
    else
      parts.push(
        '## 资料来源',
        form.reference?.trim() || '',
        '## 最近核对时间',
        form.checkedAt || '',
        ...(body.trim() ? ['## 备注'] : []),
      )
  } else parts.push(form.summary.trim())
  if (steps.length) parts.push('## 操作步骤\n\n' + steps.map((s) => '- [ ] ' + s).join('\n'))
  if (!material && form.snippet.trim())
    parts.push(
      '## ' +
        (category === 'prompts' ? '可直接复制的提示词' : '复用文本') +
        '\n\n' +
        textBlock(form.snippet),
    )
  if (body.trim()) parts.push(body)
  let result = parts.filter(Boolean).join('\n\n')
  if (form.state) result = setState(result, form.state)
  return result
}

export function AssetFields({
  kind,
  form,
  change,
  children,
  scenes,
  snippetInput,
}: {
  kind: Kind
  form: FormValues
  change: (value: Partial<FormValues>) => void
  children: ReactNode
  scenes: string[]
  snippetInput?: Ref<HTMLTextAreaElement>
}) {
  const { names: sceneNames } = useScenes()
  const prompt = kind === 'prompts'
  const material = isMaterial(kind)
  const rule = kind === 'rules'
  const summary = rule ? '适用范围' : material ? '背景范围' : '一句话概括'
  const snippet = rule
    ? '规则正文'
    : material
      ? '背景正文'
      : prompt
        ? '提示词内容'
        : '复用文本（选填）'
  return (
    <div className="asset-fields">
      <label>
        {summary}
        <input
          aria-label={summary}
          placeholder={
            rule
              ? '适用于哪些任务或项目'
              : material
                ? '这份资料涉及的项目、业务或人群'
                : '可选，简要说明什么时候用'
          }
          value={form.summary}
          onChange={(e) => change({ summary: e.target.value })}
        />
      </label>
      <div className="topic-pick" role="group" aria-label="常用场景">
        {sceneNames.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={scenes.some((x) => x.toLowerCase() === name.toLowerCase())}
            onClick={() =>
              change({
                metadata: {
                  ...form.metadata,
                  scenes: scenes.some((x) => x.toLowerCase() === name.toLowerCase())
                    ? scenes.filter((x) => x.toLowerCase() !== name.toLowerCase())
                    : [...scenes, name],
                },
              })
            }
          >
            {name}
          </button>
        ))}
      </div>
      {kind === 'sop' && (
        <label>
          操作步骤
          <textarea
            aria-label="操作步骤"
            rows={4}
            value={form.steps}
            placeholder="每行一个步骤，保存后可逐项勾选"
            onChange={(e) => change({ steps: e.target.value })}
          />
        </label>
      )}
      {(material || prompt || kind === 'sop') && (
        <label>
          {snippet}
          <textarea
            ref={snippetInput}
            aria-label={snippet}
            rows={prompt || material ? 7 : 3}
            value={form.snippet}
            placeholder={
              material
                ? '只填写要复制的文字，保留换行、示例和 {{变量}}'
                : '用 {{材料}} 标记每次复用时要填写的位置'
            }
            onChange={(e) => change({ snippet: e.target.value })}
          />
        </label>
      )}
      {kind === 'contexts' && (
        <>
          <label>
            资料来源
            <input
              aria-label="资料来源"
              value={form.reference || ''}
              placeholder="未知可留空"
              onChange={(e) => change({ reference: e.target.value })}
            />
          </label>
          <label>
            最近核对时间
            <input
              aria-label="最近核对时间"
              type="date"
              value={form.checkedAt || ''}
              onChange={(e) => change({ checkedAt: e.target.value })}
            />
          </label>
        </>
      )}
      <label>
        {rule ? '例外与核对条件' : material ? '备注' : '正文 · Markdown'}
        {children}
      </label>
      {!material && !prompt && kind !== 'sop' && (
        <label>
          {snippet}
          <textarea
            aria-label={snippet}
            rows={3}
            value={form.snippet}
            placeholder="可填写需要单独复制的内容，支持 {{变量}}"
            onChange={(e) => change({ snippet: e.target.value })}
          />
        </label>
      )}
    </div>
  )
}
