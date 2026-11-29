#!/usr/bin/env node
// 郵便番号の上3桁ごとの「範囲の縁取り」データを作る(開発時に手元で1回だけ実行。生成物は demo/ に置いてコミットする)
//
//   node scripts/gen-zip3-area.mjs [GeoNamesのJP.txt]
//
// 入力  GeoNames の日本の郵便番号(各行に緯度経度。https://download.geonames.org/export/zip/JP.zip)
// 出力  demo/zip3-area.json   { "157": [ [[経度,緯度],...], ... ], ... }(3桁 → 輪郭リングの配列。飛び地は複数リング)
//
// 作り方: 同じ3桁の郵便番号の点を、近いもの同士(約12km以内)でまとめて飛び地を分け、
// それぞれの凸包を少し外側へ広げたものを輪郭にする。点は町域の代表点なので、町域の正確な境界線ではなく
// 「おおよその範囲」(境目では隣の3桁と重なることがある)。
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const zipPath=process.argv[2]||"/tmp/zdata/JP.txt";
const rows=fs.readFileSync(zipPath,"utf8").split("\n").filter(Boolean).map(l=>l.split("\t"));

const by=new Map();   // 3桁 → [[lon,lat],...]
for(const c of rows){
  const zip=(c[1]||"").replace(/\D/g,"");const lat=parseFloat(c[9]),lon=parseFloat(c[10]);
  if(zip.length!==7||!isFinite(lat)||!isFinite(lon))continue;
  const k=zip.slice(0,3);
  if(!by.has(k))by.set(k,[]);by.get(k).push([lon,lat]);
}

const KX=Math.cos(36*Math.PI/180);
const dist=(a,b)=>Math.hypot((a[0]-b[0])*KX,a[1]-b[1]);
const GAP=0.11;   // 度。約12km 以上離れた点は別の塊(離島など)
function clusters(pts){
  const seen=new Array(pts.length).fill(false),out=[];
  for(let i=0;i<pts.length;i++){
    if(seen[i])continue;
    const st=[i],c=[];seen[i]=true;
    while(st.length){const a=st.pop();c.push(pts[a]);for(let j=0;j<pts.length;j++)if(!seen[j]&&dist(pts[a],pts[j])<=GAP){seen[j]=true;st.push(j);}}
    out.push(c);
  }
  return out;
}
function hull(P){   // 凸包(Andrew's monotone chain)
  const p=[...new Map(P.map(a=>[a.join(","),a])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  if(p.length<3)return p;
  const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const lo=[];for(const a of p){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],a)<=0)lo.pop();lo.push(a);}
  const up=[];for(const a of p.slice().reverse()){while(up.length>=2&&cr(up[up.length-2],up[up.length-1],a)<=0)up.pop();up.push(a);}
  return lo.slice(0,-1).concat(up.slice(0,-1));
}
function medianNN(P){   // 各点の最近傍までの距離の中央値(町域の大きさの目安)
  if(P.length<2)return 0.01;
  const d=P.map((a,i)=>{let m=1e9;for(let j=0;j<P.length;j++)if(i!==j)m=Math.min(m,dist(a,P[j]));return m;}).sort((x,y)=>x-y);
  return d[Math.floor(d.length/2)]||0.01;
}
const q=v=>Math.round(v*1e4)/1e4;
function outline(P){
  const pad=Math.min(0.03,Math.max(0.004,medianNN(P)*0.8));   // 点は町域の中心なので、その分だけ外へ広げる
  let H=hull(P);
  if(H.length<3){   // 点が1〜2個: 小さなひし形
    const c=[P.reduce((s,a)=>s+a[0],0)/P.length,P.reduce((s,a)=>s+a[1],0)/P.length];
    return [[c[0],c[1]+pad],[c[0]+pad/KX,c[1]],[c[0],c[1]-pad],[c[0]-pad/KX,c[1]]].map(a=>[q(a[0]),q(a[1])]);
  }
  const c=[H.reduce((s,a)=>s+a[0],0)/H.length,H.reduce((s,a)=>s+a[1],0)/H.length];
  return H.map(a=>{const dx=(a[0]-c[0])*KX,dy=a[1]-c[1],n=Math.hypot(dx,dy)||1;return [q(a[0]+dx/n*pad/KX),q(a[1]+dy/n*pad)];});
}

const out={};
for(const [k,pts] of [...by].sort()){
  out[k]=clusters(pts).map(outline);
}
const file=path.join(root,"demo","zip3-area.json");
fs.writeFileSync(file,JSON.stringify(out));
console.log(`${Object.keys(out).length} 件の3桁 → ${file}(${Math.round(fs.statSync(file).size/1024)}KB)`);
