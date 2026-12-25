// What the panel asks and the worker answers.
import type { View } from './model.ts'

declare module 'orca' {
  interface PluginRequests {
    /** `look: false` reads nothing and only asks for the next `due`. */
    reading: { input: { look: boolean }; output: View | null }
  }
  interface PluginPanelEvents {
    /** Time for that panel to ask again. A panel that is closed does not, so the worker rests. */
    due: null
  }
}
