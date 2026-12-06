const base = "https://bili-community-segments-pilot-20261205.young-heart-7bbd.workers.dev/community/api/";
const probes = [
    ["ready", "ready", data => data.ready === true && data.readOnly === false],
    ["segments", "segments?bv=BV111421b7mp&cid=1616064807", data => Array.isArray(data) && data.some(row =>
        row.videoID === "BV111421b7mp" && Number.isFinite(row.startTime) && row.endTime > row.startTime)],
    ["overview", "overview", data => Array.isArray(data.trend) && data.trend.length === 14 &&
        data.trend.at(-1).day === data.today && data.totals.segments > 0 &&
        Object.values(data.categories).reduce((sum,n) => sum+n,0) === data.totals.segments],
];
export async function checkServices() {
    return Promise.all(probes.map(async ([id,path,valid]) => {
        const start = performance.now();
        try {
            const response = await fetch(base+path, {signal:AbortSignal.timeout(10000),credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"});
            const ok = response.ok && valid(await response.json());
            return {id,ok,code:response.status,ms:Math.round(performance.now()-start)};
        } catch { return {id,ok:false,code:null,ms:Math.round(performance.now()-start)}; }
    }));
}
