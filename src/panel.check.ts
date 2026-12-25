// Made-up machines for `orca plugin check`, `orca plugin shot --scenario` and tools/preview.mjs.
import { defineCheck } from 'orca/testing'
import { view, type Proc, type Reading } from './model.ts'

const GB = 1024
let pid = 10
const start = (path: string, mib: number, ppid = 1, script?: string): Proc => ({ pid: ++pid, ppid, rssMib: mib, path, ...(script ? { script } : {}) })
const app = (name: string, mib: number) => start(`/Applications/${name}.app/Contents/MacOS/${name}`, mib)

const claude = start('/usr/local/bin/claude', 620), codex = start('/usr/local/bin/codex', 410), claude2 = start('/usr/local/bin/claude', 540)
const vitest = start('/usr/local/bin/robosled', 8, claude.pid), cargo = start('/usr/local/bin/robosled', 8, codex.pid), e2e = start('/usr/local/bin/robosled', 8, claude2.pid)
const lint = start('/usr/local/bin/robosled', 8, codex.pid)
const vitestRun = start('/usr/local/bin/node', 4200, vitest.pid, 'vitest'), rustc = start('/usr/local/bin/rustc', 3400, cargo.pid)
const procs: Proc[] = [
  claude, codex, claude2, vitest, cargo, e2e, lint, vitestRun, rustc,
  start('/usr/local/bin/node', 780, claude.pid, 'tsserver'), start('/usr/local/bin/rust-analyzer', 1500, codex.pid),
  app('Google Chrome', 3300), app('Orca', 1250), app('Slack', 640),
  start('/System/com.apple.Virtualization.VirtualMachine', 4100), start('/usr/libexec/helperd', 900)
]
const base: Reading = {
  procs, cwds: { [claude.pid]: '/dev/web-app', [codex.pid]: '/dev/billing', [claude2.pid]: '/dev/web-app/.claude/worktrees/checkout' },
  memory: { totalMib: 32 * GB, usedMib: 28.6 * GB, swapMib: 2.4 * GB, compressedMib: 4.1 * GB, level: 'tight' }, robosled: { state: 'absent' }
}
const status = {
  schema: 1, watch: { level: 'green' }, mem: { machine_mib: 32 * GB, headroom_mib: 3.4 * GB, free_mib: 2.1 * GB },
  holds: [
    { name: 'h1', label: 'vitest@web-app', pid: vitest.pid, held_for_s: 252, need_mib: 4600, footprint_mib: 4200 },
    { name: 'h2', label: 'cargo test@billing', pid: cargo.pid, held_for_s: 95, need_mib: 4300, footprint_mib: 3400 }
  ],
  tickets: [
    { name: 't1', label: 'playwright@web-app', pid: e2e.pid, need_mib: 6 * GB, waited_s: 71, state: 'waiting' },
    { name: 't2', label: 'clippy@billing', pid: lint.pid, need_mib: 2.5 * GB, waited_s: 18, state: 'waiting' }
  ],
  sent: [{ id: 's1', label: 'pytest@reports', host: 'mac-mini' }]
}
const show = (more: Partial<Reading>) => ({ requests: { reading: () => view({ ...base, ...more }) } })

export default defineCheck({
  'without Robosled': show({}),
  'with Robosled': show({ robosled: { state: 'ok', status } }),
  'Robosled does not answer': show({ robosled: { state: 'silent' } }),
  'cannot read': { requests: { reading: () => { throw new Error('vm_stat gave no memory figures') } } }
})
