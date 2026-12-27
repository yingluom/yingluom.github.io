import "./theme.js";
import { checkLabel, classifyLookup, classifyReady, sampleLookup } from "./health-check.mjs";

const STORAGE_KEY = "bsbSpeedtestCustomNodes";
const BUILTIN_NODES = [
    { id: "community-primary", role: "primary", address: "https://bili-community-segments-pilot-20261205.young-heart-7bbd.workers.dev/community" },
    { id: "local-mirror", role: "mirror", address: "http://127.0.0.1:8765/readonly" },
];

const localMirror = BUILTIN_NODES.find(node => node.id === "local-mirror");
const includeLocal = document.getElementById("includeLocal");
const runButton = document.getElementById("runSpeedtest");
const copyFastestButton = document.getElementById("copyFastest");
const copyJsonButton = document.getElementById("copyJson");
const resetButton = document.getElementById("resetNodes");
const addForm = document.getElementById("addNodeForm");
const customInput = document.getElementById("customNodeUrl");
const statusLine = document.getElementById("speedtestStatus");
const table = document.querySelector(".speedtest-table");
const tbody = document.getElementById("speedtestBody");

let latestResults = [];
const remember = document.getElementById("rememberNode");
const storageWarning = document.getElementById("storage-warning");
const locale = document.documentElement.lang;
const resultLifetime = 5 * 60_000;
const nodes = new Map();
let nextId = 1;
let generation = 0;
let expiryTimer;
const columnLabels = Array.from(table.querySelectorAll("th"), cell => cell.textContent);

async function copyResult(text, message) {
    const version = generation;
    try {
        await navigator.clipboard.writeText(text);
        if (version === generation) statusLine.textContent = message;
    } catch {
        if (version !== generation) return;
        const field = document.createElement("textarea");
        field.value = text;
        field.readOnly = true;
        field.setAttribute("aria-label", table.dataset.copy);
        statusLine.replaceChildren(statusLine.dataset.manualCopy, field);
        field.select();
    }
}

function normalizeAddress(raw) {
    const url = new URL(raw.trim());
    const local = ["localhost", "[::1]"].includes(url.hostname) ||
        /^(?:(?:10|127)\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(url.hostname);
    if (!(url.protocol === "https:" || (url.protocol === "http:" && local)) ||
        url.username || url.password || url.href.includes("?") || url.href.includes("#")) {
        throw new Error("Invalid URL");
    }
    return url.href.replace(/\/+$/, "");
}

function getOrAddNode(address, stored = false) {
    let node = nodes.get(address);
    if (!node) {
        node = { id: "custom-" + nextId++, role: "custom", address, stored };
        nodes.set(address, node);
    }
    return node;
}

function loadCustomNodes() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        if (!Array.isArray(saved)) return;
        for (const raw of saved) {
            if (typeof raw !== "string") continue;
            try {
                const address = normalizeAddress(raw);
                if (!BUILTIN_NODES.some(node => node.address === address)) getOrAddNode(address, true);
            } catch { /* Ignore invalid URLs from older installations. */ }
        }
    } catch { storageWarning.hidden = false; }
}

function persistNodes() {
    const saved = [...nodes.values()].filter(node => node.stored).map(node => node.address);
    try {
        if (saved.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
        else localStorage.removeItem(STORAGE_KEY);
        storageWarning.hidden = true;
        return true;
    } catch {
        storageWarning.hidden = false;
        return false;
    }
}

// Bound the decompressed response, including results without a Content-Length header.
async function responseText(response) {
    const limit = 512 * 1024;
    const reader = response.body?.getReader();
    if (!reader) return "";
    let size = 0, text = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
        if (Number(response.headers.get("content-length")) > limit) throw Error();
        while (true) {
            const { done, value } = await reader.read();
            if (done) return text + decoder.decode();
            size += value.byteLength;
            if (size > limit) throw Error();
            text += decoder.decode(value, { stream: true });
        }
    } finally { await reader.cancel(); }
}

async function probe(url, classify, cancel) {
    const start = performance.now();
    const timeout = AbortSignal.timeout(6000);
    let response;
    try {
        response = await fetch(url, {
            credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
            redirect: "error", signal: AbortSignal.any([timeout, cancel]),
        });
        if (!response.ok) {
            await response.body?.cancel();
            return {reason: response.status === 429 ? "limited" : "HTTP " + response.status};
        }
        const reason = classify(await responseText(response));
        const ms = reason === "ok" || reason === "readOnly" ? Math.round(performance.now() - start) : null;
        return {ms, reason};
    } catch (error) {
        return {reason: timeout.aborted || error.name === "TimeoutError" ? "timeout" : response ? "invalid" : "network"};
    }
}

async function measureNode(node) {
    const prefix = node.address;
    const community = /\/(community|readonly)$/.test(new URL(prefix).pathname);
    const controller = new AbortController();
    node.pending?.abort();
    node.pending = controller;
    delete node.result;
    const [ready, lookup] = await Promise.all([
        probe(prefix + "/api/ready", text => text.trim() === "OK" ? "ok" : classifyReady(JSON.parse(text)), controller.signal),
        probe(prefix + "/api/" + (community ? sampleLookup : "skipSegments/0000"),
            text => classifyLookup(JSON.parse(text), community), controller.signal),
    ]);
    if (controller.signal.aborted) return;
    delete node.pending;
    const ok = ready.ms != null && lookup.ms != null;
    node.result = {
        readyMs: ready.ms ?? null, lookupMs: lookup.ms ?? null, ok,
        reason: ready.ms != null && lookup.ms == null ? lookup.reason : ready.reason,
        measuredAt: Date.now(),
    };
    repaint();
}

function removeNode(node) {
    node.pending?.abort();
    nodes.delete(node.address);
    if (node.stored) persistNodes();
    repaint();
}

function repaint() {
    generation++;
    clearTimeout(expiryTimer);
    let expiry = Infinity;
    const now = Date.now();
    const results = [...nodes.values()].map(node => {
        if (node.result) {
            const remaining = node.result.measuredAt + resultLifetime - now;
            if (remaining <= 0 || remaining > resultLifetime) delete node.result;
            else expiry = Math.min(expiry, remaining);
        }
        return {readyMs: null, lookupMs: null, ...node, ...node.result};
    });
    if (Number.isFinite(expiry)) expiryTimer = setTimeout(repaint, expiry);
    const score = r => r.ok ? r.lookupMs : Infinity;
    results.sort((a, b) => score(a) - score(b));
    latestResults = results;
    const pending = results.some(item => item.pending);
    runButton.disabled = pending;
    runButton.textContent = results.length > 1 ? runButton.dataset.all : runButton.dataset.single;
    const tested = results.filter(item => item.result);
    statusLine.textContent = pending ? statusLine.dataset.testing : tested.length
        ? new Date(Math.max(...tested.map(item => item.measuredAt))).toLocaleTimeString(locale) + " · " +
            tested.filter(item => item.ok).length + " / " + tested.length
        : table.dataset.waiting;
    renderResults(results);
}

function runTests(selected) {
    for (const node of selected) void measureNode(node);
    repaint();
}

function renderResults(results) {
    tbody.replaceChildren();
    const fastest = results.find((r) => r.ok)?.address ?? null;
    const roleLabel = {
        primary: table.dataset.rolePrimary,
        mirror: table.dataset.roleMirror,
        custom: table.dataset.roleCustom,
    };

    for (const item of results) {
        const tr = document.createElement("tr");
        const isFastest = item.address === fastest;
        if (isFastest) tr.dataset.fastest = "true";

        const tdAddr = document.createElement("td");
        const code = document.createElement("code");
        code.textContent = item.address;
        if (item.id === "community-primary") {
            const details = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = "Cloudflare Workers";
            details.append(summary, code);
            tdAddr.append(details);
        } else {
            tdAddr.append(code);
        }
        if (item.stored) {
            const note = document.createElement("small");
            note.className = "saved-node";
            note.textContent = table.dataset.stored;
            tdAddr.append(note);
        }

        const tdRole = document.createElement("td");
        tdRole.textContent = roleLabel[item.role] || table.dataset.roleCustom;

        const tdReady = document.createElement("td");
        tdReady.textContent = item.readyMs === null ? "—" : item.readyMs + " ms";

        const tdLookup = document.createElement("td");
        if (item.lookupMs === null) {
            tdLookup.textContent = "—";
        } else {
            const wrap = document.createElement("span");
            wrap.className = "latency-cell";
            const value = document.createElement("span");
            value.textContent = item.lookupMs + " ms";
            const meter = document.createElement("span");
            meter.className = "latency-meter";
            meter.dataset.tier = item.lookupMs <= 250 ? "fast" : item.lookupMs <= 600 ? "mid" : "slow";
            const bar = document.createElement("i");
            bar.style.width = Math.max(12, Math.min(100, Math.round((1 - Math.min(item.lookupMs, 1000) / 1000) * 100))) + "%";
            meter.append(bar);
            wrap.append(value, meter);
            tdLookup.append(wrap);
        }

        const tdStatus = document.createElement("td");
        const badge = document.createElement("span");
        badge.className = "speedtest-badge";
        badge.dataset.state = !item.result ? "waiting" : isFastest ? "fastest" : item.ok ? "ok" : "offline";
        badge.textContent = item.pending ? statusLine.dataset.testing : !item.result ? table.dataset.waiting :
            !item.ok ? checkLabel(item.reason, locale) : isFastest ? table.dataset.fastest : table.dataset.ok;
        if (item.ok && item.reason === "readOnly") badge.append(" · " + checkLabel(item.reason, locale));
        tdStatus.append(badge);

        const tdActions = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "speedtest-actions";
        const node = nodes.get(item.address);
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.disabled = Boolean(item.pending);
        retryBtn.textContent = table.dataset.retry;
        retryBtn.setAttribute("aria-label", table.dataset.retry + " " + item.address);
        retryBtn.addEventListener("click", () => runTests([node]));
        actions.append(retryBtn);
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.textContent = table.dataset.copy;
        copyBtn.setAttribute("aria-label", table.dataset.copy + " " + item.address);
        copyBtn.addEventListener("click", () => copyResult(item.address, table.dataset.copied + " · " + item.address));
        actions.append(copyBtn);

        if (item.role === "custom") {
            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.textContent = table.dataset.remove;
            removeBtn.setAttribute("aria-label", table.dataset.remove + " " + item.address);
            removeBtn.addEventListener("click", () => removeNode(node));
            actions.append(removeBtn);
        }
        tdActions.append(actions);

        tr.append(tdAddr, tdRole, tdReady, tdLookup, tdStatus, tdActions);
        for (const cell of tr.cells) cell.dataset.label = columnLabels[cell.cellIndex];
        tbody.append(tr);
    }

    const anyHealthy = !runButton.disabled && results.some((r) => r.ok);
    copyFastestButton.disabled = !anyHealthy;
    copyJsonButton.disabled = !anyHealthy;
}

function copyableNodes() {
    const verified = latestResults.filter(item => item.ok);
    const now = Date.now();
    if (runButton.disabled || verified.some(item => now < item.measuredAt || now - item.measuredAt >= resultLifetime)) {
        repaint();
        return [];
    }
    return verified;
}

runButton.addEventListener("click", () => runTests(nodes.values()));
includeLocal.addEventListener("change", () => {
    if (!includeLocal.checked) return removeNode(localMirror);
    nodes.set(localMirror.address, localMirror);
    runTests([localMirror]);
});
copyFastestButton.addEventListener("click", async () => {
    const [fastest] = copyableNodes();
    if (!fastest) return;
    await copyResult(fastest.address, statusLine.dataset.copied + " · " + fastest.address);
});
copyJsonButton.addEventListener("click", async () => {
    const verified = copyableNodes();
    if (!verified.length) return;
    const payload = {
        schemaVersion: 4,
        generatedAt: new Date().toISOString(),
        nodes: verified.map(({ id, address, role, readyMs, lookupMs }) => ({
            id, address, kind: role === "custom" ? "mirror" : role, readyMs, lookupMs,
        })),
    };
    await copyResult(JSON.stringify(payload, null, 2), statusLine.dataset.jsonHint);
});
resetButton.addEventListener("click", () => {
    for (const node of nodes.values()) {
        if (node.role === "primary") continue;
        node.pending?.abort();
        nodes.delete(node.address);
    }
    includeLocal.checked = remember.checked = false;
    customInput.value = "";
    customInput.setCustomValidity("");
    persistNodes();
    repaint();
});
addForm.addEventListener("submit", event => {
    event.preventDefault();
    let address;
    try { address = normalizeAddress(customInput.value); }
    catch {
        customInput.setCustomValidity(customInput.dataset.invalid);
        customInput.reportValidity();
        return;
    }
    if (address === localMirror.address) {
        includeLocal.checked = true;
        nodes.set(address, localMirror);
    }
    const node = getOrAddNode(address);
    if (node.role === "custom" && remember.checked && !node.stored) {
        node.stored = true;
        if (!persistNodes()) node.stored = false;
    }
    customInput.value = "";
    remember.checked = false;
    runTests([node]);
});
customInput.addEventListener("input", () => customInput.setCustomValidity(""));
document.addEventListener("visibilitychange", () => {
    if (!document.hidden && latestResults.some(item => item.result && Date.now() - item.measuredAt >= resultLifetime)) repaint();
});

// Stored addresses may be private. Loading this page must never contact them.
includeLocal.checked = remember.checked = false;
const primary = BUILTIN_NODES[0];
nodes.set(primary.address, primary);
loadCustomNodes();
runTests([primary]);
