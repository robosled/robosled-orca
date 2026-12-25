import assert from 'node:assert/strict'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { mock, test } from 'node:test'
import { askRobosled, findRobosled, macMemory, readMachine, readProcs, run } from '../src/system.ts'
import activate, { EVERY_MS } from '../src/worker.ts'

test('Robosled is found where it can be run, and never by a relative path', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'robosled-orca-')), file = join(folder, 'robosled')
  try {
    assert.equal(await findRobosled([folder]), undefined)
    await writeFile(file, '')
    await chmod(file, 0o644)
    assert.equal(await findRobosled([folder]), undefined)
    await chmod(file, 0o755)
    assert.equal(await findRobosled(['', '/nowhere', folder]), file)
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

test('arguments are asked for only of the programs that run a script', async () => {
  const calls: string[][] = []
  const table = ' 7 1 1024 /usr/bin/node\n 8 1 2048 /usr/bin/ssh-agent\n 9 1 1024 /opt/Python.app/Contents/MacOS/Python\n'
  const procs = await readProcs(async (_, args) => { calls.push(args); return args.includes('-p') ? ' 7 node /x/vitest.mjs run\n' : table })
  assert.deepEqual(procs.map((p) => [p.pid, p.script]), [[7, 'vitest'], [8, undefined], [9, undefined]])
  assert.deepEqual(calls[1], ['ww', '-o', 'pid=,args=', '-p', '7,9'])
  // One of them has ended meanwhile, and ps says so by failing: the table stands.
  assert.equal((await readProcs(async (_, args) => { if (args.includes('-p')) throw new Error('exit 1'); return table })).length, 3)
  calls.length = 0
  await readProcs(async (_, args) => { calls.push(args); return ' 8 1 2048 /usr/bin/ssh-agent' })
  assert.equal(calls.length, 1)
})

test('this machine can be read', { skip: !['darwin', 'linux'].includes(process.platform) }, async () => {
  const r = await readMachine()
  assert.ok(r.procs.some((p) => p.pid === process.pid && p.rssMib > 1))
  assert.ok(r.memory.usedMib > 0 && r.memory.usedMib < r.memory.totalMib)
})

test('the worker calls the panel that asked again 5 s after its answer, and reads nothing for a hidden one', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const posts: unknown[] = []
    let answer: (input: unknown, context: unknown) => Promise<unknown> = async () => 0
    activate({ panels: { handle: (_: string, handler: typeof answer) => { answer = handler }, post: (...post: unknown[]) => posts.push(post) } } as never)
    assert.equal(await answer({ look: false }, { panel: { id: 'p7' } }), null)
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
