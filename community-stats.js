import "./theme.js";
import { apiBase, validOverview } from "./health-check.mjs";
const button = document.querySelector("#refresh");
const exportButton = document.querySelector("#export-trend");
const status = document.querySelector('.stats-head [role="status"]');
const range = document.querySelector("#range");
const metric = document.querySelector("#metric");
const summary = document.querySelector("#trend-summary");
const locale = document.documentElement.lang;
const numbers = new Intl.NumberFormat(locale, {maximumFractionDigits:1});
const share = new Intl.NumberFormat(locale, {style:"percent", maximumFractionDigits:1});
function categoryValue(count, total) {
    if (!total) return numbers.format(count);
    // Keep rare categories distinguishable from zero, including their complements.
    let percent = share.format(count / total);
    if (count > 0 && count / total < 0.001) percent = "<" + share.format(0.001);
    if (count < total && (total - count) / total < 0.001) percent = ">" + share.format(0.999);
    return numbers.format(count) + " · " + percent;
}
const categoryLabels = {
    sponsor:["赞助广告","贊助廣告","Sponsor","スポンサー"], selfpromo:["自我推广","自我推廣","Self-promotion","自己宣伝"],
    intro:["片头","片頭","Intro","オープニング"], outro:["片尾","片尾","Outro","エンディング"],
    interaction:["互动提醒","互動提醒","Interaction reminder","交流の呼びかけ"], filler:["闲聊","閒聊","Filler","雑談"],
    preview:["预告与回顾","預告與回顧","Preview / recap","予告・振り返り"], padding:["填充","填充","Padding","余白"],
    music_offtopic:["非音乐内容","非音樂內容","Non-music section","音楽以外"], poi_highlight:["精彩时刻","精彩時刻","Highlight","見どころ"],
    exclusive_access:["抢先体验","搶先體驗","Exclusive access","先行公開"], jumpscare:["惊吓","驚嚇","Jump scare","びっくり演出"],
    mute:["静音","靜音","Mute","ミュート"],
};
const languageIndex = ["zh-CN","zh-TW","en","ja"].indexOf(locale);
let data;
let loadedAt, midnight, failed = false;
const dataDay = document.querySelector("#data-day");
const todayLabels = [...document.querySelectorAll("#daily dt[data-past]")].map(dt => [dt, dt.textContent]);
const beijingTime = ms => new Date(ms + 8 * 3600_000).toISOString();
function showTimestamp() {
    if (!data) return;
    clearTimeout(midnight);
    const now = Date.now();
    const date = beijingTime(now).slice(0, 10);
    const stale = data.today !== date;
    dataDay.hidden = !stale;
    dataDay.textContent = data.today;
    for (const [dt, normal] of todayLabels) dt.textContent = stale ? dt.dataset.past : normal;
    const stamp = beijingTime(loadedAt).slice(0, 16).replace("T", " ");
    const parts = [status.dataset.fetched + " " + stamp, status.dataset.zone];
    if (failed) parts.push(status.dataset.error + " " + status.dataset.previous);
    else if (stale) parts.push(status.dataset.stale);
    status.toggleAttribute("data-error-shown", failed || stale);
    status.textContent = parts.join(" · ");
    // Relabel the cards at Beijing midnight, without any background network polling.
    if (!stale) midnight = setTimeout(showTimestamp, Date.parse(date + "T00:00:00+08:00") + 86400_000 - now);
}
document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !button.disabled) showTimestamp();
});
function setNumbers(selector, values) {
    document.querySelectorAll(selector).forEach((cell,i)=>{cell.textContent=numbers.format(values[i]);});
}
function selectedPeriod() {
    return data.trend.slice(-Number(range.value));
}

// The same validated daily values as the chart. Empty cells represent missing days.
function downloadTrend() {
    if (!data) return;
    const period = selectedPeriod();
    const columns = [...document.querySelectorAll("thead th")].map(th => th.textContent);
    columns[0] += " (UTC+8)";
    const rows = period.map(day => day.available
        ? [day.day, day.submissions, day.contributors, day.skips, (day.savedMs / 60000).toFixed(1)]
        : [day.day, "", "", "", ""]);
    const csv = [columns, ...rows].map(row => row.join(",")).join("\r\n") + "\r\n";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], {type:"text/csv;charset=utf-8"}));
    link.download = `community-${period[0].day}-${data.today}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
exportButton.addEventListener("click", downloadTrend);

function showSummary(period, available, key) {
    // A submitter may appear on several days. Only a daily average is meaningful here.
    const average = key === "contributors";
    const sum = available.reduce((n, day) => n + day[key], 0);
    const result = average ? sum / available.length : key === "savedMs" ? sum / 60000 : sum;
    const label = average ? summary.dataset.average : summary.dataset.total;
    const amount = document.createElement("strong");
    amount.textContent = label + " · " + metric.selectedOptions[0].textContent + " " + numbers.format(result);
    const dates = document.createElement("span");
    dates.textContent = period[0].day + " – " + period.at(-1).day;
    summary.replaceChildren(amount, dates);
    if (available.length < period.length) {
        const coverage = document.createElement("span");
        coverage.textContent = summary.dataset.available + " " + available.length + " / " + period.length;
        summary.append(coverage);
    }
}

function renderTrend() {
    if (!data) return;
    const period = selectedPeriod();
    const key = metric.value;
    const available = period.filter(day => day.available);
    const maximum = Math.max(1, ...available.map(day => day[key]));
    showSummary(period, available, key);
    const bars = period.map(day=>{
        const li=document.createElement("li");
        const date=document.createElement("time");
        date.dateTime=date.textContent=day.day;
        const bar=document.createElement(day.available?"progress":"span");
        const value=document.createElement("span");
        if (day.available) {
            bar.max=maximum;
            bar.value=day[key];
            bar.setAttribute("aria-label",day.day+" · "+metric.selectedOptions[0].textContent);
            value.textContent=numbers.format(key==="savedMs"?day[key]/60000:day[key]);
            bar.setAttribute("aria-valuetext",value.textContent);
        } else value.textContent="—";
        li.append(date,bar,value);
        return li;
    });
    document.querySelector("#chart").replaceChildren(...bars);
    const rows = period.slice().reverse().map(item => {
        const tr = document.createElement("tr");
        const values = item.available ? [item.submissions,item.contributors,item.skips,item.savedMs/60000].map(n=>numbers.format(n)) : ["—","—","—","—"];
        for (const value of [item.day,...values]) tr.insertCell().textContent=value;
        return tr;
    });
    document.querySelector("tbody").replaceChildren(...rows);
}
async function refresh() {
    clearTimeout(midnight);
    button.disabled=true;
    status.removeAttribute("data-error-shown");
    status.textContent=status.dataset.loading;
    try {
        const response=await fetch(apiBase+"overview",{
            credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(10000)
        });
        if (!response.ok) throw Error();
        const next=await response.json();
        if (!validOverview(next)) throw Error();
        const current=next.trend.at(-1);
        data=next;
        setNumbers("#daily dd",[current.submissions,current.skips,current.savedMs/60000,current.contributors]);
        exportButton.disabled=false;
        const all=data.totals;
        setNumbers("#totals dd",[all.segments,all.contributors,all.skips,all.savedMs/60000]);
        renderTrend();
        const items=Object.entries(data.categories).sort((a,b)=>b[1]-a[1]).map(([category,n])=>{
            const li=document.createElement("li");
            const name=categoryLabels[category]?.[languageIndex] ?? category;
            const bar=document.createElement("progress");
            bar.max=all.segments||1;bar.value=n;bar.setAttribute("aria-label",name);
            const value=categoryValue(n,all.segments);
            bar.setAttribute("aria-valuetext",value);
            li.append(name,bar,value);
            return li;
        });
        document.querySelector("#categories").replaceChildren(...items);
        loadedAt = Date.now();
        failed = false;
        showTimestamp();
    } catch {
        failed = true;
        status.setAttribute("data-error-shown", "");
        if (data) showTimestamp();
        else status.textContent = status.dataset.error;
    } finally {button.disabled=false;}
}
button.addEventListener("click",refresh);
const filters = { days: range, metric };
const initial = new URLSearchParams(location.search);
for (const [key, select] of Object.entries(filters)) {
    const value = initial.get(key);
    if ([...select.options].some(option => option.value === value)) select.value = value;
    select.addEventListener("change", () => {
        renderTrend();
        const url = new URL(location.href);
        for (const [key, field] of Object.entries(filters)) {
            if (field.selectedIndex === 0) url.searchParams.delete(key);
            else url.searchParams.set(key, field.value);
        }
        history.replaceState(history.state, "", url);
    });
}
void refresh();

