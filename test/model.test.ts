// Turning the system's and Robosled's answers into rows. All names and figures are made up.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agentSessions, duration, interpreters, parsePs, parseVmStat, projectOf, scriptNames, size, view,
  type Proc, type Reading
} from '../src/model.ts'

const GB = 1024
/** A line of `ps`: the kernel's name, cut at 16, and what the program calls itself. */
const ps = (pid: number, ppid: number, kib: number, own: string, kernel = own.slice(own.lastIndexOf('/') + 1).slice(0, 16)) =>
  `${pid} ${ppid} ${kib} ${kernel.padEnd(16)} ${ppid} ${own}`
const PS = [
  ps(1, 0, 20480, '/sbin/launchd'),
  ps(100, 1, 921600, '/Applications/Orca.app/Contents/MacOS/Orca'),
  ps(101, 100, 102400, '/Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'),
  ps(200, 100, 409600, 'claude', '2.1.354'), // its file is named by its version
  ps(201, 200, 4096, '-zsh', 'zsh'),
  ps(202, 201, 8192, 'robosled'),
  ps(203, 202, 3145728, 'node'),
  ps(204, 200, 716800, '/opt/homebrew/bin/node'),
  ps(300, 100, 307200, 'node'),
  ps(400, 1, 2097152, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  ps(401, 400, 1048576, '/Applications/Google Chrome.app/Contents/Frameworks/X.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper'),
  ps(500, 201, 8192, 'robosled')
].join('\n')
const ARGS = [
  '  203 node /w/web-app/node_modules/.bin/vitest.mjs run --token=SECRET',
  '  204 node --max-old-space-size=4096 /w/web-app/node_modules/typescript/lib/tsserver.js',
  '  300 node /opt/homebrew/bin/codex --model x'
].join('\n')

const reading = (more: Partial<Reading> = {}): Reading => ({
  procs: parsePs(PS, scriptNames(ARGS)),
  cwds: { 200: '/Users/me/dev/web-app/.claude/worktrees/fix-login', 300: '/Users/me/dev/api' },
  memory: { totalMib: 16 * GB, usedMib: 13 * GB, swapMib: 2 * GB, compressedMib: 0, level: 'normal' },
  robosled: { state: 'absent' },
  ...more
})
const hold = (more = {}) => ({
  name: 'h1', label: 'vitest@web-app', pid: 202, held_for_s: 600, need_mib: 4300, footprint_mib: 3080, ...more
})
const ticket = (more = {}) => ({
  name: 't1', label: 'e2e@web-app', pid: 500, need_mib: 6 * GB, waited_s: 125, state: 'waiting', ...more
})
const status = (more = {}) => ({
  schema: 1, holds: [hold()], tickets: [ticket()], sent: [], watch: { level: 'green' },
  mem: { free_mib: 2 * GB, admits_mib: 0, machine_mib: 16 * GB, headroom_mib: 4 * GB }, ...more
})
const withStatus = (more = {}) => view(reading({ robosled: { state: 'ok', status: status(more) } }))

test('sizes and times read as people say them', () => {
  assert.deepEqual([0, 512, 1023.6, 1024, 3174, 49152].map(size), ['0 MB', '512 MB', '1.0 GB', '1.0 GB', '3.1 GB', '48 GB'])
  assert.deepEqual([4, 59, 60, 600, 3600, 8100, 200000].map(duration), ['4 s', '59 s', '1 min', '10 min', '1 h', '2 h 15 min', '2 d'])
})

test('a program goes by its app, its script or the name the kernel has, never by its arguments', () => {
  const name = (own: string, kernel?: string, args = '') => parsePs(ps(7, 1, 1024, own, kernel), scriptNames(args))[0].name
  assert.equal(name('/Applications/My App.app/Contents/Frameworks/My App Helper.app/Contents/MacOS/My App Helper'), 'My App')
  assert.equal(name('/Applications/Яндекс Музыка.app/Contents/MacOS/Яндекс Музыка', 'Яндекс М\uFFFD'), 'Яндекс Музыка')
  assert.equal(name('/System/x/com.apple.Virtualization.VirtualMachine'), 'Virtual machine')
  assert.equal(name('mcp-proxy-for-aws-cli'), 'mcp-proxy-for-aws-cli')
  assert.equal(name('npm run x --pw=SECRET', 'node', '7 npm run x --pw=SECRET'), 'node')
  for (const own of ['tool --token=SECRET', '/usr/bin/tool --token=SECRET', 'tool-SECRET', 'mcp-proxy-for-aws-cli --key SECRET', '/x/tool --in /SECRET.app/b']) {
    assert.equal(JSON.stringify(parsePs(ps(7, 1, 1024, own, own.includes('mcp') ? 'mcp-proxy-for-aw' : 'tool'), new Map())).includes('SECRET'), false, own)
  }
  // It begins like an app's path and ends in the program's own name, with the folder among the arguments.
  for (const own of ['/x/tool --in /SECRET.app/tool', '/x/tool /SECRET.app/tool']) assert.equal(name(own, 'tool'), 'tool')
  assert.deepEqual(interpreters([ps(1, 0, 1, 'npm exec x', 'node'), ps(2, 0, 1, 'node-gyp'), ps(3, 0, 1, '/x/Python.app/Contents/MacOS/Python')].join('\n')), [1, 3])
})

test('no line break in a name makes a second process, or loses the first', () => {
  // ps prints U+2028 and U+2029 as they are, and the others in marks of its own.
  for (const mark of ['\u2028', '\u2029', '\u0085', '\r', '\v', '\f']) {
    const procs = parsePs(ps(7, 1, 1024, `tool${mark}999 1 9999999 fake 1 fake`, 'tool'), new Map())
    assert.deepEqual(procs.map((p) => [p.pid, p.name]), [[7, 'tool']], JSON.stringify(mark))
    assert.deepEqual([...scriptNames(`7 node /x/a.js ${mark}8 node /x/SECRET.js`)], [[7, 'a']], JSON.stringify(mark))
  }
  assert.deepEqual([...scriptNames('7 node\n8 node /x/a.js')], [[8, 'a']])
})

test('of the arguments only the name of a file is taken', () => {
  const script = (args: string) => scriptNames(`7 ${args}`).get(7)
  assert.equal(script('node /x/.bin/vitest run --a SECRET'), 'vitest')
  assert.equal(script('/usr/bin/python3.14 --x=y app/serve.py SECRET'), 'serve')
  for (const args of ['node -e "secret()"', 'node --require /x/hook.js /w/app.js', 'node', 'bun run dev', 'deno run x.ts', 'node /Users/me/My App/server.js', 'node --title=my SECRET /x/a.js', 'npm run x.js']) assert.equal(script(args), undefined, args)
})

test('memory in use on a Mac is app, wired and compressed memory', () => {
  const text = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                    28944.
Pages wired down:                             64.
Pages purgeable:                               64.
Anonymous pages:                             192.
Pages occupied by compressor:                 128.
`
  assert.deepEqual(parseVmStat(text), { usedMib: 5, compressedMib: 2 })
  assert.equal(parseVmStat('nothing'), undefined)
})

test('a worktree belongs to its project', () => {
  assert.equal(projectOf('/Users/me/dev/web-app/.claude/worktrees/fix-login'), 'web-app')
  assert.equal(projectOf('/Users/me/dev/api/'), 'api')
  assert.equal(projectOf('/'), undefined)
  assert.equal(projectOf(undefined), undefined)
})

test('an agent counts what it started, once, under the outermost agent', () => {
  const nested: Proc[] = [
    { pid: 1, ppid: 0, rssMib: 1, name: 'launchd' },
    { pid: 2, ppid: 1, rssMib: 100, name: 'claude', agent: 'Claude Code' },
    { pid: 3, ppid: 2, rssMib: 50, name: 'codex', agent: 'Codex' },
    { pid: 4, ppid: 3, rssMib: 10, name: 'zsh' }
  ]
  const roots = agentSessions(nested)
  assert.deepEqual([...roots].map(([pid, root]) => [pid, root.pid]), [[2, 2], [3, 2], [4, 2]])
  // Two processes that name each other as parent end the walk.
  assert.equal(agentSessions([{ pid: 8, ppid: 9, rssMib: 1, name: 'a' }, { pid: 9, ppid: 8, rssMib: 1, name: 'b' }]).size, 0)
})

test('without Robosled: agents by project, then apps, then the rest, adding up to the memory in use', () => {
  const v = view(reading())
  assert.deepEqual(v.agents.map((a) => [a.title, a.mib, a.detail]), [
    ['Claude Code in web-app', 4192, 'largest: vitest 3.0 GB'],
    ['Codex in api', 300, '']
  ])
  assert.deepEqual(v.apps.map((a) => [a.title, a.mib]), [['Google Chrome', 3072], ['Orca', 1000]])
  assert.deepEqual(v.rest.map((x) => [x.key, x.mib]), [['system', 13 * GB - 4192 - 300 - 3072 - 1000]])
  assert.deepEqual([v.jobs, v.waiting, v.robosled, v.admitsMib], [[], [], 'absent', undefined])
})

test('an answer is plain data, as Orca requires between worker and panel', () => {
  for (const v of [view(reading()), withStatus({ mem: null }), withStatus({ holds: [hold({ container: true })] })]) assert.deepEqual(JSON.parse(JSON.stringify(v)), v)
})

test('sessions of one agent in one project are one row', () => {
  const procs = parsePs(`${PS}\n${ps(600, 100, 102400, 'claude')}`, scriptNames(ARGS))
  const v = view(reading({ procs, cwds: { 200: '/d/web-app', 600: '/d/web-app' } }))
  assert.equal(v.agents[0].title, 'Claude Code in web-app')
  assert.equal(v.agents[0].mib, 4292)
  assert.equal(v.agents[0].detail, '2 sessions · largest: vitest 3.0 GB')
})

test('a command of Robosled is a row of its own, with its agent, and is not counted again', () => {
  const v = withStatus()
  assert.deepEqual(v.jobs, [{ key: 'h1', title: 'vitest@web-app', mib: 3080, detail: 'Claude Code · 10 min · may use up to 4.2 GB' }])
  assert.deepEqual(v.agents.map((a) => [a.title, a.mib]), [['Claude Code in web-app', 1112], ['Codex in api', 300]])
  assert.deepEqual([v.usedMib, v.admitsMib, v.robosled], [12 * GB, 0, 'ok'])
})

test('a command says what is special about it', () => {
  const detail = (more: object) => withStatus({ holds: [hold(more)] }).jobs[0].detail
  assert.equal(detail({ quiet: true }), 'Claude Code · 10 min · runs alone · may use up to 4.2 GB')
  assert.equal(detail({ need_mib: 3000 }), 'Claude Code · 10 min')
  assert.equal(detail({ pid: 999, need_mib: 0 }), '10 min')
  assert.equal(detail({ container: true, need_mib: 3000 }), 'Claude Code · 10 min · without its containers')
  assert.equal(withStatus({ holds: [hold({ label: '' })] }).jobs[0].title, 'a command')
})

test('a command that also uses containers keeps its own memory', () => {
  const v = withStatus({ holds: [hold({ container: true })] })
  assert.equal(v.jobs[0].mib, 3080)
  assert.equal(v.rest[0].mib, withStatus().rest[0].mib)
})

test('why a command waits', () => {
  const why = (more: object) => withStatus(more).waiting.map((w) => w.detail)
  assert.deepEqual(why({}), ['Claude Code · waiting 2 min · only 2.0 GB is free'])
  assert.deepEqual(why({ tickets: [ticket({ need_mib: 100 })] }), ['Claude Code · waiting 2 min · starts next'])
  const three = ['a', 'b', 'c'].map((name) => ticket({ name, pid: 0 }))
  assert.deepEqual(why({ tickets: three }), [
    'waiting 2 min · only 2.0 GB is free', 'waiting 2 min · behind 1 other', 'waiting 2 min · behind 2 others'
  ])
  assert.deepEqual(why({ holds: [hold({ quiet: true })] }), ['Claude Code · waiting 2 min · until vitest@web-app ends, which runs alone'])
  assert.deepEqual(why({ watch: { level: 'yellow' } }), ['Claude Code · waiting 2 min · until memory is less tight'])
  // With nothing running the first one starts whatever the level.
  assert.deepEqual(why({ watch: { level: 'yellow' }, holds: [], tickets: [ticket({ need_mib: 1 })] }), ['Claude Code · waiting 2 min · starts next'])
})

test('a dead ticket is not shown and does not count as one ahead', () => {
  const v = withStatus({ tickets: [ticket({ name: 'gone', state: 'dead' }), ticket()] })
  assert.deepEqual(v.waiting.map((w) => [w.key, w.detail]), [['t1', 'Claude Code · waiting 2 min · only 2.0 GB is free']])
})

test('runs on other machines are named with their machine', () => {
  const v = withStatus({ sent: [{ id: 's1', label: 'test@api', host: 'alpha' }, { id: 's2', label: 'e2e@api', host: 'alpha, beta', asking: true }] })
  assert.deepEqual(v.sent, [
    { key: 's1', title: 'test@api', detail: 'runs on alpha' },
    { key: 's2', title: 'e2e@api', detail: 'asks alpha, beta' }
  ])
})

test('an answer this version cannot read leaves the system view', () => {
  for (const bad of [null, [], 'x', { schema: 2 }, { schema: 1 }, status({ holds: 'x' }), status({ holds: [null] })]) {
    const v = view(reading({ robosled: { state: 'ok', status: bad } }))
    assert.deepEqual([v.robosled, v.jobs, v.agents.length], ['unreadable', [], 2], JSON.stringify(bad))
  }
  assert.equal(view(reading({ robosled: { state: 'silent' } })).robosled, 'silent')
  // No budget to read: the system's own figure stands.
  assert.deepEqual([withStatus({ mem: null }).usedMib, withStatus({ mem: null }).admitsMib], [13 * GB, undefined])
})

test('names from outside cannot reorder or break a line', () => {
  assert.equal(withStatus({ holds: [hold({ label: 'a\u202Eb\u0007\nc' })] }).jobs[0].title, 'a b c')
  assert.equal(withStatus({ holds: [hold({ label: 'x'.repeat(500) })] }).jobs[0].title.length, 80)
})

test('compressed memory is named, and never more than what is left', () => {
  const rest = (compressedMib: number) => view(reading({ memory: { ...reading().memory, compressedMib } })).rest.map((x) => [x.key, x.mib])
  assert.deepEqual(rest(2000), [['compressed', 2000], ['system', 13 * GB - 8564 - 2000]])
  assert.deepEqual(rest(99999), [['compressed', 13 * GB - 8564]])
})

test('a long list ends with what is left out', () => {
  const procs = Array.from({ length: 9 }, (_, i) => ({ pid: 10 + i, ppid: 1, rssMib: 900 - i * 100, name: `App${i}` }))
  const v = view(reading({ procs, cwds: {} }))
  assert.deepEqual(v.apps.map((a) => a.title), ['App0', 'App1', 'App2', 'App3', 'App4', 'Smaller programs'])
  assert.equal(v.apps[5].mib, 400 + 300 + 200 + 100)
  assert.equal(v.rest[0].mib, 13 * GB - 4500)
  // Shared memory counted twice can exceed the memory in use: no negative rest.
  assert.equal(view(reading({ procs, cwds: {}, memory: { totalMib: 9000, usedMib: 100, swapMib: 0, compressedMib: 0, level: 'normal' } })).rest.length, 0)
})
