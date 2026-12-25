import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { mock, test } from 'node:test'
import { agentFolders, askRobosled, findRobosled, macMemory, readMachine, readProcs, run } from '../src/system.ts'
import activate, { EVERY_MS } from '../src/worker.ts'

test('Robosled is found where it can be run, and never by a relative path', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'robosled-orca-')), file = join(folder, 'robosled')
  try {
    await mkdir(join(folder, 'other', 'robosled'), { recursive: true })
    assert.equal(await findRobosled([folder]), undefined)
    await writeFile(file, '')
    await chmod(file, 0o644)
    assert.equal(await findRobosled([folder]), undefined)
    await chmod(file, 0o755)
    assert.equal(await findRobosled(['', '/nowhere', join(folder, 'other'), folder]), file)
    assert.equal(await findRobosled([relative(process.cwd(), folder)]), undefined)
  } finally {
    await rm(folder, { recursive: true })
  }
})

test('Robosled is asked for its status and nothing else', async () => {
  const calls: unknown[] = []
  const answer = await askRobosled('/x/robosled', async (...call) => { calls.push(call); return '{"schema":1}' })
  assert.deepEqual(answer, { state: 'ok', status: { schema: 1 } })
  assert.deepEqual(calls, [['/x/robosled', ['status', '--json']]])
  assert.deepEqual(await askRobosled(undefined), { state: 'absent' })
  assert.deepEqual(await askRobosled('/x', async () => 'not json'), { state: 'silent' })
  assert.deepEqual(await askRobosled('/x', async () => { throw new Error('exit 1') }), { state: 'silent' })
})

test('a program that hangs and ignores the request to stop is ended', { timeout: 10_000 }, async () => {
  const started = Date.now()
  const hung = (program: string, args: string[]) => run(program, args, 300)
  // It says that it ignores the request before it hangs, so the kill cannot come first unseen.
  const answer = await askRobosled(process.execPath, () => hung(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setTimeout(() => {}, 9000)"]))
  assert.deepEqual(answer, { state: 'silent' })
  assert.ok(Date.now() - started < 5000)
})

test("a Mac's pressure level and swap", async () => {
  const pages = 'page size of 1048576 bytes)\nAnonymous pages: 5.\nPages purgeable: 1.\nPages wired down: 2.\nPages occupied by compressor: 3.\n'
  const read = (level: string) => macMemory(async (program) => (program.endsWith('vm_stat') ? pages : `${level}\ntotal = 4096.00M  used = 1536.50M  free = 1.00M\n`))
  const m = await read('2')
  assert.deepEqual([m.usedMib, m.compressedMib, m.swapMib, m.level], [9, 3, 1536.5, 'tight'])
  assert.deepEqual([(await read('1')).level, (await read('4')).level], ['normal', 'critical'])
})

test('arguments are asked for once, and only of the programs that run a script', async () => {
  const calls: string[] = [], known = new Map<number, string>()
  const line = (pid: number, name: string) => `${pid} 1 1024 ${name.padEnd(16)} 1 ${name}\n`
  let table = line(7, 'node') + line(8, 'ssh-agent') + line(9, 'Python')
  const read = () => readProcs(async (_, args) => { const p = args.indexOf('-p'); if (p < 0) return table; calls.push(args[p + 1]); return ' 7 node /x/vitest.mjs run\n' }, known)
  assert.deepEqual((await read()).map((p) => p.name), ['vitest', 'ssh-agent', 'Python'])
  assert.deepEqual((await read()).map((p) => p.name), ['vitest', 'ssh-agent', 'Python'])
  table = line(10, 'node')
  await read()
  assert.deepEqual(calls, ['7,9', '10'])
  assert.deepEqual([...known.keys()], [10])
})

test("an agent of another user does not take the others' projects, and is asked once", async () => {
  const procs = [20, 21].map((pid) => ({ pid, ppid: 1, rssMib: 1, name: 'claude', agent: 'Claude Code' })), known = new Map<number, string>()
  let calls = 0
  const lsof = (error: object) => agentFolders(procs, async () => { calls += 1; throw Object.assign(new Error('exit 1'), error) }, known)
  assert.deepEqual(await lsof({ killed: true, stdout: 'p20\nfcwd\nn/cut' }), {}) // cut short: nothing is settled
  assert.deepEqual(await lsof({ stdout: 'p20\nfcwd\nn/dev/web-app\n' }), { 20: '/dev/web-app', 21: '' })
  await lsof({ stdout: '' })
  assert.equal(calls, 2)
})

test('a program that calls itself by its arguments does not bring them here', async () => {
  const child = spawn(process.execPath, ['-e', "process.title = 'tool --token=TITLESECRET'; console.log('ready'); setTimeout(() => {}, 9000)"])
  try {
    await once(child.stdout, 'data')
    const procs = await readProcs()
    assert.ok(procs.some((p) => p.pid === child.pid))
    assert.equal(JSON.stringify(procs).includes('TITLESECRET'), false)
  } finally {
    child.kill()
  }
})

test('this machine can be read', { skip: process.platform !== 'darwin' }, async () => {
  const r = await readMachine()
  assert.ok(r.procs.some((p) => p.pid === process.pid && p.rssMib > 1))
  assert.ok(r.memory.usedMib > 0 && r.memory.usedMib < r.memory.totalMib)
})

test('the worker calls the panel that asked again after its answer, once, and reads nothing for a hidden one', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const posts: unknown[] = []
    let answer: (input: unknown, context: unknown) => Promise<unknown> = async () => 0
    activate({ panels: { handle: (_: string, handler: typeof answer) => { answer = handler }, post: (...post: unknown[]) => posts.push(post) } } as never)
    await answer({ look: false }, { panel: { id: 'p7' } })
    mock.timers.tick(EVERY_MS - 1)
    assert.equal(await answer({ look: false }, { panel: { id: 'p7' } }), null) // the panel asked by itself
    mock.timers.tick(EVERY_MS - 1)
    assert.deepEqual(posts, [])
    mock.timers.tick(1)
    assert.deepEqual(posts, [['due', null, { panel: 'p7' }]])
    mock.timers.tick(60_000)
    assert.equal(posts.length, 1)
  } finally {
    mock.timers.reset()
  }
})
