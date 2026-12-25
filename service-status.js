import "./theme.js";
import { checkServices, apiBase, healthWindow } from "./health-check.mjs";

const locale = document.documentElement.lang;
const button = document.querySelector("#refresh");
const status = document.querySelector("#current");
const box = document.querySelector("#scheduled");
const history = document.querySelector("#self-checks");
const recent = document.querySelector("#check-window");
const issuesOnly = document.querySelector("#issues-only");
let previousHistory;
const endpoints = ["ready", "segments", "overview"];
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
const requestOptions = { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };

async function showBrowserChecks() {
    status.textContent = status.dataset.checking;
    const results = await checkServices();
    for (const result of results) {
        const output = document.getElementById(result.id);
        const label = result.ok ? status.dataset.healthy : !result.code ? status.dataset.offline :
            result.code >= 200 && result.code < 300 ? status.dataset.invalid : status.dataset.failed + " · HTTP " + result.code;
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

function filterHistory() {
    for (const row of history.querySelectorAll("tbody tr")) {
        row.hidden = issuesOnly.checked && row.dataset.ok === "true";
    }
}
issuesOnly.addEventListener("change", filterHistory);

function showHistory({timeline, latest, passed, failed, missing}, stale = false) {
    const count = endpoints.filter(key => latest[key]).length;
    showLastRun(latest.checkedAt, box.dataset.worker, count + " / " + endpoints.length + " " + status.dataset.passed);
    if (!timeline[0].sample) box.prepend(box.dataset.missing + " · ");
    if (stale) box.prepend(box.dataset.previous + " ");
    if (stale || !timeline[0].ok) box.setAttribute("data-warning", "");

    const bars = timeline.slice().reverse().map(({scheduledAt, sample, ok}) => {
        const bar = document.createElement("span");
        if (sample) bar.dataset.ok = String(ok);
        const label = sample ? (ok ? status.dataset.healthy : status.dataset.failed) : recent.dataset.missing;
        bar.title = dateFormat.format(scheduledAt) + " · " + label;
        return bar;
    });
    document.querySelector("#check-strip").replaceChildren(...bars);
    document.querySelector("#window-result").textContent = passed + " / 48 " + recent.dataset.passed + " · " +
        status.dataset.failed + " " + failed + " · " + recent.dataset.missing + " " + missing;
    recent.hidden = false;

    const rows = timeline.map(({scheduledAt, sample, ok}) => {
        const row = document.createElement("tr");
        row.insertCell().textContent = dateFormat.format(scheduledAt);
        if (!sample) {
            row.setAttribute("data-missing", "");
            const cell = row.insertCell();
            cell.colSpan = endpoints.length;
            cell.textContent = recent.dataset.missing;
            return row;
        }
        row.dataset.ok = String(ok);
        row.toggleAttribute("data-failed", !ok);
        for (const key of endpoints) {
            const cell = row.insertCell();
            cell.textContent = sample[key] ? status.dataset.healthy : status.dataset.failed;
            cell.dataset.ok = String(sample[key]);
        }
        return row;
    });
    history.querySelector("tbody").replaceChildren(...rows);
    issuesOnly.parentElement.hidden = !failed && !missing;
    if (issuesOnly.parentElement.hidden) issuesOnly.checked = false;
    filterHistory();
    history.hidden = false;
}

async function showScheduledRun() {
    box.textContent = status.dataset.checking;
    box.removeAttribute("data-late-run");
    box.removeAttribute("data-warning");
    try {
        const response = await fetch(apiBase + "healthHistory", { ...requestOptions, signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw Error();
        const payload = await response.json();
        showHistory(healthWindow(payload));
        previousHistory = payload;
        return;
    } catch {
        // Keep valid results visible through a transient failure. Never persist them across visits.
        if (previousHistory) {
            showHistory(healthWindow(previousHistory), true);
            return;
        }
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
        const timestamp = Date.parse(run.created_at);
        if (!Number.isSafeInteger(run.id) || run.id <= 0 || !Number.isFinite(timestamp) || timestamp > Date.now() + 60000) throw Error();
        const link = document.createElement("a");
        link.href = "https://github.com/yingluom/BilibiliSponsorBlock/actions/runs/" + run.id;
        link.textContent = run.status === "completed"
            ? (run.conclusion === "success" ? box.dataset.success : box.dataset.failure)
            : box.dataset.running;
        showLastRun(timestamp, "GitHub Actions", link);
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
