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

export const sampleLookup = "segments?bv=BV111421b7mp&cid=1616064807";
export function classifyLookup(rows, community = true) {
    if (!Array.isArray(rows)) return "invalid";
    if (!rows.length) return "empty";
    // Point highlights and full-video labels are the two legal zero-length actions.
    const validRange = (start, end, action) => Number.isFinite(start) && start >= 0 && Number.isFinite(end) &&
        (action === "poi" ? end === start : action === "full" ? start === 0 && end === 0 : end > start);
    if (community) {
        return rows.every(row => row?.videoID === "BV111421b7mp" &&
            (row.cid === undefined || row.cid === "1616064807" || row.cid === 1616064807) &&
            validRange(row.startTime, row.endTime, row.actionType)) ? "ok" : "invalid";
    }
    if (!rows.every(row => typeof row?.videoID === "string" && /^BV[a-zA-Z0-9]{10}$/.test(row.videoID) && Array.isArray(row.segments))) return "invalid";
    if (rows.every(row => !row.segments.length)) return "empty";
    return rows.every(row => row.segments.every(item => {
        const range = item?.segment;
        return Array.isArray(range) && range.length === 2 && validRange(range[0], range[1], item.actionType);
    })) ? "ok" : "invalid";
}

export function classifyReady(data) {
    if (data?.ready === false) return "notReady";
    if (data?.ready !== true) return "invalid";
    if (data.readOnly === true) return "readOnly";
    return data.readOnly === undefined || data.readOnly === false ? "ok" : "invalid";
}

export function checkLabel(reason, locale) {
    const translations = {
        readOnly: ["只读", "唯讀", "Read-only", "読み取り専用"],
        notReady: ["未就绪", "尚未就緒", "Not ready", "準備中"],
        limited: ["请求受限，请稍后再试", "請求受限，請稍後再試", "Rate limited. Try later.", "制限中。しばらくお待ちください"],
        timeout: ["请求超时", "請求逾時", "Timed out", "タイムアウト"],
        empty: ["无测试样本", "無測試樣本", "No sample", "サンプルなし"],
        invalid: ["返回内容异常", "回傳內容異常", "Invalid response", "応答形式が不正です"],
        network: ["连接失败", "連線失敗", "Connection failed", "接続失敗"],
    };
    return translations[reason]?.[["zh-CN", "zh-TW", "en", "ja"].indexOf(locale)] ?? reason;
}

const probes = [
    ["ready", "ready", data => data?.ready === true && data.readOnly === undefined ? "invalid" : classifyReady(data)],
    ["segments", sampleLookup, data => classifyLookup(data)],
    ["overview", "overview", data => validOverview(data) && data.totals.segments > 0 ? "ok" : "invalid"],
];
export async function checkServices() {
    return Promise.all(probes.map(async ([id,path,classify]) => {
        const start = performance.now();
        let code = null, reason;
        try {
            const response = await fetch(apiBase+path, {signal:AbortSignal.timeout(10000),credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"});
            code = response.status;
            reason = response.ok ? classify(await response.json()) : code === 429 ? "limited" : "HTTP " + code;
        } catch (error) {
            reason = error.name === "TimeoutError" ? "timeout" : code ? "invalid" : "network";
        }
        return {id,ok:reason === "ok",code,reason,ms:Math.round(performance.now()-start)};
    }));
}
