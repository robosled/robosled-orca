// What `orca plugin check` and `orca plugin shot --scenario` draw.
import { defineCheck } from 'orca/testing'
import { sample, withRobosled } from './samples.ts'

export default defineCheck({
  'without Robosled': { requests: { reading: () => sample() } },
  'with Robosled': { requests: { reading: () => sample(withRobosled) } },
  'Robosled does not answer': { requests: { reading: () => sample({ robosled: { state: 'silent' } }) } },
  'cannot read': { requests: { reading: () => { throw new Error('vm_stat gave no memory figures') } } }
})
