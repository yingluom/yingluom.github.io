import "./theme.js";
import {checkServices} from "./health-check.mjs";
const locale = document.documentElement.lang;
const button = document.querySelector("button");
const status = document.querySelector("#current");
async function refresh() {
    button.disabled = true;
    status.textContent = status.dataset.checking;
    try {
        const results = await checkServices();
        for (const result of results) {
            const output = document.getElementById(result.id);
            const label = result.ok ? status.dataset.healthy : result.code ? status.dataset.failed+" · HTTP "+result.code : status.dataset.offline;
            output.textContent = label+" · "+result.ms+" ms";
            output.dataset.ok = String(result.ok);
        }
        status.textContent = new Date().toLocaleTimeString(locale)+" · "+results.filter(r=>r.ok).length+" / "+results.length+" "+status.dataset.passed;
    } finally { button.disabled = false; }
}
async function showScheduledRun() {
    const box = document.querySelector("#scheduled");
    try {
        const response = await fetch("https://api.github.com/repos/yingluom/BilibiliSponsorBlock/actions/workflows/service-health.yml/runs?event=schedule&per_page=1",{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(8000)});
        if (!response.ok) throw Error();
        const [run] = (await response.json()).workflow_runs;
        if (!run) { box.textContent=box.dataset.empty; return; }
        const link = document.createElement("a");
        link.href="https://github.com/yingluom/BilibiliSponsorBlock/actions/runs/"+Number(run.id);
        const stamp = new Date(run.created_at);
        const state = run.status==="completed" ? (run.conclusion==="success" ? box.dataset.success : box.dataset.failure) : box.dataset.running;
        link.textContent=stamp.toLocaleString(locale)+" · "+state;
        box.replaceChildren(link);
        if (Date.now()-stamp.getTime()>3600000) box.append(" · "+box.dataset.late);
    } catch { box.textContent = box.dataset.unavailable; }
}
void showScheduledRun();
button.addEventListener("click",refresh);
void refresh();
