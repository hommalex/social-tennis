/**
 * World Tennis Number client.
 *
 * Talks to the public WTN GraphQL endpoint (the one the worldtennisnumber.com
 * site uses). It needs no key and sends CORS headers, so — unlike Spond — the
 * browser calls it directly, no relay. Docs: https://docs.worldtennisnumber.com/api-docs/
 *
 * A player is linked once by searching their name and storing their WTN
 * `tennisID` (e.g. "MUR1109642") on the player as `wtnId`. Refreshing then
 * re-reads every linked player by that id, in one request.
 *
 * WTN runs from 40 (starting out) to 1 (pro): lower is better.
 */
const WtnClient = (() => {
    const ENDPOINT = "https://prd-itf-kube.clubspark.pro/tods-gw-api/graphql";
    // Ids go into the query text (one aliased field per player), so only
    // accept the plain id shape the API hands out.
    const ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
    const BATCH_SIZE = 40;

    async function gql(query, variables) {
        let res;
        try {
            res = await fetch(ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query, variables }),
            });
        } catch (err) {
            throw new Error("Could not reach World Tennis Number. Check the connection and try again.");
        }
        let body = null;
        try { body = await res.json(); } catch (e) { /* handled below */ }
        if (!res.ok || !body) {
            throw new Error(`World Tennis Number answered ${res.status}.`);
        }
        if (body.errors && body.errors.length && !body.data) {
            throw new Error("World Tennis Number: " + body.errors[0].message);
        }
        return body.data;
    }

    // [{tennisNumber, type: 'SINGLE'|'DOUBLE', confidence, ratingDate}] -> compact record
    function toRecord(numbers) {
        const list = numbers || [];
        const single = list.find(n => n.type === "SINGLE");
        const double = list.find(n => n.type === "DOUBLE");
        const dates = list.map(n => n.ratingDate).filter(Boolean).sort();
        return {
            singles: single ? single.tennisNumber : null,
            doubles: double ? double.tennisNumber : null,
            singlesConfidence: single ? single.confidence : null,
            doublesConfidence: double ? double.confidence : null,
            ratingDate: dates.length ? dates[dates.length - 1].slice(0, 10) : null,
            checkedAt: new Date().toISOString().slice(0, 10),
        };
    }

    /**
     * Search people by name. nationality: ISO-3 code ('IRL') or '' for any.
     * ratedOnly: skip people who have no singles WTN (most of the 4M+ records).
     */
    async function search(term, { nationality = "IRL", ratedOnly = true, limit = 25 } = {}) {
        const filter = { search: { term: term.trim() } };
        if (nationality) filter.nationalityCodes = [nationality];
        if (ratedOnly) filter.ratings = [{ type: "ITF", rating: { gte: 1 } }];
        const data = await gql(
            `query Search($filter: PublicPersonFilterOptions, $page: PaginationArgs) {
                publicPersons(filter: $filter, pageArgs: $page) {
                    totalItems
                    items {
                        tennisID standardGivenName standardFamilyName nationalityCode birthYear sex
                        worldTennisNumbers { tennisNumber type confidence ratingDate }
                    }
                }
            }`,
            { filter, page: { limit, skip: 0 } }
        );
        const result = data.publicPersons || { totalItems: 0, items: [] };
        return {
            total: result.totalItems || 0,
            people: (result.items || []).map(p => ({
                tennisId: p.tennisID,
                name: [p.standardGivenName, p.standardFamilyName].filter(Boolean).join(" "),
                nationality: p.nationalityCode || "",
                birthYear: p.birthYear || null,   // 0 means unknown
                sex: p.sex || "",
                wtn: toRecord(p.worldTennisNumbers),
            })),
        };
    }

    /**
     * Current WTN for many ids. Returns Map(tennisId -> record | null);
     * null means the id answered with no WTN (unrated, removed or hidden).
     */
    async function getMany(tennisIds) {
        const ids = [...new Set(tennisIds)].filter(id => ID_PATTERN.test(id));
        const out = new Map();
        for (let i = 0; i < ids.length; i += BATCH_SIZE) {
            const chunk = ids.slice(i, i + BATCH_SIZE);
            const fields = chunk.map((id, k) =>
                `p${k}: worldTennisNumber(tennisID: ${JSON.stringify(id)}) { tennisNumber type confidence ratingDate }`
            ).join("\n");
            const data = await gql(`query Refresh {\n${fields}\n}`);
            chunk.forEach((id, k) => {
                const numbers = data ? data[`p${k}`] : null;
                out.set(id, numbers && numbers.length ? toRecord(numbers) : null);
            });
        }
        return out;
    }

    // 12.345 -> "12.3", null -> "–"
    function format(n) {
        return typeof n === "number" ? n.toFixed(1) : "–";
    }

    return { search, getMany, format };
})();
