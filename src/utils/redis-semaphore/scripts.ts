export const ACQUIRE_SCRIPT = `
  local key = KEYS[1]
  local now = tonumber(ARGV[1])
  local token = ARGV[2]
  local max = tonumber(ARGV[3])
  local ttl = tonumber(ARGV[4])

  redis.call('ZREMRANGEBYSCORE', key, 0, now - 1)

  local current = redis.call('ZCARD', key)
  if current < max then
    redis.call('ZADD', key, now + ttl, token)
    return 1
  end
  return 0
`;

export const EXTEND_SCRIPT = `
  local key = KEYS[1]
  local now = tonumber(ARGV[1])
  local token = ARGV[2]
  local ttl = tonumber(ARGV[3])

  redis.call('ZREMRANGEBYSCORE', key, 0, now - 1)

  local score = redis.call('ZSCORE', key, token)
  if score then
    redis.call('ZADD', key, now + ttl, token)
    return 1
  end
  return 0
`;

export const RELEASE_SCRIPT = `
  local key = KEYS[1]
  local token = ARGV[1]

  redis.call('ZREM', key, token)
  return 1
`;
