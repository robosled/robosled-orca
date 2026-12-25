// What the panel shows, from what the system and Robosled answer. No input or output here.

export type Level = 'normal' | 'tight' | 'critical'
/** `compressedMib`: what memory squeezed by a Mac takes; no app's own figure has it. */
export type Memory = { totalMib: number; usedMib: number; swapMib: number; compressedMib?: number; level: Level }
export type Proc = { pid: number; ppid: number; rssMib: number; path: string; script?: string }
export type RobosledAnswer = { state: 'absent' | 'silent' } | { state: 'ok'; status: unknown }
export type Reading = {
  procs: Proc[]
  /** The working folder of each agent, by pid. */
  cwds: Record<number, string>
  memory: Memory
  robosled: RobosledAnswer
}
export type Row = { key: string; title: string; detail: string; mib?: number }
export type View = {
  totalMib: number
  usedMib: number
  swapMib: number
  level: Level
  /** What Robosled would give a new command now; undefined without it. */
  freeMib?: number
  jobs: Row[]
  waiting: Row[]
  sent: Row[]
  agents: Row[]
  apps: Row[]
  /** What takes the rest of the memory in use. */
  rest: Row[]
  robosled: 'absent' | 'silent' | 'unreadable' | 'ok'
}

const SHOWN = 5
const AGENTS: Record<string, string> = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', opencode: 'OpenCode', grok: 'Grok',
  'cursor-agent': 'Cursor', copilot: 'Copilot CLI', amp: 'Amp', aider: 'Aider', droid: 'Droid', goose: 'Goose', qwen: 'Qwen Code'
}
const APPS: Record<string, string> = {
  'com.apple.Virtualization.VirtualMachine': 'Virtual machine',
  'com.apple.WebKit.WebContent': 'Web pages in Safari and other apps',
  mds_stores: 'Spotlight', mds: 'Spotlight', mdworker_shared: 'Spotlight', mdworker: 'Spotlight'
}
/** Programs that run a script, whose name says more than their own. */
export const INTERPRETER = /^(node|bun|deno|python[\d.]*|ruby)$/i

/** GB and MB as Activity Monitor counts them: 1 GB is 1024 MB. */
export function size(mib: number): string {
  if (Math.round(mib) < 1024) return `${Math.round(mib)} MB`
  const gb = mib / 1024
  return `${gb >= 10 && Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds)), min = Math.floor(s / 60), h = Math.floor(min / 60)
  if (s < 60) return `${s} s`
  if (min < 60) return `${min} min`
  if (h < 48) return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`
  return `${Math.floor(h / 24)} d`
}

export const base = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** One line, without control characters or marks that turn the text around. */
function clean(text: unknown, fallback = ''): string {
  if (typeof text !== 'string') return fallback
  const line = text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  return (line.length > 80 ? `${line.slice(0, 79)}…` : line) || fallback
}

/** `ps -o pid=,ppid=,rss=,comm=`, and `pid=,args=` for the script an interpreter runs. Of the
 *  arguments only that file's name is kept: the rest may hold a secret. */
export function parsePs(table: string, args: string): Proc[] {
  const scripts = new Map<number, string>()
  for (const line of args.split('\n')) {
    const [, pid, program, rest] = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line) ?? []
    if (!pid || !INTERPRETER.test(base(program))) continue
    // Only `--name=value` options may stand before it: another one's value could be anything.
    const script = /^(?:--[\w-]+=\S+\s+)*([^-\s]\S*)/.exec(rest)?.[1]
    if (script) scripts.set(Number(pid), clean(base(script).replace(/\.(c|m)?(js|ts)x?$|\.py$|\.rb$/, '')))
  }
  return table.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
    if (!m) return []
    const script = scripts.get(Number(m[1]))
    return [{ pid: Number(m[1]), ppid: Number(m[2]), rssMib: Number(m[3]) / 1024, path: m[4], ...(script ? { script } : {}) }]
  })
}

/** From `vm_stat`, in MiB, as Activity Monitor counts it: in use is app, wired and compressed memory. */
export function parseVmStat(text: string): { usedMib: number; compressedMib: number } | undefined {
  const page = Number(/page size of (\d+) bytes/.exec(text)?.[1])
  const pages = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(text)?.[1])
  const compressed = pages('Pages occupied by compressor')
  const used = pages('Anonymous pages') - pages('Pages purgeable') + pages('Pages wired down') + compressed
  return Number.isFinite(used * page) ? { usedMib: (used * page) / 1048576, compressedMib: (compressed * page) / 1048576 } : undefined
}

export function parseMeminfo(text: string): Memory | undefined {
  const mib = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(text)?.[1]) / 1024
  const total = mib('MemTotal'), available = mib('MemAvailable'), swap = mib('SwapTotal') - mib('SwapFree')
  if (!Number.isFinite(total + available)) return undefined
  const share = available / total
  return { totalMib: total, usedMib: total - available, swapMib: swap || 0, level: share < 0.04 ? 'critical' : share < 0.1 ? 'tight' : 'normal' }
}

/** The project a folder belongs to, by name; a worktree kept inside a project is that project's. */
export function projectOf(folder: string | undefined): string | undefined {
  return clean(base((folder ?? '').replace(/\/\.[\w-]+\/worktrees\/.*$/, '').replace(/\/+$/, ''))) || undefined
}

const agentName = (p: Proc): string | undefined => AGENTS[base(p.path)] ?? (p.script ? AGENTS[p.script] : undefined)

/** Each process that an agent is or started, with the outermost agent above it. */
export function agentSessions(procs: Proc[]): Map<number, Proc> {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const found = new Map<number, Proc>()
  for (const p of procs) {
    let root: Proc | undefined
    const seen = new Set<number>()
    for (let q: Proc | undefined = p; q && !seen.has(q.pid); q = byPid.get(q.ppid)) {
      seen.add(q.pid)
      if (agentName(q)) root = q
    }
    if (root) found.set(p.pid, root)
  }
  return found
}

function appName(p: Proc): string {
  const app = /\/([^/]+)\.app\//.exec(p.path)?.[1], name = base(p.path)
  return clean(app ?? APPS[name] ?? p.script ?? name, 'unnamed')
}

type Hold = { name: string; label: unknown; pid: number; held_for_s: number; need_mib: number; footprint_mib: number; quiet?: boolean; container?: boolean }
type Ticket = { name: string; label: unknown; pid: number; need_mib: number; waited_s: number; state: string }
type Sent = { id: string; label: unknown; host: unknown; asking?: boolean }
type Status = {
  holds: Hold[]; tickets: Ticket[]; sent: Sent[]; watch?: { level?: string }
  mem: { free_mib: number; machine_mib: number; headroom_mib: number } | null
}

/** The document of `robosled status --json` when it has what the rows need; Robosled may add keys. */
function readable(raw: unknown): Status | undefined {
  const d = raw as Record<string, unknown> | null
  const all = (list: unknown, id: string, numbers: string[]): boolean =>
    Array.isArray(list) && list.every((x) => typeof x?.[id] === 'string' && numbers.every((n) => Number.isFinite(x[n])))
  if (d?.schema !== 1 || !all(d.holds, 'name', ['pid', 'held_for_s', 'need_mib', 'footprint_mib']) || !all(d.tickets, 'name', ['pid', 'need_mib', 'waited_s'])) return undefined
  const m = d.mem as Status['mem'], mem = m && [m.free_mib, m.machine_mib, m.headroom_mib].every(Number.isFinite) ? m : null
  // `sent` came with a later 1.x.
  return { ...(d as unknown as Status), mem, sent: all(d.sent, 'id', []) ? (d.sent as Sent[]) : [] }
}

const list = (...parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(' · ')

export function view(r: Reading): View {
  const status = r.robosled.state === 'ok' ? readable(r.robosled.status) : undefined
  const sessions = agentSessions(r.procs)
  const agentOf = (pid: number) => { const root = sessions.get(pid); return root && agentName(root) }
  const command = (label: unknown) => clean(label, 'a command')

  const jobs = (status?.holds ?? []).map((h): Row => ({
    key: h.name, title: command(h.label), ...(h.container ? {} : { mib: h.footprint_mib }),
    detail: list(agentOf(h.pid), duration(h.held_for_s), h.quiet && 'runs alone',
      h.container ? `in containers · ${size(h.need_mib)} set aside` : h.need_mib > h.footprint_mib && `may use up to ${size(h.need_mib)}`)
  }))

  const free = status?.mem?.free_mib, alone = status?.holds.find((h) => h.quiet)
  const tight = jobs.length > 0 && ['yellow', 'red', 'floor'].includes(status?.watch?.level ?? '')
  const why = (t: Ticket, ahead: number): string => {
    if (alone) return `until ${command(alone.label)} ends, which runs alone`
    if (ahead > 0) return `behind ${ahead} other${ahead > 1 ? 's' : ''}`
    if (tight) return 'until memory is less tight'
    return free !== undefined && t.need_mib > free ? `only ${size(free)} is free` : 'starts next'
  }
  const waiting = (status?.tickets ?? []).filter((t) => t.state !== 'dead').map((t, i): Row => ({
    key: t.name, title: command(t.label), mib: t.need_mib, detail: list(agentOf(t.pid), `waiting ${duration(t.waited_s)}`, why(t, i))
  }))
  const sent = (status?.sent ?? []).map((s): Row => ({ key: s.id, title: command(s.label), detail: `${s.asking ? 'asks' : 'runs on'} ${clean(s.host, 'another machine')}` }))

  // What a Robosled command started is in its own row, so it is in no other.
  const byPid = new Map(r.procs.map((p) => [p.pid, p])), holders = new Set(status?.holds.map((h) => h.pid))
  const inJob = (p: Proc): boolean => {
    const seen = new Set<number>()
    for (let q: Proc | undefined = p; q && !seen.has(q.pid); q = byPid.get(q.ppid)) { if (holders.has(q.pid)) return true; seen.add(q.pid) }
    return false
  }
  type Group = { mib: number; roots: Set<number>; largest?: Proc }
  const agents = new Map<string, Group>(), apps = new Map<string, Group>()
  for (const p of r.procs) {
    if (inJob(p)) continue
    const root = sessions.get(p.pid), project = root && projectOf(r.cwds[root.pid])
    const title = root ? `${agentName(root)}${project ? ` in ${project}` : ''}` : appName(p), groups = root ? agents : apps
    const g = groups.get(title) ?? { mib: 0, roots: new Set<number>() }
    g.mib += p.rssMib
    if (root) g.roots.add(root.pid)
    if (root && p.pid !== root.pid && p.rssMib > (g.largest?.rssMib ?? 0)) g.largest = p
    groups.set(title, g)
  }
  const rows = (groups: Map<string, Group>, others: string): Row[] => {
    const sorted = [...groups].sort((a, b) => b[1].mib - a[1].mib), top = sorted.slice(0, SHOWN).filter(([, g]) => g.mib >= 100)
    const left = sorted.slice(top.length).reduce((sum, [, g]) => sum + g.mib, 0)
    return top.map(([title, g]): Row => ({
      key: title, title, mib: Math.round(g.mib),
      detail: list(g.roots.size > 1 && `${g.roots.size} sessions`, g.largest && g.largest.rssMib >= 100 && `largest: ${appName(g.largest)} ${size(g.largest.rssMib)}`)
    })).concat(left >= 100 ? { key: '/others', title: others, detail: '', mib: Math.round(left) } : [])
  }
  const agentRows = rows(agents, 'Other agents'), appRows = rows(apps, 'Smaller programs')

  const usedMib = status?.mem ? status.mem.machine_mib - status.mem.headroom_mib : r.memory.usedMib
  const named = [...jobs, ...agentRows, ...appRows].reduce((sum, row) => sum + (row.mib ?? 0), 0)
  // Programs share memory, and each counts it: together they can come to more than is in use.
  const unnamed = Math.max(0, usedMib - named), compressed = Math.min(unnamed, r.memory.compressedMib ?? 0)
  const rest: Row[] = [
    { key: 'compressed', title: 'Compressed memory', detail: 'of all apps and agents, squeezed to make room', mib: Math.round(compressed) },
    { key: 'system', title: 'The system', detail: '', mib: Math.round(unnamed - compressed) }
  ].filter((row) => row.mib >= 100)
  return {
    totalMib: status?.mem?.machine_mib ?? r.memory.totalMib, usedMib, swapMib: r.memory.swapMib, level: r.memory.level, ...(free === undefined ? {} : { freeMib: free }),
    jobs, waiting, sent, agents: agentRows, apps: appRows, rest,
    robosled: r.robosled.state === 'ok' ? (status ? 'ok' : 'unreadable') : r.robosled.state
  }
}
