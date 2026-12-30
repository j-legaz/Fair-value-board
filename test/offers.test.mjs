// The paper test of lower offers: where they go, when they count as filled, and saving them through a whole window.
import { load, ok, finish, storage } from "./lib.mjs";
const W=await load("placeOffers, scoreOffers, upstream, get, minutesOf, sigmaRecent"),J=JSON.stringify;
const C=Date.parse("2027-07-10T16:15:00Z"),op=C-9e5,cs=(f)=>[...Array(15)].map((_,i)=>{const [lo,bh]=f(i+1)||[.6,.55];return{end_period_ts:op/1e3+60*(i+1),yes_ask:{low_dollars:String(lo)},yes_bid:{high_dollars:String(bh)}}});
let o=W.placeOffers({pUp:.6,upAsk:55,downAsk:46,t:op+120500},120); ok("offers go 1 and 2 cents under",J(o.at)==="[54,53]"&&o.side==="up"&&o.edge===3,J(o));
ok("no edge, no offers",W.placeOffers({pUp:.5,upAsk:51,downAsk:50,t:1},120)===null); ok("no offers under 1c",W.placeOffers({pUp:.1,upAsk:2,downAsk:99,t:1},120)===null);
let x={...o}; W.scoreOffers(x,cs(m=>m===7?[.54,.5]:0),C); ok("reached = may, not sure",J([x.touched,x.passed])==="[[true,false],[false,false]]",J([x.touched,x.passed]));
x={...o}; W.scoreOffers(x,cs(m=>m===7?[.53,.5]:0),C); ok("went below = sure",J([x.touched,x.passed])==="[[true,true],[true,false]]");
x={...o}; W.scoreOffers(x,cs(m=>m<=2||m===15?[.1,.05]:0),C); ok("before placing and the last minute don't count",J(x.touched)==="[false,false]");
x={...o}; ok("a missing minute is not scored",W.scoreOffers(x,cs(()=>0).filter((_,i)=>i!==8),C)===false&&!x.touched);
x={...o,t:op+140e3}; W.scoreOffers(x,cs(m=>m===3?[.1,.05]:0),C); ok("placed late: partly-over minute is skipped",J(x.touched)==="[false,false]");
let d=W.placeOffers({pUp:.4,upAsk:60,downAsk:41,t:op+300500},300); W.scoreOffers(d,cs(m=>m===9?[.7,.6]:[.65,.55]),C); ok("Down uses Up's buyers",d.side==="down"&&J([d.at,d.touched,d.passed])==="[[40,39],[true,false],[false,false]]",J(d));
// whole cycle through storage
const {db,clock,ctx}=storage();
const RD=Date,rf=fetch; let T=op+500; globalThis.Date=class extends RD{constructor(...a){a.length?super(...a):super(T)}static now(){return T}}; let result="",hist=0,lag=0,asked=[]; const iso=t=>new RD(t).toISOString(),W9=9e5;
globalThis.fetch=async u=>{u=new URL(u);const R=o=>new Response(J(o)),close=Math.floor(T/W9)*W9+W9,p=u.pathname;
 if(p.endsWith("/candlesticks")){asked.push(u.search);return hist?R({candlesticks:cs(m=>m===8?[.53,.5]:0)}):R({candlesticks:[]})}
 if(p.endsWith("/candles")){asked.push(u.search);return R([...Array(125)].map((_,i)=>[Math.floor(T/6e4)*60-60*(i+1+lag),0,0,0,90000+(i%7)*10,1]))}
 if(p.endsWith("/ticker"))return R({bid:"90010",ask:"90012",price:"90011"}); if(p.endsWith("/Ticker"))return R({result:{X:{b:["90010"],a:["90012"],c:["90011"]}}}); if(p.includes("btcusd"))return R({bid:"90010",ask:"90012",last:"90011"});
 if(p.endsWith("/markets"))return R({markets:[{ticker:"KXBTC15M-T"+close,floor_strike:90000,close_time:iso(close),open_time:iso(close-W9),yes_ask_dollars:"0.55",no_ask_dollars:"0.47"}]});
 if(p.endsWith("/orderbook"))return R({orderbook_fp:{yes_dollars:[["0.54","5"]],no_dollars:[["0.50","5"]]}});
 return R({market:{ticker:"x",result,expiration_value:"90020"}})};
const L=new W.BoardLog(ctx,{}),row=()=>JSON.parse(db.prepare("SELECT data FROM rows WHERE close=?").get(C).data),open=()=>db.prepare("SELECT open FROM rows WHERE close=?").get(C).open,run=async t=>{T=t;await L.alarm()}; await L.wake();
await run(op+120100); let r=row(); ok("2-minute offers saved",r.offers?.length===1&&r.offers[0].s===120&&r.behind===0,J(r.offers)); ok("Coinbase asked for exact times",/start=.*T14%3A52.*end=.*T17|start=2027-07-10T13%3A52/.test(asked[0])||/start=.*&end=/.test(asked[0]),asked[0]);
lag=3; await run(op+300100); lag=0; r=row(); ok("5-minute offers saved",r.offers.length===2&&r.offers[1].s===300); ok("late history is noted",r.looks[0].behind===3,String(r.looks[0].behind)); await run(op+600100);
await run(C+5500); ok("no result yet: waits",open()===1&&!row().result); result="yes"; await run(C+20e3); r=row(); ok("result booked before offers are scored",r.result==="up"&&open()===1&&r.pnl!==undefined);
await run(C+30e3); ok("missing history: tries again",open()===1&&!row().offers[0].touched); hist=1; await run(C+300e3); r=row(); ok("offers scored, window closed",open()===0&&r.offers.every(z=>z.touched?.length===2),J(r.offers.map(z=>[z.at,z.touched,z.passed]))); ok("page gets the scored row",(await L.read(1,true)).rows.some(z=>z.offers?.[0].touched));
result="yes";hist=0; T=C+120100; await L.alarm(); let wakes=0;const stop=T+5*36e5;while(clock.alarm<stop){T=Math.max(T+1,clock.alarm);await L.alarm();wakes++} const tries=asked.filter(q=>q.includes('end_ts='+(C+9e5)/1e3)).length; const left=db.prepare("SELECT COUNT(*) n FROM rows WHERE open=1 AND close<?").get(T-2*36e5).n; ok("gives up on missing history",left===0&&tries<=12+4,left+" left, "+tries+" tries for one window, "+wakes+" wakes in 5 h");
ok("made-up addresses refused",W.upstream("path/KXBTC15M-ABCDE/12",{})===null&&W.upstream("path/OTHER-ABCDE/1798031400",{})===null);
finish();
