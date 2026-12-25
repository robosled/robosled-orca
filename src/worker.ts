import type { OrcaWorkerApi } from 'orca/worker'
import { view } from './model.ts'
import { readMachine } from './system.ts'

export const EVERY_MS = 10_000

export default function activate(orca: OrcaWorkerApi): void {
  const next = new Map<string, ReturnType<typeof setTimeout>>()
  orca.panels.handle('reading', async (input, { panel }) => {
    try {
      return input?.look === false ? null : view(await readMachine())
    } finally {
      // From the answer on, so a slow machine is not asked again while it still answers. One per panel: it may
      // have asked by itself meanwhile.
      clearTimeout(next.get(panel.id))
      next.set(panel.id, setTimeout(() => { next.delete(panel.id); orca.panels.post('due', null, { panel: panel.id }) }, EVERY_MS).unref())
    }
  })
}
