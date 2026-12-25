import { atom, Badge, Box, Code, Heading, Link, plugin, Progress, read, set, Skeleton, Stack, Text, type PanelContext } from 'orca'
import { size, type Level, type Row, type View } from './model.ts'
import './protocol.ts'

const shown = atom<View | null>(null)
const failure = atom('')

/** Without a `due` for so long after an answer or a failure, the worker is gone: asking starts it again. */
export const LATE_MS = 20_000

export function setup(ctx: PanelContext): void {
  let late: ReturnType<typeof setTimeout> | undefined, asking = false
  const ask = async (): Promise<void> => {
    if (asking) return
    asking = true
    clearTimeout(late)
    try {
      const next = await plugin.request('reading', { look: read(ctx.visible) || read(shown) === null })
      if (next) set(shown, next)
      set(failure, '')
    } catch (error) {
      set(failure, error instanceof Error ? error.message : 'no answer')
    }
    asking = false
    if (!ctx.signal.aborted) late = setTimeout(ask, LATE_MS)
  }
  ctx.subscriptions.push(plugin.on('due', ask))
  void ask()
}

/** The Mac's own memory pressure, not an amount: it can be normal with little free. */
const LEVELS: Record<Level, [string, 'success' | 'warning' | 'danger']> = {
  normal: ['Normal', 'success'], tight: ['Tight', 'warning'], critical: ['Critical', 'danger']
}

function Line({ row, right }: { row: Row; right?: string }) {
  return (
    <Stack gap="none">
      <Box direction="row" justify="between" gap="sm">
        <Text truncate>{row.title}</Text>
        {right ? <Box shrink={false}><Text>{right}</Text></Box> : null}
      </Box>
      {row.detail ? <Text size="xs" muted>{row.detail}</Text> : null}
    </Stack>
  )
}

function Section({ title, rows, right }: { title: string; rows: Row[]; right: (row: Row) => string | undefined }) {
  if (rows.length === 0) return null
  return (
    <Stack gap="sm">
      <Heading level={3}>{title}</Heading>
      {rows.map((row) => <Line key={row.key} row={row} right={right(row)} />)}
    </Stack>
  )
}

const used = (row: Row) => (row.mib ? size(row.mib) : 'starting')

function About({ state }: { state: View['robosled'] }) {
  if (state === 'ok') return null
  if (state === 'silent') return <Text size="xs" muted>Robosled is installed but did not answer, so its commands are not shown.</Text>
  if (state === 'unreadable') return <Text size="xs" muted>This plugin and this version of Robosled do not fit together, so its commands are not shown. Update both.</Text>
  return (
    <Text size="xs" muted>
      Robosled makes test runs and builds wait until the memory they need is free: <Code>brew install robosled/tap/robosled</Code>{' '}
      <Link href="https://github.com/robosled/robosled#install">Other ways to install</Link>
    </Text>
  )
}

export default function Panel() {
  const v = read(shown), problem = read(failure)
  if (!v) return problem ? <Text tone="danger">Could not read this machine: {problem}</Text> : <Skeleton lines={6} label="Reading this machine" />
  const [level, tone] = LEVELS[v.level]
  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Box direction="row" justify="between" gap="sm">
          <Heading level={2}>{size(v.usedMib)} of {size(v.totalMib)} in use</Heading>
          <Badge tone={tone}>{level}</Badge>
        </Box>
        <Progress label="Memory in use" labelHidden value={Math.min(100, Math.round((v.usedMib / v.totalMib) * 100))} />
        {v.swapMib >= 100 || v.admitsMib !== undefined ? (
          <Text size="xs" muted>
            {[v.admitsMib !== undefined && (v.admitsMib > 0 ? `${size(v.admitsMib)} free for the next command` : 'a new command would wait'), v.swapMib >= 100 && `${size(v.swapMib)} in swap`].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        {problem ? <Text size="xs" tone="warning">Not up to date: {problem}</Text> : null}
      </Stack>
      <Section title="Running commands" rows={v.jobs} right={used} />
      <Section title="Waiting" rows={v.waiting} right={(row) => `needs ${size(row.mib ?? 0)}`} />
      <Section title="On other machines" rows={v.sent} right={() => undefined} />
      <Section title={v.jobs.length > 0 ? 'Agents, without those commands' : 'Agents and what they started'} rows={v.agents} right={used} />
      <Section title="Everything else" rows={[...v.apps, ...v.rest]} right={used} />
      <About state={v.robosled} />
    </Stack>
  )
}
