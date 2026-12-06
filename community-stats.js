const button = document.querySelector("button");
const status = document.querySelector('[role="status"]');
const numbers = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 1 });
async function refresh() {
    button.disabled = true;
    try {
        const response = await fetch("https://bili-community-segments-pilot-20261205.young-heart-7bbd.workers.dev/community/api/communityStats", {
            credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw Error();
        const { today, totals } = await response.json();
        const values = [totals.skips, totals.savedMs, totals.contributors];
        if (!values.every(value => Number.isFinite(value) && value >= 0) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) throw Error();
        values[1] /= 60000;
        document.querySelectorAll("dd").forEach((cell, index) => { cell.textContent = numbers.format(values[index]); });
        status.textContent = today + " · " + status.dataset.zone;
    } catch {
        status.textContent = status.dataset.error;
    } finally {
        button.disabled = false;
    }
}
button.addEventListener("click", refresh);
void refresh();
