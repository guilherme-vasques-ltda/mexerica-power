// Stand in for the two conversation views, so the real session pane can switch between them.
import { PrivateMedia } from '../../src/mexerica/broadcast-mode/PrivateMedia'

import { magenta } from './media'

const picture = magenta(160, 100)

// Both draw the same file, so only covering on the switch keeps it hidden.
const view = (name: string) => (
  <div data-pane={name} className="p-2">
    <PrivateMedia itemKey="shared-file">
      <img src={picture} alt="" width={160} height={100} />
    </PrivateMedia>
  </div>
)

export const ChannelPane = () => view('chat')
export const WorkspaceAgentPane = ({ foreground }: { foreground?: boolean }) =>
  foreground ? view('task') : null
export const WorkspaceBotsStart = () => null
