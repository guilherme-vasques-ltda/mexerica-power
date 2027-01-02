import { LocalVideo } from './history'
import { useLocalVideos } from './useLocalVideos.ts'

export function useChannelLocalVideo(
  team: string,
  chat: string,
  lastPost: string | undefined,
  owner: string,
) {
  const { scope, ids } = useLocalVideos(team, chat, lastPost, owner)

  return (message: string, sender?: string) =>
    sender === owner && scope && ids?.has(message) ? (
      <LocalVideo key={JSON.stringify(scope)} scope={scope} id={message} />
    ) : null
}
