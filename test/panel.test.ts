// The panel itself, in Orca's own runtime: `orca plugin test`.
import { assert, mockHost, mount, mountWorker, test } from 'orca/testing'
import scenarios from '../src/panel.check.ts'
import * as panel from '../src/panel.tsx'
import * as main from '../src/worker.ts'

const open = async (name: string, more = {}) => {
  const view = await mount(panel, { host: mockHost(scenarios[name]), ...more })
  assert.deepEqual([view.errors, view.warnings], [[], []])
  return view
}

test('without Robosled it shows the machine, and one line about Robosled', async () => {
  const view = await open('without Robosled')
  assert.ok(view.find({ type: 'Heading', text: '28.6 GB of 32 GB in use' }))
  assert.ok(view.find({ type: 'Badge', text: 'Tight' }))
  assert.ok(view.find({ text: 'Claude Code in web-app' }))
  assert.equal(view.findAll({ text: /^Robosled makes/ }).length > 0, true)
  assert.equal(view.find({ text: 'Running commands' }), null)
  await view.unmount()
})

test('with Robosled it shows what runs, what waits and why, and no word of installing', async () => {
  const view = await open('with Robosled')
  for (const text of ['Running commands', 'vitest@web-app', 'Waiting', /only 2\.1 GB is free/, /behind 1 other/, 'runs on mac-mini']) assert.ok(view.find({ text }), String(text))
  assert.equal(view.find({ text: /install/i }), null)
  await view.unmount()
})

test('a machine that cannot be read says so, and a later answer replaces it', async () => {
  let works = false
  const good = scenarios['with Robosled'].requests.reading
  const view = await mount(panel, { host: mockHost({ requests: { reading: () => { if (!works) throw new Error('no ps'); return good() } } }) })
  assert.ok(view.find({ text: /Could not read this machine/ }))
  works = true
  await view.post('due', null)
  assert.ok(view.find({ text: 'vitest@web-app' }))
  works = false
  await view.post('due', null)
  assert.ok(view.find({ text: 'vitest@web-app' }))
  assert.ok(view.find({ text: /Not up to date/ }))
  await view.unmount()
})

test('hidden, it asks for the next turn and has nothing read', async () => {
  const looks: boolean[] = []
  const host = mockHost({ requests: { reading: ({ look }) => { looks.push(look); return null } } })
  const view = await mount(panel, { host, visible: false })
  await view.setVisible(true)
  await view.post('due', null)
  assert.deepEqual(looks, [false, true])
  await view.unmount()
})

test("Orca's worker host takes the worker, which asks Orca for nothing", async () => {
  const worker = await mountWorker(main)
  assert.equal(await worker.request('reading', { look: false }), null)
  assert.deepEqual([worker.refusals, worker.host.calls], [[], []])
  await worker.deactivate()
})
