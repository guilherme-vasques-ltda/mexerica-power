// Queue drains preserve a held computer wait and everything that arrived after it.
export const DRAIN_FOR_ACTOR = `
            local items = redis.call('LRANGE', KEYS[1], 0, -1)
            redis.call('DEL', KEYS[1])
            local selected = {}
            local sources = ARGV[3] ~= '' and cjson.decode(ARGV[3]) or nil
            local held = false
            for _, raw in ipairs(items) do
              local ok, item = pcall(cjson.decode, raw)
              if ok and type(item) == 'table' and item.computerWait then held = true end
              local matches = not held and ok and type(item) == 'table' and (
                item.actorUserId == ARGV[1] or
                (item.actorUserId == nil and ARGV[2] == '1')
              )
              if matches and sources then
                local listed = false
                for _, source in ipairs(sources) do
                  if item.source == source then listed = true end
                end
                matches = listed
              end
              if matches then
                table.insert(selected, raw)
              else
                redis.call('RPUSH', KEYS[1], raw)
              end
            end
            return selected
          `

export const DRAIN_ALL = `
            local items = redis.call('LRANGE', KEYS[1], 0, -1)
            redis.call('DEL', KEYS[1])
            local selected = {}
            local held = false
            for _, raw in ipairs(items) do
              local ok, item = pcall(cjson.decode, raw)
              if ok and type(item) == 'table' and item.computerWait then held = true end
              if held then redis.call('RPUSH', KEYS[1], raw)
              else
                table.insert(selected, raw)
              end
            end
            return selected
          `
