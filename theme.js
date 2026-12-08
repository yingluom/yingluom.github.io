const options = {
    "zh-CN":["外观","跟随系统","浅色","深色"],
    "zh-TW":["外觀","跟隨系統","淺色","深色"],
    en:["Appearance","System","Light","Dark"],
    ja:["外観","システム","ライト","ダーク"],
};
const select = document.querySelector("#theme");
const words = options[document.documentElement.lang] || options.en;
if (select) {
    select.setAttribute("aria-label",words[0]);
    ["system","light","dark"].forEach((value,i)=>select.add(new Option(words[i+1],value)));
}
function apply(value) {
    if (select) select.value=value;
    if (value==="system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme=value;
}
try {
    const stored=localStorage.getItem("appearance");
    apply(["dark","light"].includes(stored)?stored:"system");
} catch { apply("system"); }
select?.addEventListener("change",()=>{
    apply(select.value);
    try { localStorage.setItem("appearance",select.value); } catch {}
});
