// What the panel shows, from what the system and Robosled answer. No input or output here.

export type Level = 'normal' | 'tight' | 'critical'
/** `compressedMib`: what the memory takes that the Mac has squeezed; no app's own figure has it. */
export type Memory = { totalMib: number; usedMib: number; swapMib: number; compressedMib: number; level: Level }
export type Proc = { pid: number; ppid: number; rssMib: number; name: string; agent?: string }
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
  /** The most a new command could start with now, 0 when it would wait; undefined without Robosled. */
  admitsMib?: number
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
const INTERPRETER = /^(node|bun|deno|python[\d.]*|ruby)$/i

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

const base = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** One line, without control characters or marks that turn the text around. */
function clean(text: unknown, fallback = ''): string {
  if (typeof text !== 'string') return fallback
  const line = text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  return (line.length > 80 ? `${line.slice(0, 79)}…` : line) || fallback
}

/** What `ps` is asked for: the kernel's name of a program, and the name the program gives itself. The
 *  repeated number stands between them, since both may hold spaces. */
export const COLUMNS = 'pid=,ppid=,rss=,ucomm=,ppid=,comm='
const lines = (table: string) => each(table, /^\s*(\d+)\s+(\d+)\s+(\d+) (.*?) +\2 (.*)$/s)
/** Line by line, by "\n" alone: a name may hold what a pattern's `m` also takes for the end of a line. */
const each = (text: string, pattern: RegExp) => text.split('\n').map((line) => pattern.exec(line)).filter((m) => m !== null)

/** The processes whose script says more than their own name. */
export const interpreters = (table: string): number[] => lines(table).filter((m) => INTERPRETER.test(m[4])).map((m) => Number(m[1]))

/** The script each interpreter runs, from `ps -o pid=,args=`. Of the arguments only that file's name is kept, and
 *  only where it is plainly a file: a word may be anything, a secret too. */
export function scriptNames(args: string): Map<number, string> {
  const found = new Map<number, string>()
  for (const [, pid, program, file] of each(args, /^\s*(\d+)\s+(\S+)\s+(?:--[\w-]+=\S+\s+)*([^-\s]\S*)/)) {
    if (INTERPRETER.test(base(program)) && /\/\.?bin\/[^/]+$|\.([cm]?[jt]sx?|py|rb)$/.test(file)) found.set(Number(pid), clean(base(file).replace(/\.([cm]?[jt]sx?|py|rb)$/, '')))
  }
  return found
}

/** A program can call itself anything, its arguments included (npm does). So what it says is used only for
 *  its app's folder, an agent's exact name, or the end of a name that the kernel cut at 16 bytes. */
export function parsePs(table: string, scripts: Map<number, string>): Proc[] {
  return lines(table).map(([, pid, ppid, rss, kernel, own]) => {
    const short = kernel.replace(/\uFFFD+$/, ''), said = base(own.trimEnd()), script = scripts.get(Number(pid)) || undefined
    const cut = new TextEncoder().encode(short).length > 12 && said.startsWith(short) && /^[\p{L}\p{N}_.-]*$/u.test(said.slice(short.length))
    const name = cut ? said : short, agent = AGENTS[short] ?? AGENTS[said] ?? AGENTS[script ?? '']
    const app = own.startsWith('/') && said.startsWith(short) && !/ [-/]/.test(own) ? /\/([^/]+)\.app\//.exec(own)?.[1] : undefined
    return { pid: Number(pid), ppid: Number(ppid), rssMib: Number(rss) / 1024, name: clean(agent ?? app ?? APPS[name] ?? script ?? name, 'unnamed'), ...(agent ? { agent } : {}) }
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

/** The project a folder belongs to, by name; a worktree kept inside a project is that project's. */
export function projectOf(folder: string | undefined): string | undefined {
  return clean(base((folder ?? '').replace(/\/\.[\w-]+\/worktrees\/.*$/, '').replace(/\/+$/, ''))) || undefined
}

/** Each process that an agent is or started, with the outermost agent above it. */
export function agentSessions(procs: Proc[]): Map<number, Proc> {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const found = new Map<number, Proc>()
  for (const p of procs) {
    let root: Proc | undefined
    const seen = new Set<number>()
    for (let q: Proc | undefined = p; q && !seen.has(q.pid); q = byPid.get(q.ppid)) {
      seen.add(q.pid)
      if (q.agent) root = q
    }
    if (root) found.set(p.pid, root)
  }
  return found
}

type Hold = { name: string; label: unknown; pid: number; held_for_s: number; need_mib: number; footprint_mib: number; quiet?: boolean; container?: boolean }
type Ticket = { name: string; label: unknown; pid: number; need_mib: number; waited_s: number; state: string }
type Sent = { id: string; label: unknown; host: unknown; asking?: boolean }
type Status = {
  holds: Hold[]; tickets: Ticket[]; sent: Sent[]; watch?: { level?: string }
  mem: { free_mib: number; admits_mib: number; machine_mib: number; headroom_mib: number } | null
}

/** The document of `robosled status --json` when it has what the rows need; Robosled may add keys. */
function readable(raw: unknown): Status | undefined {
  const d = raw as Record<string, unknown> | null
  const all = (list: unknown, id: string, numbers: string[]): boolean =>
    Array.isArray(list) && list.every((x) => typeof x?.[id] === 'string' && numbers.every((n) => Number.isFinite(x[n])))
  if (d?.schema !== 1 || !all(d.holds, 'name', ['pid', 'held_for_s', 'need_mib', 'footprint_mib']) || !all(d.tickets, 'name', ['pid', 'need_mib', 'waited_s'])) return undefined
  const m = d.mem as Status['mem'], mem = m && [m.free_mib, m.admits_mib, m.machine_mib, m.headroom_mib].every(Number.isFinite) ? m : null
  // `sent` came with a later 1.x.
  return { ...(d as unknown as Status), mem, sent: all(d.sent, 'id', []) ? (d.sent as Sent[]) : [] }
}

const list = (...parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(' · ')

export function view(r: Reading): View {
  const status = r.robosled.state === 'ok' ? readable(r.robosled.status) : undefined
  const sessions = agentSessions(r.procs)
  const agentOf = (pid: number) => sessions.get(pid)?.agent
  const command = (label: unknown) => clean(label, 'a command')

  const jobs = (status?.holds ?? []).map((h): Row => ({
    key: h.name, title: command(h.label), mib: h.footprint_mib,
    detail: list(agentOf(h.pid), duration(h.held_for_s), h.quiet && 'runs alone', h.container && 'without its containers',
      h.need_mib > h.footprint_mib && `may use up to ${size(h.need_mib)}`)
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
    const title = root ? `${root.agent}${project ? ` in ${project}` : ''}` : p.name, groups = root ? agents : apps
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
      detail: list(g.roots.size > 1 && `${g.roots.size} sessions`, g.largest && g.largest.rssMib >= 100 && `largest: ${g.largest.name} ${size(g.largest.rssMib)}`)
    })).concat(left >= 100 ? { key: '/others', title: others, detail: '', mib: Math.round(left) } : [])
  }
  const agentRows = rows(agents, 'Other agents'), appRows = rows(apps, 'Smaller programs')

  const usedMib = status?.mem ? status.mem.machine_mib - status.mem.headroom_mib : r.memory.usedMib
  const named = [...jobs, ...agentRows, ...appRows].reduce((sum, row) => sum + (row.mib ?? 0), 0)
  // Programs count what they share, and files they read: together they can come to more than is in use.
  const unnamed = Math.max(0, usedMib - named), compressed = Math.min(unnamed, r.memory.compressedMib)
  const rest: Row[] = [
    { key: 'compressed', title: 'Compressed memory', detail: 'of all apps and agents, squeezed to make room', mib: Math.round(compressed) },
    { key: 'system', title: 'The system', detail: '', mib: Math.round(unnamed - compressed) }
  ].filter((row) => row.mib >= 100)
  return {
    totalMib: status?.mem?.machine_mib ?? r.memory.totalMib, usedMib, swapMib: r.memory.swapMib, level: r.memory.level, ...(status?.mem ? { admitsMib: status.mem.admits_mib } : {}),
    jobs, waiting, sent, agents: agentRows, apps: appRows, rest,
    robosled: r.robosled.state === 'ok' ? (status ? 'ok' : 'unreadable') : r.robosled.state
  }
}
