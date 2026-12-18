import { useEffect, useRef } from 'react'

// A deterministic pixel landscape, drawn at low resolution so the ink edges stay sharp.
function landscape(c: CanvasRenderingContext2D) {
  let seed = 1206
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  function box(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color
    c.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h))
  }
  const sky = c.createLinearGradient(0, 0, 0, 88)
  sky.addColorStop(0, '#b6b6fa')
  sky.addColorStop(0.65, '#eee2fb')
  sky.addColorStop(1, '#ffdfcf')
  c.fillStyle = sky
  c.fillRect(0, 0, 420, 108)
  for (let i = -13; i <= 13; i++) {
    const r = Math.round(Math.sqrt(179 - i * i))
    box(214 - r, 38 + i, 2 * r, 1, '#fffbe0')
  }
  function cloud(x: number, y: number, size: number) {
    for (let i = -size; i <= size; i++) {
      const h = Math.max(
        0,
        Math.sin(((i / size + 1) * Math.PI) / 2) *
          (size / 4 + Math.sin(i * 0.28) * 2 + Math.cos(i * 0.48) * 1.5),
      )
      box(x + i, y - h, 1, h, '#fff7ffb5')
    }
    box(x - size - 6, y, 2 * size + 9, 1, '#fff8ffac')
    box(x - 5, y + 2, size + 18, 1, '#fff7ffaa')
  }
  cloud(120, 25, 29)
  cloud(344, 21, 39)
  cloud(245, 34, 15)
  cloud(169, 42, 19)
  cloud(404, 37, 31)
  for (let i = 0; i < 26; i++) box(rand() * 410, rand() * 49, 5 + rand() * 20, 1, '#fff8ff55')
  const bird = (x: number, y: number) => {
    box(x, y, 2, 1, '#5a549c')
    box(x + 2, y + 1, 1, 1, '#5a549c')
    box(x + 3, y, 2, 1, '#5a549c')
  }
  bird(165, 21)
  bird(175, 16)
  bird(183, 23)
  bird(287, 11)
  bird(294, 8)
  function ridge(points: number[][], shade: string, light: string, snow: boolean) {
    let noise = 0
    for (let j = 1; j < points.length; j++) {
      const [a, b] = points[j - 1],
        [x, y] = points[j]
      for (let t = a; t < x; t++) {
        noise = noise * 0.78 + rand() * 2 - 1
        const h = Math.round(b + ((y - b) * (t - a)) / (x - a) + noise)
        box(t, h, 1, 90 - h, shade)
        if (snow && h < 57) {
          const len = (57 - h) * (0.6 + rand() * 0.42)
          box(t, h, 1, len, y < b ? '#fff1f5' : '#d9ccf6')
          if (rand() > 0.4) box(t, h + len + 1, 1, rand() * 3, light)
        }
        if (y < b && rand() > 0.15) {
          const depth = rand() * (77 - h)
          for (let z = 0; z < depth; z++)
            box(t - z * 0.74, h + z, 1, 1, snow && h < 51 && z < depth * 0.45 ? '#fff0ef' : light)
        }
      }
    }
  }
  ridge(
    [
      [0, 50],
      [70, 61],
      [122, 39],
      [155, 56],
      [174, 48],
      [205, 64],
      [226, 51],
      [239, 55],
      [265, 31],
      [276, 40],
      [302, 20],
      [325, 45],
      [336, 41],
      [365, 59],
      [397, 33],
      [420, 50],
    ],
    '#9692df',
    '#c1b7f1',
    true,
  )
  ridge(
    [
      [0, 50],
      [90, 51],
      [128, 63],
      [152, 55],
      [185, 69],
      [210, 74],
      [238, 64],
      [248, 67],
      [290, 49],
      [305, 54],
      [342, 40],
      [377, 62],
      [420, 47],
    ],
    '#7979cd',
    '#a59be4',
    false,
  )
  function pine(x: number, y: number, h: number, col: string) {
    box(x, y - h, 1, h, col)
    for (let i = 2; i < h - 1; i++) {
      const w = Math.round(i * 0.16 * (0.65 + rand() * 0.4) * (1 - (i % 5) * 0.092))
      box(x - w, y - h + i, w * 2 + 1, 1, col)
      if (w > 2) box(x - w, y - h + i + 1, 1, 1, col)
    }
  }
  for (let x = 0; x < 420; x++) {
    const y = 81 - Math.abs(x - 209) * 0.09 + Math.sin(x * 0.08) * 2
    box(x, y, 1, 90 - y, '#6464b6')
    if (rand() > 0.45) pine(x, y + 1, rand() * 8, '#6464b6')
  }
  box(0, 81, 420, 27, '#a5aeed')
  for (let i = 0; i < 450; i++)
    box(rand() * 420, 81 + rand() * 27, rand() * 18, 1, rand() > 0.5 ? '#cdc6f5' : '#858ce0')
  for (let i = 0; i < 65; i++)
    box(210 + (rand() - 0.5) * 40, 81 + rand() * 25, rand() * 14, 1, '#ffebe6')
  for (let x = 0; x < 420; x++) {
    const d = Math.abs(x - 202)
    const y = 105 - d * 0.16 + Math.sin(x * 0.043) * 4
    if (d > 86) {
      box(x, y, 1, 110 - y, '#4c4c96')
      if (rand() > 0.58) pine(x, y + 2, rand() * d * 0.14, '#4c4c96')
    }
  }
  for (const x of [320, 332, 367, 380, 391, 410]) pine(x, 89, 20 + rand() * 29, '#33376f')
  // Timber cabin with lit windows and a pitched roof.
  box(336, 74, 27, 14, '#56467f')
  box(337, 75, 12, 13, '#955c87')
  for (let i = 0; i <= 10; i++) {
    box(343 - i, 63 + i, i * 2 + 1, 1, '#593d70')
    box(344 + i, 63 + i, 15, 1, i % 3 ? '#b35b80' : '#974f78')
    box(343 - i, 63 + i, 2, 1, '#ffe2b8')
  }
  box(357, 61, 3, 8, '#4d416c')
  box(356, 60, 5, 2, '#393064')
  box(341, 70, 3, 3, '#ffd098')
  box(340, 79, 4, 9, '#ffbc78')
  for (const x of [351, 357]) box(x, 78, 4, 5, '#ffda8b')
  for (let x = 268; x < 420; x++) {
    const y = 97 + 4 * Math.sin(x * 0.08) - (x - 273) * 0.09
    box(x, y, 1, 110 - y, '#303164')
    if (rand() > 0.7) pine(x, y + 2, rand() * 10, '#303164')
  }
  for (let x = 0; x < 187; x++) {
    const y = 87 + x * 0.105 + Math.sin(x * 0.07) * 2
    box(x, y, 1, 110 - y, '#36396f')
    if (rand() > 0.6) pine(x, y + 2, (190 - x) * rand() * 0.2, '#36396f')
  }
  for (const [x, h] of [
    [316, 32],
    [306, 20],
    [373, 42],
    [389, 59],
    [405, 45],
    [416, 69],
    [102, 44],
    [122, 36],
    [138, 20],
    [161, 13],
  ])
    pine(x, 104, h, '#292c60')
}
export function Landscape() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    landscape(ref.current!.getContext('2d')!)
  }, [])
  return <canvas width="420" height="108" ref={ref} aria-hidden="true" />
}
