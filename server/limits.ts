/** One home network gets a whole /64 of IPv6 addresses, so the first four groups count as one visitor. */
export function visitor(ip: string): string {
  if (!ip.includes(':') || ip.startsWith('::ffff:')) return ip;
  const [head = '', tail] = ip.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail?.split(':').filter(Boolean) ?? [];
  const zeros = Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0');
  return [...left, ...zeros, ...right].slice(0, 4).join(':');
}

/** ponytail: fixed window in the memory of one process. On Cloudflare the rate limit binding does this job. */
export function createLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }): (ip: string) => boolean {
  let start = now();
  let counts = new Map<string, number>();
  return (ip) => {
    if (now() - start >= windowMs) {
      start = now();
      counts = new Map();
    }
    const key = visitor(ip);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
}
