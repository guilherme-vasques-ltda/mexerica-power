// Deduplicate by message id, then coalesce matching unrestricted resource
// deliveries while preserving every fire the parked message will settle.
export const ENQUEUE_PENDING_MESSAGE = `
        redis.call('SADD', KEYS[2], ARGV[3])
        local incoming = cjson.decode(ARGV[1])
        for index, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
          local ok, item = pcall(cjson.decode, raw)
          if ok and type(item) == 'table' then
            if item.id == incoming.id then return 1 end
            local restricted = item.triggerReadOnly == true
            for _, fire in ipairs(item.triggerContexts or {}) do
              if fire.readOnly == true then restricted = true end
            end
            if ARGV[2] ~= '' and not restricted and item.source == 'agent.resource'
              and type(item.metadata) == 'table'
              and tostring(item.metadata.resourceUrl) .. ' ' .. tostring(item.renderedText) == ARGV[2] then
              if incoming.triggerContexts then
                item.triggerContexts = item.triggerContexts or {}
                for _, fire in ipairs(incoming.triggerContexts) do table.insert(item.triggerContexts, fire) end
                redis.call('LSET', KEYS[1], index - 1, cjson.encode(item))
              end
              return 1
            end
          end
        end
        redis.call('RPUSH', KEYS[1], ARGV[1])
        return 1
      `
