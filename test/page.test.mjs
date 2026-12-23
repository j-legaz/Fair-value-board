// The page: when it gives a call and when old or missing prices stop it, typed-in numbers, and the simulation.
import { load, ok, finish, browser, source } from "./lib.mjs";
const W=await load("PAGE"),br=await browser(),model=/\/\/<model>\n([\s\S]*?)\/\/<\/model>/.exec(W.PAGE)[1];
ok("the server and the page use the same model",source.includes(model));
const T0=Date.parse("2027-07-10T16:04:00Z"),W9=9e5,iso=t=>new Date(t).toISOString();
async function open(html,{claude}={}){const p=await br.newPage({viewport:{width:390,height:900}});const x={p,errs:[],spot:90000,up:"0.50",dn:"0.52",kalshi:true,ex:true,cb:true,strike:90000,empty:false,delay:0}; p.on("pageerror",e=>x.errs.push(e.message));
 await p.clock.install({time:T0}); if(claude)await p.addInitScript(()=>{window.claude={use:async()=>null}});
 await p.route("**/*",async r=>{const u=new URL(r.request().url()),J=(o,s=200)=>r.fulfill({status:s,json:o}).catch(()=>{}); if(u.pathname==="/")return r.fulfill({contentType:"text/html",body:html});
  if(u.pathname==="/feed/ping")return J({ok:true,bundle:true,log:"off"});
  if(u.pathname==="/feed/all"){const t=x.t??T0,close=Math.floor(t/W9)*W9+W9,g=o=>({ok:true,body:JSON.stringify(o)}),no={ok:false,err:"down"},q={bid:x.spot-1,ask:x.spot+1,price:x.spot,last:x.spot};
   const a={t,feeds:{coinbase:x.ex?g(q):no,bitstamp:x.ex?g(q):no,kraken:x.ex?g({result:{X:{b:[q.bid],a:[q.ask],c:[x.spot]}}}):no,candles:g([...Array(125)].map((_,i)=>[t/1000-60*(i+2),0,0,0,90000+(i%7)*10,1])),
    markets:x.kalshi?g({markets:[{ticker:"KXBTC15M-T"+close,floor_strike:x.strike,close_time:iso(close),open_time:iso(close-W9),yes_ask_dollars:x.empty?"0.0000":x.up,no_ask_dollars:x.dn}]}):no,
    book:x.kalshi?g({orderbook_fp:{yes_dollars:[["0.48","5"]],no_dollars:x.empty?[]:[[(1-x.up).toFixed(2),"5"]]}}):no,market:no}};
   if(x.delay)await new Promise(k=>setTimeout(k,x.delay)); return J(a)}
  return J({},404)});
 await p.goto("http://b.test/"); x.go=async s=>{for(let i=0;i<s;i+=4){x.t=(x.t??T0)+4e3;await p.clock.runFor(4e3);await p.waitForTimeout(12)}}; x.txt=id=>p.textContent("#"+id); x.vis=id=>p.isVisible("#"+id); await p.waitForTimeout(60); await x.go(12); return x}
const ck=ok,h=W.PAGE; let x,v;
 const S=(f,a)=>x.p.evaluate(f,a);
 x=await open(h); v=await x.txt("verdict"); ck("normal live call works",v==="No edge. Pass."&&await x.txt("target")==="$90,000.00",v);
 x.kalshi=false;x.spot=90060; await x.go(40); v=await x.txt("verdict"); ck("frozen Kalshi gives no call",!/cheap/.test(v)&&await x.vis("manual")&&await x.vis("note"),v+", form "+await x.vis("manual"));
 x.kalshi=true; await x.go(12); ck("recovers when Kalshi returns",!(await x.vis("manual"))&&await x.txt("upAsk")==="50.0¢",await x.txt("upAsk")); 
 x.ex=false; await x.go(60); v=await x.txt("verdict"); ck("60 s old Bitcoin price gives no call",v==="Price too old for a call",v+" / "+await x.txt("spotNote")); ck("no page errors",!x.errs.length,x.errs.join()); await x.p.close();
 x=await open(h); x.up="0.80";x.dn="0.22"; await x.go(8); x.empty=true;x.spot=90300; await x.go(12); v=await x.txt("verdict"); ck("no sellers means no price",await x.txt("upAsk")==="–"&&!/Up looks/.test(v),await x.txt("upAsk")+", "+v); await x.p.close();
 x=await open(h); x.strike=null; x.t=T0+12*6e4; await x.p.clock.pauseAt(x.t); await x.go(12); v=await x.txt("pUp"); ck("missing target gives no chance",v==="–",v+", target "+await x.txt("target")); await x.p.close();
 x=await open(h); x.delay=150; await x.p.clock.runFor(3100); await x.p.waitForTimeout(30); await S(()=>document.getElementById("simOn").click()); await x.p.waitForTimeout(300); await x.p.clock.runFor(1100); v=await S(()=>fvb.S.market?.ticker); ck("simulation keeps its own market",v==="SIM",v); await x.p.close();
 x=await open(h,{claude:true}); await S(t=>{const S=fvb.S;S.sigma=1;S.spot=90000;S.spotAt=Date.now()-60e3},0); const at=await S(()=>fvb.S.spotAt); await S(()=>document.getElementById("simOn").click()); await x.p.clock.runFor(2e3); await S(()=>document.getElementById("simOff").click()); ck("stopping the simulation keeps the price's age",await S(()=>fvb.S.spotAt)===at);
 await S(()=>{fvb.S.spotAt=Date.now()}); for(const [i,k] of [["mSpot","90000"],["mTarget","90000"],["mUp","40"],["mDown","62"]])await x.p.fill("#"+i,k);
 const tap=async id=>{await x.p.clock.runFor(1100);await S(i=>document.getElementById(i).click(),id)}; await tap("betUp"); await tap("betPass"); const n1=await S(()=>[fvb.S.rows.length,document.getElementById("manualNote").textContent]); await tap("betPass"); const picks=await S(()=>fvb.S.rows.map(r=>r.pick)); ck("second typed entry asks, then keeps both",n1[0]===1&&/already/.test(n1[1])&&picks.length===2&&picks.includes("up"),JSON.stringify([n1,picks]));
 await x.p.clock.fastForward(15*6e4); await x.p.clock.runFor(1100); v=await x.p.inputValue("#mTarget"); ck("typed numbers clear in a new window",v===""&&await x.txt("target")==="–",v+", "+await x.txt("target"));
 await S(()=>document.getElementById("copyCsv").click()); await x.p.waitForTimeout(50); v=(await x.p.inputValue("#csvOut")).split("\n").length; ck("copy box keeps its rows",v===3,v+" lines"); ck("no page errors",!x.errs.length,x.errs.join()); await x.p.close();
finish();
