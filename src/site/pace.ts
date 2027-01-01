/** Up to this time between two pictures, water looks smooth. */
const SMOOTH_MS = 26;
/** Slower than this is no longer water. Browsers that save power draw a picture every 33 or 50 ms, and that is fine. */
const TOO_SLOW_MS = 60;
const LOWEST_QUALITY = 0.45;
const STEP = 0.72;
/** So many pictures are judged together, so that one hiccup changes nothing. */
const ROUND = 90;

/**
 * Watches how quickly pictures follow each other and says how sharp the water may be, and when it has to rest.
 * `isLimited`: a smaller picture does not come faster, because something outside the page sets the pace.
 */
export function createPace(quality = 1, isLimited = false) {
  let sum = 0;
  let count = 0;
  let before = Infinity;
  let isWanted = false;

  return {
    get quality(): number { return quality; },
    /** Somebody pressed Play. From now on the water only stops when they say so. */
    insist(): void { isWanted = true; sum = count = 0; },
    /** `took`: milliseconds since the picture before. False when the water has to rest. */
    goesOn(took: number): boolean {
      sum += Math.min(took, 100);
      if (++count < ROUND) return true;
      const tempo = sum / count;
      sum = count = 0;
      if (tempo <= SMOOTH_MS) return true;
      if (isLimited) return tempo <= TOO_SLOW_MS || isWanted;
      if (tempo > before * 0.85) {
        isLimited = true;
        quality /= STEP;
      } else if (quality < LOWEST_QUALITY) {
        return isWanted;
      } else {
        before = tempo;
        quality *= STEP;
      }
      return true;
    },
  };
}
