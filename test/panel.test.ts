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

test('a worker that ends between two readings is asked again', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let asked = 0
    const answer = scenarios['with Robosled'].requests.reading
    const view = await mount(panel, { host: mockHost({ requests: { reading: () => { asked += 1; if (asked > 1) throw new Error('the worker is gone'); return answer() } } }) })
    mock.timers.tick(60_000) // and no `due` comes
    await view.settled()
    assert.equal(asked, 2)
    assert.ok(view.find({ text: /Not up to date: the worker is gone/ }))
    await view.unmount()
  } finally {
    mock.timers.reset()
  }
})

test('with a command waiting, a new one is told to wait too', async () => {
  const view = await open('with Robosled')
  assert.equal(view.find({ text: /free for the next command/ }), null)
  assert.ok(view.find({ text: /^a new command would wait/ }))
  await view.unmount()
})

test('it asks once at a time, and without an answer again by itself', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let asked = 0
    const view = await mount(panel, { host: mockHost({ requests: { reading: () => { asked += 1; throw new Error('no worker') } } }) })
    mock.timers.tick(panel.LATE_MS - 1)
    await view.post('due', null) // it takes the place of the panel's own clock
    mock.timers.tick(panel.LATE_MS - 1)
    await view.settled()
    assert.equal(asked, 2)
    mock.timers.tick(1)
    await view.settled()
    assert.equal(asked, 3)
    await view.unmount()
  } finally {
    mock.timers.reset()
  }
})

test('a call that comes while it still waits for an answer is not a second question', async () => {
  const good = scenarios['with Robosled'].requests.reading, turn = () => new Promise((resolve) => setImmediate(resolve))
  let asked = 0, answer = (_: unknown) => {}
  const reading = () => { asked += 1; return (asked === 1 ? good() : new Promise((resolve) => { answer = resolve })) as never }
  const view = await mount(panel, { host: mockHost({ requests: { reading } }) })
  const calls = [view.post('due', null)]
  await turn()
  assert.equal(asked, 2)
  calls.push(view.post('due', null))
  await turn()
  assert.equal(asked, 2)
  answer(good())
  await Promise.all(calls)
  await view.unmount()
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
