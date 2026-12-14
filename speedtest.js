import "./theme.js";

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
let runId = 0;
const columnLabels = Array.from(table.querySelectorAll("th"), cell => cell.textContent);

async function copyResult(text, message) {
    try {
        await navigator.clipboard.writeText(text);
        statusLine.textContent = message;
    } catch {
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
        url.username || url.password || url.search || url.hash) {
        throw new Error("Invalid URL");
    }
    return url.href.replace(/\/+$/, "");
}

function loadCustomNodes() {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
    } catch {
        return [];
    }
}

function saveCustomNodes(nodes) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(nodes)); } catch {}
}

function getNodes() {
    const seen = new Set(BUILTIN_NODES.map((n) => n.address));
    const custom = loadCustomNodes()
        .map((addr) => {
            try { return normalizeAddress(addr); } catch { return null; }
        })
        .filter((addr) => {
            if (!addr || seen.has(addr)) return false;
            seen.add(addr);
            return true;
        })
        .map((address, i) => ({ id: "custom-" + (i + 1), role: "custom", address }));
    return [...BUILTIN_NODES.filter(node => node.role === "primary" || includeLocal.checked), ...custom];
}

async function probe(url, validate) {
    const start = performance.now();
    try {
        const res = await fetch(url, {
            credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
            redirect: "error", signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return null;
        const text = await res.text();
        return validate(text) ? Math.round(performance.now() - start) : null;
    } catch {
        return null;
    }
}

async function measureNode(node) {
    const base = new URL(node.address);
    const prefix = base.href.replace(/\/+$/, "");
    const community = /\/(community|readonly)$/.test(base.pathname.replace(/\/+$/, ""));
    const lookupPath = community ? "/api/segments?bv=BV111421b7mp&cid=1616064807" : "/api/skipSegments/0000";
    const [readyMs, lookupMs] = await Promise.all([
        probe(prefix + "/api/ready", (text) => text.trim() === "OK" || JSON.parse(text)?.ready === true),
        probe(prefix + lookupPath, (text) => {
            const rows = JSON.parse(text);
            if (!Array.isArray(rows) || !rows.length) return false;
            if (community && !rows.some(row => row?.videoID === "BV111421b7mp")) return false;
            return rows.every((row) => community
                ? typeof row?.videoID === "string" && Number.isFinite(row.startTime) && Number.isFinite(row.endTime) && row.endTime > row.startTime
                : typeof row?.videoID === "string" && Array.isArray(row.segments));
        }),
    ]);
    return { ...node, readyMs, lookupMs, ok: readyMs !== null && lookupMs !== null };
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
        tdAddr.append(code);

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
        badge.dataset.state = isFastest ? "fastest" : item.ok ? "ok" : "offline";
        badge.textContent = isFastest ? table.dataset.fastest : item.ok ? table.dataset.ok : table.dataset.offline;
        tdStatus.append(badge);

        const tdActions = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "speedtest-actions";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.textContent = table.dataset.copy;
        copyBtn.addEventListener("click", () => copyResult(item.address, table.dataset.copied + " · " + item.address));
        actions.append(copyBtn);

        if (item.role === "custom") {
            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.textContent = table.dataset.remove;
            removeBtn.addEventListener("click", () => {
                saveCustomNodes(loadCustomNodes().filter((addr) => {
                    try { return normalizeAddress(addr) !== item.address; } catch { return true; }
                }));
                void runAll();
            });
            actions.append(removeBtn);
        }
        tdActions.append(actions);

        tr.append(tdAddr, tdRole, tdReady, tdLookup, tdStatus, tdActions);
        for (const cell of tr.cells) cell.dataset.label = columnLabels[cell.cellIndex];
        tbody.append(tr);
    }

    const anyHealthy = results.some((r) => r.ok);
    copyFastestButton.disabled = !anyHealthy;
    copyJsonButton.disabled = !anyHealthy;
}

async function runAll() {
    const current = ++runId;
    runButton.disabled = true;
    copyFastestButton.disabled = true;
    copyJsonButton.disabled = true;
    statusLine.textContent = statusLine.dataset.testing;
    try {
        const nodes = getNodes();
        const measured = await Promise.all(nodes.map(measureNode));
        if (current !== runId) return;
        measured.sort((a, b) => (a.ok ? a.lookupMs : Infinity) - (b.ok ? b.lookupMs : Infinity));
        latestResults = measured;
        renderResults(measured);
        const healthyCount = measured.filter((r) => r.ok).length;
        statusLine.textContent = `${new Date().toLocaleTimeString(document.documentElement.lang)} · ${healthyCount} / ${measured.length}`;
    } finally {
        if (current === runId) runButton.disabled = false;
    }
}

runButton.addEventListener("click", () => void runAll());
includeLocal.addEventListener("change", () => void runAll());
copyFastestButton.addEventListener("click", async () => {
    const fastest = latestResults.find((r) => r.ok);
    if (!fastest) return;
    await copyResult(fastest.address, statusLine.dataset.copied + " · " + fastest.address);
});
copyJsonButton.addEventListener("click", async () => {
    const payload = {
        schemaVersion: 4,
        generatedAt: new Date().toISOString(),
        nodes: latestResults.filter((r) => r.ok).map(({ id, address, role, readyMs, lookupMs }) => ({
            id, address, kind: role === "custom" ? "mirror" : role, readyMs, lookupMs,
        })),
    };
    await copyResult(JSON.stringify(payload, null, 2), statusLine.dataset.jsonHint);
});
resetButton.addEventListener("click", () => {
    includeLocal.checked = false;
    saveCustomNodes([]);
    void runAll();
});
addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
        const addr = normalizeAddress(customInput.value);
        if (addr === localMirror.address) includeLocal.checked = true;
        const existing = loadCustomNodes();
        if (!existing.includes(addr) && !BUILTIN_NODES.some((n) => n.address === addr)) {
            saveCustomNodes([...existing, addr]);
        }
        customInput.value = "";
        void runAll();
    } catch {
        customInput.setCustomValidity(customInput.dataset.invalid);
        customInput.reportValidity();
    }
});
customInput.addEventListener("input", () => customInput.setCustomValidity(""));

void runAll();
