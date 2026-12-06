const options = { "zh-CN":["外观","跟随系统","浅色","深色"],"zh-TW":["外觀","跟隨系統","淺色","深色"],en:["Appearance","System","Light","Dark"],ja:["外観","システム","ライト","ダーク"] };
const select=document.querySelector("#theme");
const words=options[document.documentElement.lang]||options.en;
select.setAttribute("aria-label",words[0]);
for(const [i,value] of ["system","light","dark"].entries())select.add(new Option(words[i+1],value));
function apply(value){
    select.value=value;
    if(value==="system")delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme=value;
}
try{const stored=localStorage.getItem("appearance");apply(["dark","light"].includes(stored)?stored:"system");}catch{apply("system");}
select.addEventListener("change",()=>{apply(select.value);try{localStorage.setItem("appearance",select.value);}catch{}});
async function fillTotals(){
    const response=await fetch("https://bili-community-segments-pilot-20261205.young-heart-7bbd.workers.dev/community/api/overview",{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const {totals}=await response.json();
    const values=[totals.segments,totals.contributors,totals.skips,totals.savedMs/60000];
    if(!values.every(n=>Number.isFinite(n)&&n>=0))throw Error();
    const fmt=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:1});
    document.querySelectorAll("#overview dd").forEach((e,i)=>e.textContent=fmt.format(values[i]));
}
void fillTotals().catch(()=>{document.querySelector("#overview [role=status]").hidden=false;});
