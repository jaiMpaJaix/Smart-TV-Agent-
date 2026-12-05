interface RateBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateBucket>();

function pruneStaleBuckets(now: number, maxWindowMs: number) {
  if (buckets.size < 500) return;
  for (const [key, bucket] of buckets.entries()) {
    const fresh = bucket.timestamps.filter((ts) => now - ts < maxWindowMs);
    if (fresh.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = fresh;
    }
  }
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

export interface RateLimitCheck {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkSlidingWindowRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitCheck {
  const now = Date.now();
  pruneStaleBuckets(now, windowMs);

  const existing = buckets.get(key);
  const recent = existing
    ? existing.timestamps.filter((ts) => now - ts < windowMs)
    : [];

  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    const retryMs = Math.max(1000, windowMs - (now - oldest));
    buckets.set(key, { timestamps: recent });
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(retryMs / 1000),
    };
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });
  return {
    allowed: true,
    retryAfterSeconds: 0,
  };
}
