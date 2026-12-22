import { readFileSync } from "node:fs";
import { parseTrafficData, median } from "@puls/shared";
const S="/tmp/claude-0/s/408718738053/scratchpad";
const net=JSON.parse(readFileSync("../data/network/segments.geojson","utf8")).features;
const now=JSON.parse(readFileSync(`${S}/now-live.json`,"utf8"));
const xml=readFileSync(`${S}/live-traffic.xml`,"utf8");
const {readings:R}=parseTrafficData(xml);
const newest=Math.max(...R.map(r=>Date.parse(r.measuredAtUtc)));
const F=R.filter(r=>newest-Date.parse(r.measuredAtUtc)<9e5);
const h:any={};for(const r of F)if(r.averageSpeedKmh!==null&&r.averageSpeedKmh<30){const k=r.averageSpeedKmh;h[k]=(h[k]??0)+1}
console.log("fresh",F.length,"low speed histogram",h);
const by=new Map(F.map(r=>[r.siteId,r]));
const ones=F.filter(r=>r.averageSpeedKmh===1);console.log("ones flow median",median(ones.map(r=>r.vehicleFlowPerHour??0)));
const rows:any[]=[];
for(const f of net){const p=f.properties;if(p.composite)continue;const n=now.segments[f.id];if(!n?.travelS)continue;
 const tt=p.lengthKm/(n.travelS/3600);
 const lanes=p.sensorIds.map((id:string)=>by.get(id)).filter((r:any)=>r?.averageSpeedKmh!=null);
 rows.push([f.id,Math.round(tt),n.speed,lanes.map((r:any)=>`${r.averageSpeedKmh}(${r.vehicleFlowPerHour})`).join(" ")]);}
const d=rows.filter(r=>r[2]!==null);
console.log("segments with both",d.length,"hourly speed <60% of tt:",d.filter(r=>r[2]<.6*r[1]).length);
for(const r of rows.sort((a,b)=>(a[2]??999)/a[1]-(b[2]??999)/b[1]).slice(0,45))console.log(r.join(" | "));
console.log("tt speed quantiles",rows.map(r=>r[1]).sort((a,b)=>a-b).filter((_,i)=>i%20==0).join(" "));
