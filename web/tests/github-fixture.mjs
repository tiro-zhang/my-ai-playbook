import { createHash } from 'node:crypto'
import { header } from './transfer-fixture.mjs'
export const url = 'https://github.com/demo/tools'
export function github() {
  const blobs = new Map()
  const tree = []
  const requests = []
  const state = { tree, requests, commit: 'a'.repeat(40), offline: false }
  function add(path, body, mode = '100644') {
    const bytes = Buffer.from(body)
    const sha = createHash('sha1')
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex')
    blobs.set(sha, bytes)
    tree.push({ path, sha, type: 'blob', mode, size: bytes.length })
  }
  add('LICENSE', 'Example license')
  add('one/demo/SKILL.md', header('demo', '示例一\n![图](https://example.invalid/pic.png)'))
  add('one/demo/scripts/run.sh', '#!/bin/sh\nexit 42\n', '100755')
  add('one/demo/img.bin', [0, 200, 255])
  add('one/demo/evals/fixture/SKILL.md', header('fixture'))
  add('two/demo/SKILL.md', header('demo', '另一版本'))
  add('two/demo/readme.md', 'Reference')
  add('other/SKILL.md', '---\nname: other\n---\n# Other')
  async function run(dir, args, { input } = {}) {
    requests.push({ dir, args })
    if (state.offline && ['fetch', 'ls-remote'].includes(args[0]))
      throw Object.assign(new Error('无法读取 GitHub 公开仓库'), { status: 400 })
    switch (args[0]) {
      case 'init':
        return Buffer.alloc(0)
      case 'ls-remote':
        return Buffer.from(
          state.commit +
            '\trefs/heads/main\n' +
            (state.ambiguous ? state.commit + '\trefs/heads/main/one\n' : ''),
        )
      case 'fetch':
        return Buffer.alloc(0)
      case 'rev-parse':
        return Buffer.from(state.commit + '\n')
      case 'ls-tree':
        return Buffer.from(
          state.truncated
            ? 'truncated'
            : tree
                .map(
                  (e) => e.mode + ' ' + e.type + ' ' + e.sha + ' ' + e.size + '\t' + e.path + '\0',
                )
                .join(''),
        )
      case 'cat-file':
        return Buffer.concat(
          input
            .trim()
            .split('\n')
            .flatMap((sha) => {
              if (sha === state.missing) return [Buffer.from(sha + ' missing\n')]
              const data = blobs.get(sha)
              return [Buffer.from(sha + ' blob ' + data.length + '\n'), data, Buffer.from('\n')]
            }),
        )
      default:
        throw Error('unexpected git command')
    }
  }
  return Object.assign(state, { run, add })
}
