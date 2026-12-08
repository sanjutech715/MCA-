const crypto = require('crypto');

/**
 * Creates an unbiased deterministic PRNG stream backed by HMAC-SHA256(seed, counter).
 * Rejection sampling eliminates modulo bias.
 */
function createSeededRng(seed) {
  let counter = 0;
  return function nextInt(max) {
    if (!Number.isInteger(max) || max <= 0) {
      throw new Error(`Invalid max bound for RNG: ${max}`);
    }
    if (max === 1) return 0;
    const limit = Math.floor(0x100000000 / max) * max;
    for (;;) {
      const digest = crypto
        .createHmac('sha256', seed)
        .update(String(counter++))
        .digest();
      const val = digest.readUInt32BE(0);
      if (val < limit) {
        return val % max;
      }
    }
  };
}

function shuffleWithRng(items, rng) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getRoundLabel(playerCount, roundNumber) {
  if (playerCount <= 2) return 'Final';
  if (playerCount <= 4) return 'Semi Finals';
  if (playerCount <= 8) return 'Quarter Finals';
  if (playerCount <= 16) return 'Round of 16';
  if (playerCount <= 32) return 'Round of 32';
  return `Round ${roundNumber}`;
}

/**
 * Generates fair knockout pairings from an active player list.
 * - Uses cryptographically secure random seed + HMAC-SHA256 Fisher-Yates shuffle.
 * - Assigns at most one random bye to a player who has not previously received a bye.
 * - When prioritizeCrossSection is true (Round 1), pairs Section A vs Section B
 *   as far as mathematically possible, then randomly pairs any remainder.
 * - Randomizes White/Black colors for each pairing.
 */
function generatePairings(players, prioritizeCrossSection = false, providedSeed = null) {
  if (!Array.isArray(players) || players.length < 2) {
    throw new Error('At least 2 players are required to generate pairings');
  }

  const seed = providedSeed || crypto.randomBytes(32).toString('hex');
  const rng = createSeededRng(seed);

  let pool = shuffleWithRng(players, rng);
  let byePlayer = null;

  if (pool.length % 2 === 1) {
    const byeEligible = pool.filter((p) => !p.bye_used);
    if (byeEligible.length === 0) {
      throw new Error('No bye-eligible players remain (multiple byes prohibited)');
    }
    byePlayer = byeEligible[rng(byeEligible.length)];
    pool = pool.filter((p) => p.id !== byePlayer.id);
  }

  const rawPairs = [];
  if (prioritizeCrossSection) {
    const secA = pool.filter((p) => p.section === 'A');
    const secB = pool.filter((p) => p.section === 'B');
    while (secA.length > 0 && secB.length > 0) {
      rawPairs.push([secA.pop(), secB.pop()]);
    }
    const remainder = shuffleWithRng([...secA, ...secB], rng);
    for (let i = 0; i < remainder.length; i += 2) {
      rawPairs.push([remainder[i], remainder[i + 1]]);
    }
  } else {
    for (let i = 0; i < pool.length; i += 2) {
      rawPairs.push([pool[i], pool[i + 1]]);
    }
  }

  const shuffledPairs = shuffleWithRng(rawPairs, rng).map(([p1, p2]) =>
    rng(2) === 0 ? { white: p1, black: p2 } : { white: p2, black: p1 }
  );

  return {
    seed,
    pairs: shuffledPairs,
    bye: byePlayer,
  };
}

module.exports = {
  createSeededRng,
  shuffleWithRng,
  getRoundLabel,
  generatePairings,
};
