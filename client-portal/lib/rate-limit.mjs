// Failed-attempt limiter: `max` failures per `windowMs` per key, in memory.
export class RateLimiter {
  constructor({ max = 5, windowMs = 15 * 60 * 1000 } = {}) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map(); // key -> timestamps of failures
  }
  _recent(key, now) {
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }
  isBlocked(key, now = Date.now()) {
    return this._recent(key, now).length >= this.max;
  }
  fail(key, now = Date.now()) {
    const list = this._recent(key, now);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 10000) this.prune(now);
  }
  reset(key) {
    this.hits.delete(key);
  }
  prune(now = Date.now()) {
    for (const key of [...this.hits.keys()]) this._recent(key, now);
  }
}
