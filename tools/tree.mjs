// Prints what each scenario of src/panel.check.ts draws, as plain data. Run by tools/preview.sh.
import { mockHost, mount } from 'orca/testing'
import scenarios from '../src/panel.check.ts'
import * as panel from '../src/panel.tsx'

const drawn = {}
for (const [name, options] of Object.entries(scenarios)) {
  const view = await mount(panel, { host: mockHost(options) })
  if (view.errors.length + view.warnings.length) throw new Error(`${name}: ${[...view.errors, ...view.warnings].join('\n')}`)
  drawn[name] = view.drawnTree()
  await view.unmount()
}
console.log(JSON.stringify(drawn))
