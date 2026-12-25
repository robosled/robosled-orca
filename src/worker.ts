import type { OrcaWorkerApi } from 'orca/worker'
import { view } from './model.ts'
import { readMachine } from './system.ts'

export const EVERY_MS = 5000

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('reading', async (input, { panel }) => {
    try {
      return input?.look === false ? null : view(await readMachine())
    } finally {
      // From the answer on, so a slow machine is not asked again while it still answers.
      setTimeout(() => orca.panels.post('due', null, { panel: panel.id }), EVERY_MS).unref()
    }
  })
}
