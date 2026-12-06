# When a local agent loses its connection

If the connection drops after a local runtime accepts a turn, the conversation
keeps the output the server received and shows a system notice. The notice means
the server cannot confirm all output or actions. The server reconnects to the
same attached session when it can. It does not send the admitted turn again,
including a turn started by a schedule.

Reconnecting the session is different from recovering the turn:

| What happened                                            | What to expect                                                                                                                                                                                              |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The computer stayed on and the runtime process survived. | The existing connection recovery can reattach the session and receive new output that the runtime still routes to it. The agent may still stop because its model, a tool, or an approval needs the network. |
| The runtime or agent process stopped.                    | Reconnecting can reveal that the inner session is gone. Saved history is not a checkpoint of the running process. Check what ran before deciding whether to ask the agent to continue.                      |
| The computer shut down.                                  | No local work runs while it is off. Until it reconnects, the server cannot distinguish a shutdown from a network outage. Returning online does not restart the old turn.                                    |

The client can catch up on events that reached the server and on the saved
conversation. Output produced during the outage is not guaranteed to arrive.
There is no two-hour execution or delivery guarantee.

If the turn was already paused and its stream is closed, the warning is
available through the target conversation's saved history. If that write also
fails, there is no live stream left to deliver it. For work sent from another
conversation, check the target conversation; the warning does not start a new
turn in the sender's conversation.

## Future end-to-end test

Use a disposable Mac and an isolated test server. Start an admitted local turn
with a test agent that appends to a disposable file once and emits numbered
updates. Capture output before cutting the network for two hours. Reconnect
without sending a new message; check the notice, the attachment, the file
counter, and the updates received before and after reconnect. Count missing and
duplicate updates separately. Run a second conversation on a different device
to check that it cannot answer for the first.

Repeat with the agent process stopped during the outage, and again with the
computer shut down. In all cases, verify that the original request is not
automatically submitted again. Separately test a disconnected viewer with the
runtime still online; that is a client catch-up test, not a runtime outage.
