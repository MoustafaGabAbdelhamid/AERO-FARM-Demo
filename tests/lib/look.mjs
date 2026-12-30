// Pictures of pages, to look at them: node lib/look.mjs <folder> <width> <height> <lang> <dark> user:/path ...
import { build, open } from "./app.mjs"; import { mkdirSync } from "node:fs"; import { farm, parcel, who } from "./names.mjs";
const [out,w,h,lang,dark,...pages]=process.argv.slice(2); mkdirSync(out,{recursive:true}); if(!process.env.APP_IS_BUILT) build();
if(process.env.TILES) process.env.AF_TILES="1"; const app=await open(); let n=0; const phones={};
for(const p of pages){ const i=p.indexOf(":"); const u=p.slice(0,i); const path=p.slice(i+1).replace(/\{(\w+)\.(\w+)\}/g,(_,a,b)=>({farm,parcel})[a][b]); const ph=phones[u]??=await (async()=>{const x=await app.phone({width:+w,height:+h,language:lang,dark:dark==="dark"}); await x.logIn(u); await x.page.waitForTimeout(2500); return x;})(); await ph.go(path); await ph.page.waitForTimeout(1800); await ph.page.screenshot({path:`${out}/${String(++n).padStart(2,"0")}-${lang}.png`}); if(ph.problems.length) console.log(p,ph.problems.splice(0)); }
await app.close();
