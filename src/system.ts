// Reads this machine: the system's own tools, and `robosled status --json` where it is installed.
// Runs no shell, writes nothing, sends nothing.
import { execFile } from 'node:child_process'
import { access, constants, readFile, readlink } from 'node:fs/promises'
import { homedir, totalmem } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { agentSessions, base, INTERPRETER, parseMeminfo, parsePs, parseVmStat, type Level, type Memory, type Proc, type Reading, type RobosledAnswer } from './model.ts'

export type Run = (program: string, args: string[]) => Promise<string>

export const run = (program: string, args: string[], timeout = 5000): Promise<string> =>
  new Promise((resolve, reject) => {
    // SIGKILL: one that hangs may not heed SIGTERM, and the panel would wait for it for good.
    execFile(program, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })

/** Where installers put Robosled: an app started from the Dock often has only the system's PATH. */
function places(): string[] {
  const home = homedir()
  return [...(process.env.PATH ?? '').split(delimiter), join(home, '.local/bin'), join(home, '.cargo/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin']
}

export async function findRobosled(folders = places()): Promise<string | undefined> {
  for (const folder of folders) {
    if (!isAbsolute(folder)) continue // never one of the current folder
    const file = join(folder, 'robosled')
    if (await access(file, constants.X_OK).then(() => true, () => false)) return file
  }
  return undefined
}

export async function askRobosled(file: string | undefined, ask: Run = run): Promise<RobosledAnswer> {
  if (!file) return { state: 'absent' }
  try {
    return { state: 'ok', status: JSON.parse(await ask(file, ['status', '--json'])) }
  } catch {
    return { state: 'silent' }
  }
}

export async function macMemory(ask: Run = run): Promise<Memory> {
  const [pages, kernel] = await Promise.all([
    ask('/usr/bin/vm_stat', []),
    ask('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level', 'vm.swapusage'])
  ])
  const inUse = parseVmStat(pages)
  if (!inUse) throw new Error('vm_stat gave no memory figures')
  const levels: Record<string, Level> = { 2: 'tight', 4: 'critical' }
  return {
    totalMib: totalmem() / 1048576, ...inUse, level: levels[kernel.trim()[0]] ?? 'normal',
    swapMib: Number(/used = ([\d.]+)M/.exec(kernel)?.[1] ?? 0)
  }
}

async function linuxMemory(): Promise<Memory> {
  const memory = parseMeminfo(await readFile('/proc/meminfo', 'utf8'))
  if (!memory) throw new Error('/proc/meminfo gave no memory figures')
  return memory
}

/** An agent keeps its folder while it runs, so each is read once. */
const folders = new Map<number, string>()

async function agentFolders(procs: Proc[]): Promise<Record<number, string>> {
  const roots = new Set([...agentSessions(procs).values()].map((p) => p.pid))
  for (const pid of folders.keys()) if (!roots.has(pid)) folders.delete(pid)
  const unread = [...roots].filter((pid) => !folders.has(pid))
  if (process.platform === 'linux') {
    await Promise.all(unread.map(async (pid) => { const f = await readlink(`/proc/${pid}/cwd`).catch(() => ''); if (f) folders.set(pid, f) }))
  } else if (unread.length > 0) {
    // lsof exits 1 when one of them has ended meanwhile; the next reading asks again.
    const out = await run('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', unread.join(','), '-Fpn']).catch(() => '')
    for (const m of out.matchAll(/^p(\d+)\n(?:f.*\n)?n(\/.*)$/gm)) folders.set(Number(m[1]), m[2])
  }
  return Object.fromEntries(folders)
}

export async function readProcs(ask: Run = run): Promise<Proc[]> {
  const table = await ask('/bin/ps', ['axww', '-o', 'pid=,ppid=,rss=,comm='])
  const scripts = parsePs(table, '').filter((p) => INTERPRETER.test(base(p.path))).map((p) => p.pid)
  return parsePs(table, scripts.length === 0 ? '' : await ask('/bin/ps', ['ww', '-o', 'pid=,args=', '-p', scripts.join(',')]).catch(() => ''))
}

export async function readMachine(): Promise<Reading> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') throw new Error('This version reads macOS and Linux only.')
  const [procs, memory, robosled] = await Promise.all([
    readProcs(),
    process.platform === 'darwin' ? macMemory() : linuxMemory(),
    findRobosled().then((file) => askRobosled(file))
  ])
  return { procs, cwds: await agentFolders(procs), memory, robosled }
}
