import "./theme.js";
import { checkServices, apiBase } from "./health-check.mjs";

const locale = document.documentElement.lang;
const button = document.querySelector("button");
const status = document.querySelector("#current");
const box = document.querySelector("#scheduled");
const history = document.querySelector("#self-checks");
const recent = document.querySelector("#check-window");
const endpoints = ["ready", "segments", "overview"];
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
const requestOptions = { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };

async function showBrowserChecks() {
    status.textContent = status.dataset.checking;
    const results = await checkServices();
    for (const result of results) {
        const output = document.getElementById(result.id);
        const label = result.ok ? status.dataset.healthy : result.code ? status.dataset.failed + " · HTTP " + result.code : status.dataset.offline;
        output.textContent = label + " · " + result.ms + " ms";
        output.dataset.ok = String(result.ok);
    }
    status.textContent = new Date().toLocaleTimeString(locale) + " · " +
        results.filter(result => result.ok).length + " / " + results.length + " " + status.dataset.passed;
}

function showLastRun(timestamp, source, result) {
    const overdue = Date.now() - timestamp > 3600000;
    box.toggleAttribute("data-late-run", overdue);
    box.replaceChildren(source + " · " + dateFormat.format(timestamp) + " · ", result);
    if (overdue) box.prepend(box.dataset.late + " · ");
}

async function getChecks() {
    const response = await fetch(apiBase + "healthHistory", { ...requestOptions, signal: AbortSignal.timeout(5000) });
    if (!response.ok) return [];
    const { checks } = await response.json();
    if (!Array.isArray(checks)) return [];
    return checks.filter(check =>
        Number.isSafeInteger(check?.checkedAt) && check.checkedAt > 0 && check.checkedAt <= Date.now() + 300000 &&
        (check.scheduledAt == null || (Number.isSafeInteger(check.scheduledAt) && check.scheduledAt > 0 &&
            check.scheduledAt <= check.checkedAt + 300000)) &&
        endpoints.every(key => typeof check[key] === "boolean")
    ).sort((a, b) => b.checkedAt - a.checkedAt).slice(0, 48);
}

function showWindow(checks) {
    const period = 30 * 60 * 1000;
    const now = Date.now();
    const bySlot = new Map();
    // The newest scheduled sample anchors the grid. Missing checks stay unknown.
    const anchor = checks[0].scheduledAt ?? checks[0].checkedAt;
    const end = anchor + Math.max(0, Math.floor((now - anchor) / period)) * period;
    for (const check of checks) {
        const slot = Math.round((end - (check.scheduledAt ?? check.checkedAt)) / period);
        if (slot >= 0 && slot < 48 && !bySlot.has(slot)) bySlot.set(slot, check);
    }
    let passed = 0;
    const bars = Array.from({ length: 48 }, (_, index) => {
        const slot = 47 - index;
        const sample = bySlot.get(slot);
        const ok = sample && endpoints.every(key => sample[key]);
        if (ok) passed++;
        const bar = document.createElement("span");
        if (sample) bar.dataset.ok = String(ok);
        const label = sample ? (ok ? status.dataset.healthy : status.dataset.failed) : recent.dataset.missing;
        bar.title = dateFormat.format(sample?.checkedAt ?? end - slot * period) + " · " + label;
        return bar;
    });
    document.querySelector("#check-strip").replaceChildren(...bars);
    document.querySelector("#window-result").textContent = passed + " / 48 " + recent.dataset.passed + " · " +
        status.dataset.failed + " " + (bySlot.size - passed) + " · " + recent.dataset.missing + " " + (48 - bySlot.size);
    recent.hidden = false;
}

function showHistory(checks) {
    showWindow(checks);
    const newest = checks[0];
    const count = endpoints.filter(key => newest[key]).length;
    showLastRun(newest.checkedAt, box.dataset.worker, count + " / " + endpoints.length + " " + status.dataset.passed);
    const rows = checks.map(check => {
        const row = document.createElement("tr");
        row.insertCell().textContent = dateFormat.format(check.checkedAt);
        for (const key of endpoints) {
            const cell = row.insertCell();
            cell.textContent = check[key] ? status.dataset.healthy : status.dataset.failed;
            cell.dataset.ok = String(check[key]);
        }
        return row;
    });
    history.querySelector("tbody").replaceChildren(...rows);
    history.hidden = false;
}

async function showScheduledRun() {
    box.textContent = status.dataset.checking;
    box.removeAttribute("data-late-run");
    history.hidden = recent.hidden = true;
    const checks = await getChecks().catch(() => []);
    if (checks.length) {
        showHistory(checks);
        return;
    }

    try {
        const url = "https://api.github.com/repos/yingluom/BilibiliSponsorBlock/actions/workflows/service-health.yml/runs?event=schedule&per_page=1";
        const response = await fetch(url, { ...requestOptions, signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw Error();
        const [run] = (await response.json()).workflow_runs;
        if (!run) {
            box.textContent = box.dataset.empty;
            return;
        }
        const link = document.createElement("a");
        link.href = "https://github.com/yingluom/BilibiliSponsorBlock/actions/runs/" + Number(run.id);
        link.textContent = run.status === "completed"
            ? (run.conclusion === "success" ? box.dataset.success : box.dataset.failure)
            : box.dataset.running;
        showLastRun(Date.parse(run.created_at), "GitHub Actions", link);
    } catch {
        box.textContent = box.dataset.unavailable;
    }
}

async function refresh() {
    button.disabled = true;
    try {
        await Promise.all([showBrowserChecks(), showScheduledRun()]);
    } finally {
        button.disabled = false;
    }
}
button.addEventListener("click", refresh);
void refresh();
