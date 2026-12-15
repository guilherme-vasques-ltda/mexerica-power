# Desktop crash-report retention

Desktop crash uploads are off until enabled on that computer. Turning them off
stops uploads; an older client can also tell the server to discard an upload.
The existing usage-analytics behavior is unchanged.

The upload format and report ID are unchanged. The server checks the minidump
signature and retains only one record: the report ID, receipt time, size, and
recognized app and Electron versions, platform, architecture, and process type.
New reports do not keep a minidump, device identifier, network address, memory
or uptime annotations, or a separate analytics event.

MongoDB expires the record seven days after receipt. Its TTL monitor removes
eligible records asynchronously, so physical deletion can follow the cutoff.
The existing deployment gate for receiving reports is unchanged. Neither the
historical object-store prefix nor previously emitted analytics events are read,
migrated, or removed by this change; any cleanup of legacy copies is separate.
