export const apiBase = "https://bili-community-segments-pilot-20261205.young-heart-7bbd.workers.dev/community/api/";
const validCount = value => Number.isSafeInteger(value) && value >= 0;

const minute = 60_000;
const interval = 30 * minute;
const offset = 5 * minute; // Worker cron runs at :05 and :35, not necessarily at second zero.
const slotOf = time => Math.floor((time - offset) / interval);
const fields = ["ready", "segments", "overview"];

// Keep the public timeline and the scheduled check on the same clock.
export function healthWindow(payload, now = Date.now()) {
    const rows = payload?.checks;
    if (!Array.isArray(rows) || !rows.length || rows.length > 48) throw Error("Missing or invalid history");
    const slots = new Map();
    for (const row of rows) {
        const scheduled = row?.scheduledAt;
        const checked = row?.checkedAt;
        if (!Number.isSafeInteger(scheduled) || scheduled <= 0 || scheduled > now + minute ||
            Math.floor(scheduled / minute) % 30 !== offset / minute ||
            !Number.isSafeInteger(checked) || checked < scheduled - minute || checked > now + minute ||
            !fields.every(field => typeof row[field] === "boolean")) throw Error("Invalid health record");
        const slot = slotOf(scheduled);
        if (slots.has(slot)) throw Error("Duplicate health interval");
        slots.set(slot, row);
    }
    // Allow five minutes for a new check. A delayed write cannot replace a missed run.
    const latest = Math.max(...slots.keys());
    const end = Math.max(latest, slotOf(now - 5 * minute));
    const timeline = Array.from({length: 48}, (_, i) => {
        const sample = slots.get(end - i);
        const scheduledAt = sample?.scheduledAt ?? (end - i) * interval + offset;
        return { scheduledAt, sample, ok: sample && fields.every(field => sample[field]) };
    });
    const failed = timeline.filter(slot => slot.ok === false).length;
    const missing = timeline.filter(slot => !slot.sample).length;
    return {timeline, latest: slots.get(latest), ok: timeline[0].ok === true, failed, missing, passed: 48 - failed - missing};
}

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
