import { sky } from './copy.ts'

import type { EngineStatus } from '../../../../../packages/skyberga/src/engine-status.ts'

const GRANT = {
  accessibility: () => sky('Accessibility'),
  screen: () => sky('Screen Recording'),
}

/** What the engine card says, so the person knows the limit before a task starts (MEP-1078). */
export function engineLine(status: EngineStatus | null): { text: string; problem: boolean } {
  if (!status) return { text: sky('I could not check the engine on this computer.'), problem: true }
  switch (status.state) {
    case 'ready':
      return {
        text: sky('Cua Driver {version}, built into Mexerica, is ready on this computer.', {
          version: status.version,
        }),
        problem: false,
      }
    case 'permission':
      return {
        text: sky(
          'Cua Driver {version} is here, but macOS has not allowed {grants} yet. Turn it on in System Settings › Privacy & Security.',
          {
            version: status.version,
            grants: status.missing.map((grant) => GRANT[grant]()).join(', '),
          },
        ),
        problem: true,
      }
    case 'outdated':
      return {
        text: sky(
          'This copy has Cua Driver {version}; Skyberga needs {required} or newer. Update Mexerica.',
          {
            version: status.version,
            required: status.required,
          },
        ),
        problem: true,
      }
    case 'missing':
      return {
        text:
          status.looked === 'developer'
            ? sky('The engine is not in the developer runtime folder. Prepare the runtime again.')
            : sky('The engine is not inside this copy of Mexerica. Update or reinstall Mexerica.'),
        problem: true,
      }
    case 'not_starting':
      return {
        text: sky(
          'The engine is here but did not start. Restart Mexerica; if it keeps failing, reinstall it.',
        ),
        problem: true,
      }
    case 'unsupported':
      return { text: sky('The engine runs on macOS and Windows only.'), problem: true }
  }
}
