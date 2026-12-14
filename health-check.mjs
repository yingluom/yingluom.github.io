export const apiBase = "https://bili-community-segments-pilot-20261205.young-heart-7bbd.workers.dev/community/api/";
const validCount = value => Number.isSafeInteger(value) && value >= 0;

export function validOverview(data) {
    if (!data?.totals || !data.categories || typeof data.categories !== "object" || Array.isArray(data.categories)) return false;
    if (!["segments", "skips", "contributors", "savedMs"].every(key => validCount(data.totals[key]))) return false;
    const counts = Object.values(data.categories);
    if (!counts.every(validCount) || counts.reduce((sum, n) => sum + n, 0) !== data.totals.segments) return false;
    if (!Array.isArray(data.trend) || data.trend.length !== 14 || !data.trend.at(-1)?.available) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.today) || data.today !== data.trend.at(-1).day) return false;
    const lastDay = Date.parse(data.today);
    if (!Number.isFinite(lastDay)) return false;
    return data.trend.every((row, index) => {
        const expected = new Date(lastDay - (13 - index) * 86400000).toISOString().slice(0, 10);
        return row?.day === expected && (row.available === false || (row.available === true &&
            ["submissions", "contributors", "skips", "savedMs"].every(key => validCount(row[key]))));
    });
}

const probes = [
    ["ready", "ready", data => data.ready === true && data.readOnly === false],
    ["segments", "segments?bv=BV111421b7mp&cid=1616064807", data => Array.isArray(data) && data.some(row =>
        row.videoID === "BV111421b7mp" && Number.isFinite(row.startTime) && row.endTime > row.startTime)],
    ["overview", "overview", data => validOverview(data) && data.totals.segments > 0],
];
export async function checkServices() {
    return Promise.all(probes.map(async ([id,path,valid]) => {
        const start = performance.now();
        let code = null;
        try {
            const response = await fetch(apiBase+path, {signal:AbortSignal.timeout(10000),credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"});
            code = response.status;
            const ok = response.ok && valid(await response.json());
            return {id,ok,code:response.status,ms:Math.round(performance.now()-start)};
        } catch { return {id,ok:false,code,ms:Math.round(performance.now()-start)}; }
    }));
}
