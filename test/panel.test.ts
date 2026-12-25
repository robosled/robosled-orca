// The panel itself, in Orca's own runtime: `orca plugin test`.
import { assert, mockHost, mount, mountWorker, test } from 'orca/testing'
import { mock } from 'node:test'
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

test('without an answer it asks again by itself, once', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let asked = 0
    const host = mockHost({ requests: { reading: () => { asked += 1; throw new Error('no worker') } } })
    const view = await mount(panel, { host })
    assert.equal(asked, 1)
    await view.post('due', null) // the worker did answer, with an error: its call takes the timer's place
    assert.equal(asked, 2)
    mock.timers.tick(panel.RETRY_MS)
    await view.settled()
    assert.equal(asked, 3)
    await view.unmount()
    mock.timers.tick(panel.RETRY_MS)
    assert.equal(asked, 3)
  } finally {
    mock.timers.reset()
  }
})

test('hidden, it reads once to have something to show, then only while it is seen', async () => {
  const looks: boolean[] = []
  const answer = scenarios['without Robosled'].requests.reading
  const host = mockHost({ requests: { reading: ({ look }) => { looks.push(look); return look ? answer() : null } } })
  const view = await mount(panel, { host, visible: false })
  assert.ok(view.find({ text: 'Claude Code in web-app' }))
  await view.post('due', null)
  await view.setVisible(true)
  await view.post('due', null)
  assert.deepEqual(looks, [true, false, true])
  await view.unmount()
})

test("Orca's worker host takes the worker, which asks Orca for nothing", async () => {
  const worker = await mountWorker(main)
  assert.equal(await worker.request('reading', { look: false }), null)
  assert.deepEqual([worker.refusals, worker.host.calls], [[], []])
  await worker.deactivate()
})
