import { build } from 'esbuild'
import { createServer } from 'node:http'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const folder = new URL('../dist/prototype/', import.meta.url)
const page = new URL('index.html', folder)
export async function bundle() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('main.tsx', import.meta.url))],
    target: 'es2022',
    bundle: true,
    minify: true,
    write: false,
    jsx: 'automatic',
    outdir: fileURLToPath(folder),
    legalComments: 'inline',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const script = outputFiles
    .find((f) => f.path.endsWith('.js'))
    .text.replace(/<\/script/gi, '<\\/script')
  const style = outputFiles.find((f) => f.path.endsWith('.css')).text
  const html = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'\">",
    '<title>AI Playbook · 独立体验版</title>',
    '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Cpath fill=%22%23254ff3%22 d=%22M1 4L14 9V30L1 25ZM31 4L18 9V30L31 25Z%22/%3E%3C/svg%3E">',
    '<style>',
    style,
    '</style></head><body><div id="root"></div><script>',
    script,
    '</script></body></html>',
  ].join('')
  mkdirSync(folder, { recursive: true })
  writeFileSync(page, html)
  console.log('独立页面', fileURLToPath(page))
}
// The preview has no route to the project library and accepts no data.
export function preview() {
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    if (
      req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
      !['GET', 'HEAD'].includes(req.method) ||
      !['/', '/index.html'].includes(req.url)
    ) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(req.method === 'HEAD' ? undefined : readFileSync(page))
  })
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await bundle()
  if (!process.argv.includes('--build')) {
    const port = Number(process.env.PREVIEW_PORT || 4323)
    preview().listen(port, '127.0.0.1', () =>
      console.log('AI Playbook 体验版  http://127.0.0.1:' + port),
    )
  }
}
