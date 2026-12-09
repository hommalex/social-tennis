/**
 * Club number: our own rating on the World Tennis Number scale, 40 (starting
 * out) to 1 (pro), lower is better. It is NOT the official WTN, which the
 * Players tab shows separately.
 *
 * It moves only from game scores, once per session, when the session is
 * finalized (Social Tuesday and Team Tournament alike). Classes (A-D) stay
 * a separate, manual choice: changing a class never changes the number.
 *
 * Stored on the player as clubNumber (one decimal) and clubGames (scored
 * games counted so far, which slows the number down as it settles).
 *
 * How a game counts: a pair's rating is the average of its players. The gap
 * between the two pairs gives the share of games each is expected to win,
 * e.g. 20 vs 24 expects about 5-2. Each player then moves by
 * K x (share actually won - share expected): beating expectations lowers
 * (improves) the number.
 */
const ClubNumber = (() => {
    const MIN = 1, MAX = 40;
    // A gap of SCALE points expects the better pair to win ~91% of games.
    const SCALE = 10;
    // Starting number for a player with no WTN, by class. Unset counts as B.
    const START_BY_LEVEL = { A: 18, B: 24, C: 30, D: 35 };
    // K shrinks from K_NEW to K_SETTLED over the first (K_NEW-K_SETTLED)/K_STEP games.
    const K_NEW = 8, K_SETTLED = 3, K_STEP = 0.5;

    const clamp = (n) => Math.min(MAX, Math.max(MIN, n));
    const round1 = (n) => Math.round(n * 10) / 10;

    /** Starting number: doubles WTN, else singles WTN, else from the class. */
    function startFor(player) {
        const w = player.wtn || {};
        if (typeof w.doubles === 'number') return clamp(round1(w.doubles));
        if (typeof w.singles === 'number') return clamp(round1(w.singles));
        return START_BY_LEVEL[player.level] || START_BY_LEVEL.B;
    }

    function current(player) {
        return typeof player.clubNumber === 'number' ? player.clubNumber : startFor(player);
    }

    /** Share of games pair A is expected to win (lower rating = stronger). */
    function expectedShare(ratingA, ratingB) {
        return 1 / (1 + Math.pow(10, (ratingA - ratingB) / SCALE));
    }

    function kFor(player) {
        return Math.max(K_SETTLED, K_NEW - (player.clubGames || 0) * K_STEP);
    }

    /**
     * Apply one session's scored games to the players' club numbers.
     * rounds: [{ games: [{ pairA:{p1,p2}, pairB:{p1,p2}, scoreA, scoreB, status, noScore }] }]
     * players: the master player list (mutated in place).
     *
     * Every game is judged against the numbers players had at the start of the
     * session, so the order games were played in does not matter. Games with
     * no score, a ghost, or a player no longer on the list are skipped.
     * Returns the number of players whose number was set or changed.
     */
    function applySession(rounds, players) {
        const byId = new Map(players.map(p => [p.id, p]));
        const before = new Map();      // id -> rating at session start
        const delta = new Map();       // id -> summed change
        const played = new Map();      // id -> scored games this session
        const ratingOf = (p) => {
            if (!before.has(p.id)) before.set(p.id, current(p));
            return before.get(p.id);
        };

        (rounds || []).forEach(round => (round.games || []).forEach(game => {
            if (game.status !== 'finished' || game.noScore) return;
            const a = Number(game.scoreA) || 0, b = Number(game.scoreB) || 0;
            if (a + b <= 0) return;

            const side = (pair) => [pair && pair.p1, pair && pair.p2].filter(Boolean);
            const sideA = side(game.pairA), sideB = side(game.pairB);
            if (!sideA.length || sideA.length !== sideB.length) return;
            const all = [...sideA, ...sideB];
            if (all.some(p => p.isGhost || !byId.has(p.id))) return;

            const masterA = sideA.map(p => byId.get(p.id));
            const masterB = sideB.map(p => byId.get(p.id));
            const avg = (list) => list.reduce((s, p) => s + ratingOf(p), 0) / list.length;
            const expectedA = expectedShare(avg(masterA), avg(masterB));
            const surpriseA = a / (a + b) - expectedA;   // > 0: pair A did better than expected

            const move = (p, surprise) => {
                // Doing better than expected lowers (improves) the number.
                delta.set(p.id, (delta.get(p.id) || 0) - kFor(p) * surprise);
                played.set(p.id, (played.get(p.id) || 0) + 1);
            };
            masterA.forEach(p => move(p, surpriseA));
            masterB.forEach(p => move(p, -surpriseA));
        }));

        played.forEach((count, id) => {
            const p = byId.get(id);
            p.clubNumber = clamp(round1(before.get(id) + delta.get(id)));
            p.clubGames = (p.clubGames || 0) + count;
        });
        return played.size;
    }

    function format(n) {
        return typeof n === 'number' ? n.toFixed(1) : '-';
    }

    return { applySession, startFor, current, expectedShare, format };
})();
