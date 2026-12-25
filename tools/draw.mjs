// Draws the trees of tools/tree.mjs as a web page that imitates Orca's controls: the sizes, spacing and
// colours are those of Orca 1.4's default theme, read in its source. Not a screenshot of Orca.
import { readFileSync, writeFileSync } from 'node:fs'

const [, , input, output, scenario, theme] = process.argv
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const px = (v) => (typeof v === 'number' ? `${v}px` : v)

function draw(node) {
  if (typeof node === 'string') return esc(node)
  const p = node.props ?? {}, inner = () => (node.children ?? []).map(draw).join('')
  const data = (o) => Object.entries(o).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')
  switch (node.type) {
    case 'Stack': return `<div class="stack"${data({ gap: p.gap ?? 'none' })}>${inner()}</div>`
    case 'Box': return `<div class="box"${data({ gap: p.gap ?? 'none', justify: p.justify ?? 'start', layout: p.direction ?? 'column', shrink: p.shrink ?? true })} style="width:${px(p.width) ?? 'auto'}">${inner()}</div>`
    case 'Text': return `<span class="text"${data({ size: p.size ?? 'sm', tone: p.muted ? 'muted' : (p.tone ?? 'neutral'), truncate: p.truncate ?? false })}>${inner()}</span>`
    case 'Heading': return `<h${p.level ?? 2}>${inner()}</h${p.level ?? 2}>`
    case 'Badge': return `<span class="badge"><i${data({ tone: p.tone ?? 'neutral' })}></i>${inner()}</span>`
    case 'Progress': return `<div class="progress"><b style="width:${p.value}%"></b></div>`
    case 'Code': return `<code>${inner()}</code>`
    case 'Link': return `<a>${inner()}</a>`
    default: throw new Error(`draw.mjs does not know ${node.type}`)
  }
}

const css = readFileSync(new URL('./orca-look.css', import.meta.url), 'utf8')
const tree = JSON.parse(readFileSync(input, 'utf8'))[scenario]
if (!tree) throw new Error(`no scenario ${scenario}`)
writeFileSync(output, `<!doctype html><meta charset="utf-8"><style>${css}</style><body class="${theme}"><header>What Uses My RAM</header><main>${draw(tree)}</main>`)
