import { useState } from 'react'
import { Copy } from 'lucide-react'
import { variablePattern } from './common'
export function Fill({
  title,
  snippet,
  close,
  copy,
  label = '复制提示词',
}: {
  title: string
  snippet: string
  close: () => void
  copy: (text: string, message: string) => void
  label?: string
}) {
  const [values, set] = useState<Record<string, string>>({})
  const re = variablePattern
  const fields = Array.from(new Set([...snippet.matchAll(re)].map((m) => m[1])))
  const prepared = snippet.replace(re, (match, key) =>
    Object.hasOwn(values, key) && values[key].trim() ? values[key] : match,
  )
  const missing = fields.filter((x) => !Object.hasOwn(values, x) || !values[x].trim())
  return (
    <>
      <h2 id="dialog-title">{title}</h2>
      <p className="help">只替换本次使用的变量，模板保持原样。未填项会保留原标记。</p>
      <div className="fill-grid">
        <div className="fields">
          {fields.map((x, i) => (
            <label key={x}>
              {x}
              <textarea
                aria-label={x}
                data-first={i === 0 ? true : undefined}
                rows={i === fields.length - 1 ? 4 : 2}
                placeholder={'填入' + x}
                value={Object.hasOwn(values, x) ? values[x] : ''}
                onChange={(e) => set({ ...values, [x]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="filled-result">
          <h3 className="label-heading">复用预览</h3>
          <pre className="sample">
            {snippet.split(variablePattern).map((part, i) =>
              i % 2 ? (
                <mark key={i} className={missing.includes(part) ? 'waiting' : ''}>
                  {missing.includes(part) ? '{{' + part + '}}' : values[part]}
                </mark>
              ) : (
                part
              ),
            )}
          </pre>
        </div>
      </div>
      <div className="dialog-foot">
        <small>{missing.length ? missing.length + ' 项未填' : '已填完全部变量'}</small>
        <button className="secondary" onClick={close}>
          关闭预览
        </button>
        <button className="primary" onClick={() => copy(prepared, '已复制填入后的文本')}>
          <Copy />
          {label}
        </button>
      </div>
    </>
  )
}
