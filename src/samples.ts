// A made-up machine, for the panel's scenarios and for pictures.
import { view, type Proc, type Reading, type View } from './model.ts'

const GB = 1024
let pid = 10
const start = (name: string, mib: number, ppid = 1, agent?: string): Proc => ({ pid: ++pid, ppid, rssMib: mib, name, ...(agent ? { agent } : {}) })

const claude = start('claude', 620, 1, 'Claude Code'), codex = start('codex', 410, 1, 'Codex'), claude2 = start('claude', 540, 1, 'Claude Code')
const vitest = start('robosled', 8, claude.pid), cargo = start('robosled', 8, codex.pid), e2e = start('robosled', 8, claude2.pid), lint = start('robosled', 8, codex.pid)
const procs: Proc[] = [
  claude, codex, claude2, vitest, cargo, e2e, lint,
  start('vitest', 4200, vitest.pid), start('rustc', 3400, cargo.pid), start('tsserver', 780, claude.pid), start('rust-analyzer', 1500, codex.pid),
  start('Google Chrome', 3300), start('Orca', 1250), start('Slack', 640), start('Virtual machine', 4100), start('postgres', 900)
]
const base: Reading = {
  procs, cwds: { [claude.pid]: '/dev/web-app', [codex.pid]: '/dev/billing', [claude2.pid]: '/dev/web-app/.claude/worktrees/checkout' },
  memory: { totalMib: 32 * GB, usedMib: 28.6 * GB, swapMib: 2.4 * GB, compressedMib: 4.1 * GB, level: 'tight' }, robosled: { state: 'absent' }
}
const status = {
  schema: 1, watch: { level: 'green' }, mem: { machine_mib: 32 * GB, headroom_mib: 3.4 * GB, free_mib: 2.1 * GB, admits_mib: 0 },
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

/** What the panel shows of it, with more or other answers than those of a machine without Robosled. */
export const sample = (more: Partial<Reading> = {}): View => view({ ...base, ...more })
export const withRobosled: Partial<Reading> = { robosled: { state: 'ok', status } }
