// Reads this machine: the system's own tools, and `robosled status --json` where it is installed.
// Runs no shell, writes nothing, sends nothing.
import { execFile } from 'node:child_process'
import { access, constants, stat } from 'node:fs/promises'
import { homedir, totalmem } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { agentSessions, COLUMNS, interpreters, parsePs, parseVmStat, scriptNames, type Level, type Memory, type Proc, type Reading, type RobosledAnswer } from './model.ts'

export type Run = (program: string, args: string[]) => Promise<string>

export const run = (program: string, args: string[], timeout = 5000): Promise<string> =>
  new Promise((resolve, reject) => {
    // SIGKILL: one that hangs may not heed SIGTERM, and the panel would wait for it for good.
    execFile(program, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: 'en_US.UTF-8' } }, (error, stdout) => (error ? reject(Object.assign(error, { stdout })) : resolve(stdout)))
  })

/** Where installers put Robosled: an app started from the Dock often has only the system's PATH. */
function places(): string[] {
  const home = homedir()
  return [...(process.env.PATH ?? '').split(delimiter), join(home, '.local/bin'), join(home, '.cargo/bin'), '/opt/homebrew/bin', '/usr/local/bin']
}

export async function findRobosled(folders = places()): Promise<string | undefined> {
  for (const folder of folders) {
    if (!isAbsolute(folder)) continue // never one of the current folder
    const file = join(folder, 'robosled')
    if (await access(file, constants.X_OK).then(async () => (await stat(file)).isFile()).catch(() => false)) return file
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

/** `ps` and `lsof` fail when one process of many has ended or is another user's, and still answer for the rest. */
const partly = (error: { killed?: boolean; stdout?: string }): string => {
  if (error.killed || error.stdout === undefined) throw error
  return error.stdout
}

/** What is asked once of each process and then kept while it runs; '' where there was no answer. */
async function once(known: Map<number, string>, pids: number[], ask: (unseen: string) => Promise<Map<number, string>>): Promise<Map<number, string>> {
  const running = new Set(pids), unseen = pids.filter((pid) => !known.has(pid))
  for (const pid of known.keys()) if (!running.has(pid)) known.delete(pid)
  if (unseen.length > 0) {
    const found = await ask(unseen.join(',')).catch(() => undefined)
    if (found) for (const pid of unseen) known.set(pid, found.get(pid) ?? '')
  }
  return known
}

export async function readProcs(ask: Run = run, known = scripts): Promise<Proc[]> {
  const table = await ask('/bin/ps', ['axww', '-o', COLUMNS])
  return parsePs(table, await once(known, interpreters(table), async (unseen) => scriptNames(await ask('/bin/ps', ['ww', '-o', 'pid=,args=', '-p', unseen]).catch(partly))))
}

export async function agentFolders(procs: Proc[], ask: Run = run, known = folders): Promise<Record<number, string>> {
  const agents = [...new Set([...agentSessions(procs).values()].map((p) => p.pid))]
  return Object.fromEntries(await once(known, agents, async (unseen) => {
    const out = await ask('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', unseen, '-Fpn']).catch(partly)
    return new Map([...out.matchAll(/^p(\d+)\n(?:f.*\n)?n(\/.*)$/gm)].map((m) => [Number(m[1]), m[2]]))
  }))
}

const scripts = new Map<number, string>(), folders = new Map<number, string>()

export async function readMachine(): Promise<Reading> {
  if (process.platform !== 'darwin') throw new Error('This version reads macOS only.')
  const [procs, memory, robosled] = await Promise.all([readProcs(), macMemory(), findRobosled().then((file) => askRobosled(file))])
  return { procs, cwds: await agentFolders(procs), memory, robosled }
}
