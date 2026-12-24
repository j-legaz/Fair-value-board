// Price history when Coinbase refuses: the backup request, the saved minutes, and when to stop trusting them.
import { load, ok, finish, storage } from "./lib.mjs";
const W=await load("history"); const {ctx}=storage();
const RD=Date; let T=RD.parse("2027-07-10T16:02:00Z"); globalThis.Date=class extends RD{constructor(...a){a.length?super(...a):super(T)}static now(){return T}};
const W9=9e5,iso=t=>new RD(t).toISOString(),closeOf=t=>Math.floor(t/W9)*W9+W9,px=s=>90000+((s/60)%7)*10; let exact=true,plain=true,lag=4,asked=[];
globalThis.fetch=async u=>{u=new URL(u);const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s}),close=closeOf(T),p=u.pathname;
 if(p.endsWith("/candles")){const x=u.searchParams.has("start"); asked.push(x?"exact":"plain"); if(!(x?exact:plain))return J({message:"slow down"},429);
  const end=Math.floor(T/6e4)*60-(x?0:lag*60); return J([...Array(130)].map((_,i)=>[end-60*i,0,0,0,i?px(end-60*i):1,1]))}            // the newest minute is unfinished and wildly wrong on purpose
 if(p.endsWith("/ticker"))return J({bid:"90010",ask:"90012",price:"90011"}); if(p.endsWith("/Ticker"))return J({result:{X:{b:["90010"],a:["90012"],c:["90011"]}}}); if(p.includes("/ticker/btcusd"))return J({bid:"90010",ask:"90012",last:"90011"});
 if(p.endsWith("/markets"))return J({markets:[{ticker:"KXBTC15M-"+close,floor_strike:90000,close_time:iso(close),open_time:iso(close-W9),yes_ask_dollars:"0.55",no_ask_dollars:"0.47"}]});
 if(p.endsWith("/orderbook"))return J({orderbook_fp:{yes_dollars:[["0.53","5"]],no_dollars:[["0.45","5"]]}});
 return J({market:{ticker:"x",result:""}})};
const L=new W.BoardLog(ctx,{}),go=async t=>{T=RD.parse(t)};
let m=await L.minutes(); ok("exact history: up to date, unfinished minute left out",m.behind===0&&m.rows.every(r=>r[4]===px(r[0])),JSON.stringify([m.behind,m.rows.at(-1)])); ok("no backup request when it isn't needed",asked.join()==="exact",asked.join());
await go("2027-07-10T16:04:00Z"); exact=false; m=await L.minutes(); ok("refused: the saved minutes and the backup are joined",m.behind===2&&m.rows.every(r=>r[4]===px(r[0]))&&m.rows.every((r,i,a)=>!i||r[0]-a[i-1][0]===60),m.behind);
await go("2027-07-10T16:12:00Z"); m=await L.minutes(); ok("the backup's own unfinished minute is dropped",m.behind===4&&m.rows.every(r=>r[4]===px(r[0])),JSON.stringify([m.behind,m.rows.at(-1)]));
await go("2027-07-10T16:20:00Z"); plain=false; m=await L.minutes(); ok("both refused: saved minutes still serve",m.behind===12,m.behind);
await go("2027-07-10T16:23:30Z"); m=await L.minutes(); ok("up to 15 minutes old",m.behind===15,m.behind);
await go("2027-07-10T16:24:30Z"); let e=""; try{await L.minutes()}catch(x){e=x.message} ok("older than that is refused, with the reason",e==="Coinbase history: HTTP 429",e);
await go("2027-07-10T19:00:00Z"); exact=true; m=await L.minutes(); ok("after a long gap nothing from before the hole is used",m.rows.length===129&&m.behind===0,m.rows.length+", "+m.behind);
await go("2027-07-10T19:17:00Z"); exact=false; plain=true; await L.wake(); T+=60; await L.alarm(); const r=(await L.read(-1)).rows[0]; ok("a refusal no longer delays the window",r&&r.behind>=2&&r.behind<=5&&(T-(r.close-W9))/1000<=121,JSON.stringify([r?.behind,(T-(r?.close-W9))/1000]));
ok("the page's feed uses the backup too",await (async()=>{T+=31e3; const a=await W.history({}); return a.ok&&a.plain===true})());
finish();
