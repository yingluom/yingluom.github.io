import "./theme.js";
import { apiBase, validOverview } from "./health-check.mjs";
async function fillTotals(){
    const response=await fetch(apiBase+"overview",{credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(!validOverview(data))throw Error();
    const {totals}=data;
    const values=[totals.segments,totals.contributors,totals.skips,totals.savedMs/60000];
    const fmt=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:1});
    document.querySelectorAll("#overview dd").forEach((e,i)=>e.textContent=fmt.format(values[i]));
}
const retry = document.querySelector("#retry-totals");
async function refreshTotals() {
    const status = document.querySelector("#overview [role=status]");
    if (!status) return;
    if (retry) retry.disabled = true;
    try {
        await fillTotals();
        status.hidden = true;
    } catch {
        status.hidden = false;
    } finally {
        if (retry) retry.disabled = false;
    }
}
retry?.addEventListener("click", refreshTotals);
void refreshTotals();

function selectDownload() {
    const link=document.querySelector("#browser-download");
    if(!link)return;
    const ua=navigator.userAgent;
    if (/Firefox\//.test(ua)) {
        link.href=link.dataset.firefoxStore;
        link.textContent=link.dataset.firefox;
    } else if (/Edg\//.test(ua)&&!/Android|Mobile/.test(ua)) {
        link.href=link.dataset.edgeStore;
        link.textContent=link.dataset.edge;
    } else if (/Chrome\//.test(ua)&&!/Edg|OPR|Android|Mobile/.test(ua)) {
        link.href=link.dataset.store;
        link.textContent=link.dataset.chrome;
    } else {
        link.href="/k";
        link.textContent=link.dataset.other;
    }
}
selectDownload();

function initPlayerDemo(){
    const demo=document.querySelector("#player-demo");
    if(!demo)return;
    const playhead=demo.querySelector("#demo-playhead");
    const timeEl=demo.querySelector("#demo-time");
    const statusEl=demo.querySelector("#demo-status");
    const undoBtn=demo.querySelector("#demo-undo");
    const replayBtn=demo.querySelector("#demo-replay");
    const rows=[...demo.querySelectorAll(".cue-row[data-seg]")];
    const fmt=s=>`${String(Math.floor(s/60)).padStart(2,"0")}:${String(Math.floor(s%60)).padStart(2,"0")}`;
    const initial = demo.querySelector(".cue-row.active") || rows[0];
    if (!initial) return;
    const readRow = el => ({ id: el.dataset.seg, start: Number(el.dataset.start), end: Number(el.dataset.end), label: el.dataset.label });
    let active = readRow(initial), undone = false;
    const render=(sec,label,isUndo)=>{
        playhead.style.left=`${Math.max(0,Math.min(100,(sec/120)*100)).toFixed(2)}%`;
        timeEl.textContent=`${fmt(sec)} / 02:00`;
        const short=label.split("·")[0].trim();
        if(isUndo){
            statusEl.textContent=`${short} · ${fmt(active.start)} → ${fmt(active.end)}`;
            if(undoBtn)undoBtn.textContent=`→ ${fmt(active.end)}`;
        }else{
            const saved=Math.max(1,Math.round(active.end-active.start));
            statusEl.textContent=`${short} · -${saved}s (${fmt(active.start)} → ${fmt(active.end)})`;
            if(undoBtn&&undoBtn.dataset.undoLabel)undoBtn.textContent=undoBtn.dataset.undoLabel;
        }
        rows.forEach(b=>b.classList.toggle("active",b.dataset.seg===active.id));
    };
    const trigger=(el)=>{
        active=readRow(el);
        undone=false;
        render(active.end,active.label,false);
    };
    demo.querySelectorAll("[data-seg]").forEach(el=>el.addEventListener("click",()=>trigger(el)));
    if(undoBtn){
        undoBtn.addEventListener("click",()=>{
            undone=!undone;
            render(undone?active.start:active.end,active.label,undone);
        });
    }
    if(replayBtn){
        replayBtn.addEventListener("click",()=>{
            trigger(initial);
        });
    }
}
initPlayerDemo();
