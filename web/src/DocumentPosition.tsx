import type { Element, Root } from 'hast'
import type { Place } from './Navigation'
import { visibleBody } from '../shared/markdown.mjs'

// Mark just the matching text node in the rendered tree. Its range must agree with
// the source, otherwise the reader can show the original line without guessing.
export function markPosition(content: string, position: NonNullable<Place['position']>) {
  const body = visibleBody(content)
  const offset = position.offset - (content.length - body.length)
  const end = offset + position.length
  const word = body.slice(offset, end)
  function visit(parent: Root | Element): boolean {
    return parent.children.some((child, i) => {
      const start = child.position?.start.offset,
        last = child.position?.end.offset
      if ((start !== undefined && start > offset) || (last !== undefined && last < end))
        return false
      if (child.type === 'element') return visit(child)
      if (child.type !== 'text' || start === undefined) return false
      const at = offset - start
      if (at < 0 || child.value.slice(at, at + word.length) !== word) return false
      parent.children.splice(
        i,
        1,
        { type: 'text', value: child.value.slice(0, at) },
        {
          type: 'element',
          tagName: 'mark',
          properties: { className: ['located'] },
          children: [{ type: 'text', value: word }],
        },
        { type: 'text', value: child.value.slice(at + word.length) },
      )
      return true
    })
  }
  return () => (tree: Root) => {
    visit(tree)
  }
}

export function LocatedSource({ text, position }: { text: string; position?: Place['position'] }) {
  if (!position || position.offset < 0) return <>{text}</>
  const { offset, length } = position
  return (
    <>
      {text.slice(0, offset)}
      <mark className="located">{text.slice(offset, offset + length)}</mark>
      {text.slice(offset + length)}
    </>
  )
}
