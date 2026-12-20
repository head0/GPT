{
/* Plan de parcours — web app autonome (aucun serveur) : carte, relief, sac, plans par trou, hors ligne, GPS.
   Données par parcours : courses.json + c/<clé>/{dem.txt, osm.json, t/z/x/y.jpg} (générées par add_course.py). */
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const ls={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const clone=o=>JSON.parse(JSON.stringify(o));

/* ---------- sac par défaut ---------- */
// e:1 = distance estimée (à confirmer). Dispersions : point de départ, à ajuster.
const mk=(id,n,d,a,w,e)=>({id,n,d,a,l:Math.round(d*(w?.08:.06)),r:Math.round(d*(w?.12:.09)),s:Math.round(d*.07),g:Math.round(d*.045),...(e?{e:1}:{})});
const BAG0={adj:0,hand:"R",updated:0,clubs:[
  {...mk("dr","Driver",240,35,1),l:20,r:35},mk("5w","Bois 5",200,37,1),mk("4h","Hybride 4",187,38,1),
  mk("5i","Fer 5",175,39),mk("6i","Fer 6",162,40,0,1),mk("7i","Fer 7",150,42),mk("8i","Fer 8",140,44),mk("9i","Fer 9",130,46),
  mk("pw","PW",118,48,0,1),mk("gw","GW 48°",106,50,0,1),mk("52","52°",94,51,0,1),mk("56","56°",80,52,0,1)]};

let COURSES=[],C=null,dem=null,feat=null;
let st=Object.assign({course:null,hole:null,tab:"trou",mode:"fwd",dir:"fwd",slope:false,arcs:false,disp:true},ls.get("gp2-pref")||{});
let plans=ls.get("gp2-plans")||migrate(ls.get("gp-plans"))||{};
let bag=ls.get("gp2-bag")||clone(BAG0);
let plan={pts:[],reps:[],note:""};
function migrate(old){if(!old)return null;const o={};for(const k in old){const p=old[k];o[k]={pts:(p.pts||[]).map(x=>Array.isArray(x)?{la:x[0],lo:x[1],c:null}:x),reps:[],note:p.note||"",updated:p.updated||0}}return o}
const pk=()=>st.course+"_"+st.hole;
const savePref=()=>ls.set("gp2-pref",st);

/* ---------- géométrie ---------- */
const R=6371008.8,RAD=Math.PI/180;
function local(a,b){const k=Math.cos(a[0]*RAD);return[(b[1]-a[1])*RAD*R*k,(b[0]-a[0])*RAD*R]}
function dist(a,b){const[x,y]=local(a,b);return Math.hypot(x,y)}
function offs(p,dx,dy){const k=Math.cos(p[0]*RAD);return[p[0]+dy/R/RAD,p[1]+dx/(R*k)/RAD]}
const ll=p=>[p.la,p.lo];
function pip(p,poly){let inn=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[0]>p[0])!==(b[0]>p[0])&&p[1]<(b[1]-a[1])*(p[0]-a[0])/(b[0]-a[0])+a[1])inn=!inn}return inn}

/* ---------- relief ---------- */
async function loadDem(c){
  const t=await(await fetch(`c/${c.key}/dem.txt`)).text(),bin=atob(t.trim()),u8=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
  const buf=await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const z=new Uint16Array(buf),{nx,ny}=c.dem;
  for(let j=0;j<ny;j++){let p=0;for(let i=0;i<nx;i++){const k=j*nx+i;p=(p+z[k])&65535;z[k]=p}}
  return{...c.dem,z};
}
function elev(lat,lon){
  const d=dem;if(!d)return null;
  const fy=(lat-d.s)/d.dy,fx=(lon-d.w)/d.dx,j=Math.floor(fy),i=Math.floor(fx);
  if(i<0||j<0||i>=d.nx-1||j>=d.ny-1)return null;
  const a=d.z[j*d.nx+i],b=d.z[j*d.nx+i+1],c=d.z[(j+1)*d.nx+i],e=d.z[(j+1)*d.nx+i+1];
  if(a===65535||b===65535||c===65535||e===65535)return null;
  const u=fx-i,v=fy-j;
  return d.zmin+(a*(1-u)*(1-v)+b*u*(1-v)+c*(1-u)*v+e*u*v)/100;
}
function grad(p,h){h=h||3;const e1=elev(...offs(p,h,0)),e2=elev(...offs(p,-h,0)),n1=elev(...offs(p,0,h)),n2=elev(...offs(p,0,-h));if(e1==null||e2==null||n1==null||n2==null)return null;return[(e1-e2)/(2*h),(n1-n2)/(2*h)]}

/* ---------- sac et choix de club ---------- */
const kOf=c=>1/Math.tan(Math.min(70,Math.max(20,c.a||45))*RAD);   // mètres joués par mètre de dénivelé
const adjF=()=>1+(+bag.adj||0)/100;
const usable=()=>bag.clubs.filter(c=>+c.d>0);
function pickClub(d,dh,forced){
  const cl=usable();
  if(!cl.length)return{club:null,pl:dh==null?null:d+dh,auto:true};
  const ev=c=>{const pl=d+(dh||0)*kOf(c),D=c.d*adjF();return{club:c,pl:dh==null?null:pl,D,diff:D-pl}};
  const f=forced&&cl.find(c=>c.id===forced);
  if(f)return{...ev(f),auto:false};
  let best=null;for(const c of cl){const e=ev(c);if(!best||Math.abs(e.diff)<Math.abs(best.diff))best=e}
  return{...best,auto:true};
}
function segsOf(pl){
  const P=pl.pts||[],out=[];
  for(let i=1;i<P.length;i++){
    const a=ll(P[i-1]),b=ll(P[i]),d=dist(a,b),za=elev(...a),zb=elev(...b),dh=za!=null&&zb!=null?zb-za:null;
    out.push({i,a,b,d,dh,...pickClub(d,dh,P[i].c)});
  }
  return out;
}
function dispPoly(s){
  const c=s.club;if(!c)return null;
  const[dx,dy]=local(s.a,s.b),n=Math.hypot(dx,dy)||1,ux=dx/n,uy=dy/n,rx=uy,ry=-ux,out=[];
  for(let t=0;t<360;t+=10){const ct=Math.cos(t*RAD),sn=Math.sin(t*RAD),lat=ct*(ct>=0?+c.r||0:+c.l||0),al=sn*(sn>=0?+c.g||0:+c.s||0);out.push(offs(s.b,rx*lat+ux*al,ry*lat+uy*al))}
  return out;
}

/* ---------- obstacles (OpenStreetMap) ---------- */
function prepFeat(f){for(const k of["green","bunker","water","fairway","tee"])f[k]=(f[k]||[]).map(c=>{let a=90,b=180,e=-90,g=-180;for(const p of c){a=Math.min(a,p[0]);b=Math.min(b,p[1]);e=Math.max(e,p[0]);g=Math.max(g,p[1])}return{c,bb:[a,b,e,g]}});return f}
const inBB=(p,bb,m)=>p[0]>=bb[0]-m&&p[0]<=bb[2]+m&&p[1]>=bb[1]-m&&p[1]<=bb[3]+m;
const KN={water:"eau",bunker:"bunker",green:"green"};
function lineScan(s){
  if(!feat||s.d<5)return[];
  const ext=s.d+35,[dx,dy]=local(s.a,s.b),ux=dx/s.d,uy=dy/s.d,end=offs(s.a,ux*ext,uy*ext),res=[];
  const lb=[Math.min(s.a[0],end[0]),Math.min(s.a[1],end[1]),Math.max(s.a[0],end[0]),Math.max(s.a[1],end[1])];
  for(const kind of["water","bunker","green"])for(const f of feat[kind]){
    if(f.bb[0]>lb[2]||f.bb[2]<lb[0]||f.bb[1]>lb[3]||f.bb[3]<lb[1])continue;
    let from=null;
    for(let t=0;t<=ext;t++){const inn=pip(offs(s.a,ux*t,uy*t),f.c);if(inn&&from==null)from=t;if(!inn&&from!=null){res.push({kind,from,to:t});from=null}}
    if(from!=null)res.push({kind,from,to:ext});
  }
  return res.sort((x,y)=>x.from-y.from);
}
function dispHaz(s,poly){
  if(!feat||!poly)return[];
  const c=s.club,[dx,dy]=local(s.a,s.b),n=Math.hypot(dx,dy)||1,ux=dx/n,uy=dy/n,rx=uy,ry=-ux,hit=new Set();
  for(const fr of[.35,.7,1])for(let t=0;t<360;t+=20){
    const ct=Math.cos(t*RAD),sn=Math.sin(t*RAD),lat=fr*ct*(ct>=0?+c.r||0:+c.l||0),al=fr*sn*(sn>=0?+c.g||0:+c.s||0),p=offs(s.b,rx*lat+ux*al,ry*lat+uy*al);
    for(const kind of["water","bunker"])for(const f of feat[kind])if(inBB(p,f.bb,0)&&pip(p,f.c)){
      const side=Math.abs(lat)>=Math.abs(al)?(lat>0?"à droite":"à gauche"):(al>0?"long":"court");hit.add(KN[kind]+" "+side)}
  }
  return[...hit];
}

/* ---------- carte ---------- */
const map=L.map("map",{zoomControl:true,minZoom:14,maxZoom:21,zoomSnap:.25});
map.attributionControl.setPrefix("");
let tiles=null,line=null,osmLine=null,grp=L.layerGroup().addTo(map),arcGrp=L.layerGroup().addTo(map);
const COL=s=>s<3?"#fff":s<6?"#f5c400":s<10?"#ff8a3c":"#ff4d4d";
const Slope=L.GridLayer.extend({createTile(co){
  const cv=document.createElement("canvas"),sz=this.getTileSize();cv.width=sz.x;cv.height=sz.y;
  if(!dem)return cv;
  const g=cv.getContext("2d"),nw=co.scaleBy(sz),step=34;
  const mpp=40075016.686*Math.cos(map.getCenter().lat*RAD)/Math.pow(2,co.z+8),h=Math.max(dem.step||2,mpp*step*.4);
  g.lineCap="round";g.lineJoin="round";
  for(let y=step/2;y<sz.y;y+=step)for(let x=step/2;x<sz.x;x+=step){
    const q=map.unproject(nw.add([x,y]),co.z),gr=grad([q.lat,q.lng],h);if(!gr)continue;
    const sl=Math.hypot(gr[0],gr[1])*100;
    if(sl<1){g.fillStyle="#fff";g.globalAlpha=.6;g.beginPath();g.arc(x,y,1.6,0,7);g.fill();g.globalAlpha=1;continue}
    const len=Math.min(15,5+sl*1.4),vx=-gr[0]/(sl/100),vy=gr[1]/(sl/100),x2=x+vx*len,y2=y+vy*len,x1=x-vx*len*.6,y1=y-vy*len*.6;
    const draw=()=>{g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.moveTo(x2-vx*5-vy*3.5,y2-vy*5+vx*3.5);g.lineTo(x2,y2);g.lineTo(x2-vx*5+vy*3.5,y2-vy*5-vx*3.5);g.stroke()};
    g.strokeStyle="#000a";g.lineWidth=4;draw();g.strokeStyle=COL(sl);g.lineWidth=2;draw();
  }
  return cv;
}});
const slopeLayer=new Slope({tileSize:272,updateWhenZooming:false,minZoom:16,zIndex:6});
/* Relief : ombrage (lumière du nord-ouest, relief exagéré ×3) + courbes de niveau tous les mètres, posés sur la photo */
const Relief=L.GridLayer.extend({createTile(co){
  const N=128,cv=document.createElement("canvas");cv.width=N;cv.height=N;
  if(!dem)return cv;
  const sz=this.getTileSize(),nw=co.scaleBy(sz),k=sz.x/N,lat=new Float64Array(N+2),lon=new Float64Array(N+2);
  for(let i=0;i<N+2;i++){const q=map.unproject(nw.add([(i-.5)*k,(i-.5)*k]),co.z);lat[i]=q.lat;lon[i]=q.lng}
  const z=new Float32Array((N+2)*(N+2));
  for(let y=0;y<N+2;y++)for(let x=0;x<N+2;x++){const e=elev(lat[y],lon[x]);z[y*(N+2)+x]=e==null?NaN:e}
  const cell=40075016.686*Math.cos(lat[N>>1]*RAD)/Math.pow(2,co.z+8)*k,g=cv.getContext("2d"),im=g.createImageData(N,N),d=im.data,EX=3,iv=co.z>=18?1:co.z>=17?2:5;   // courbes : 1 m de près, 2 puis 5 m en dézoomant
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const o=(y+1)*(N+2)+x+1,c=z[o],e=z[o+1],w=z[o-1],n=z[o-(N+2)],s=z[o+(N+2)],p=(y*N+x)*4;
    if(c!==c||e!==e||w!==w||n!==n||s!==s)continue;
    const gx=(e-w)/(2*cell)*EX,gy=(n-s)/(2*cell)*EX,v=(gx*.5-gy*.5+.7071)/Math.sqrt(gx*gx+gy*gy+1)-.7071;
    const ce=Math.floor(c/iv),fe=Math.floor(e/iv),fs=Math.floor(s/iv),isC=ce!==fe||ce!==fs;
    if(isC){const idx=(Math.max(ce,fe,fs)%5)===0;d[p]=255;d[p+1]=236;d[p+2]=160;d[p+3]=idx?230:120}
    else if(v<0){d[p]=0;d[p+1]=0;d[p+2]=0;d[p+3]=Math.min(190,-v*520)}
    else{d[p]=255;d[p+1]=255;d[p+2]=255;d[p+3]=Math.min(150,v*520)}
  }
  g.putImageData(im,0,0);return cv;
}});
const reliefLayer=new Relief({tileSize:256,updateWhenZooming:false,minZoom:16,zIndex:5});

async function showCourse(){
  C=COURSES.find(c=>c.key===st.course)||COURSES[0];st.course=C.key;
  const ids=C.groups.flatMap(g=>g.ids);if(!ids.includes(st.hole))st.hole=ids[0];
  const b=[[C.bounds.s,C.bounds.w],[C.bounds.n,C.bounds.e]];
  if(tiles)tiles.remove();
  const tsz=C.tiles.size||1024;
  tiles=L.tileLayer(`c/${C.key}/t/{z}/{x}/{y}.jpg`,{tileSize:tsz,zoomOffset:-Math.log2(tsz/256),minNativeZoom:C.tiles.min,maxNativeZoom:C.tiles.max,maxZoom:21,bounds:b,
    errorTileUrl:"data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
    attribution:({lu:"Géoportail Luxembourg",be:"SPW Wallonie"}[C.country]||"IGN")+" · OpenStreetMap"}).addTo(map);
  map.setMaxBounds(L.latLngBounds(b).pad(.2));
  $("holes").innerHTML=C.groups.map(g=>(g.g?`<span class="g">${esc(g.g)}</span>`:"")+g.ids.map(h=>`<button data-h="${esc(h)}">${esc(h)}</button>`).join("")).join("");
  $("course").value=C.key;
  $("src").textContent=`${C.dem?`Relief : ${C.dem.src}, sol nu, grille de ${C.dem.step} m.`:"Pas de relief pour ce parcours : distances à plat uniquement."} Obstacles et lignes : OpenStreetMap (ODbL), incomplets selon les parcours. Distance jouée = distance + dénivelé × coefficient du club.`;
  dem=null;feat=null;const key=C.key;offState();slopeLayer.redraw();reliefLayer.redraw();
  openHole();
  if(C.dem)loadDem(C).then(d=>{if(C.key!==key)return;dem=d;slopeLayer.redraw();reliefLayer.redraw();render()}).catch(()=>{$("save").textContent="Relief indisponible sur ce navigateur."});
  fetch(`c/${key}/osm.json`).then(r=>r.json()).then(f=>{if(C.key!==key)return;feat=prepFeat(f);openHole(true)}).catch(()=>{});
}
const holeName=h=>{const g=C.groups.find(g=>g.ids.includes(h));return g&&g.g?g.g+" "+h.replace(/^\D+/,""):"Trou "+h};
const osmHole=()=>feat&&feat.holes&&feat.holes[st.hole];
function openHole(keepView){
  const p=plans[pk()];
  plan=p?clone({pts:p.pts||[],reps:p.reps||[],note:p.note||""}):{pts:[],reps:[],note:""};
  savePref();render();if(!keepView||!plan.pts.length)frame();
}
function frame(){
  const o=osmHole(),ref=plan.pts.length>1?plan.pts.map(ll):o?o.pts:null;
  if(ref)map.fitBounds(L.latLngBounds(ref).pad(.25),{maxZoom:18.5});
  else map.fitBounds([[C.bounds.s,C.bounds.w],[C.bounds.n,C.bounds.e]]);
}

/* ---------- rendu carte ---------- */
const nameOf=(i,n)=>n===1?(st.dir==="rev"?"Green":"Départ"):i===0?"Départ":i===n-1?"Green":"Point "+i;
function drawMap(S){
  grp.clearLayers();arcGrp.clearLayers();
  const P=plan.pts,n=P.length;
  if(osmLine){osmLine.remove();osmLine=null}
  const o=osmHole();if(o&&!n)osmLine=L.polyline(o.pts,{color:"#fff",weight:2,opacity:.7,dashArray:"2 6",interactive:false}).addTo(map);
  if(st.disp)for(const s of S){const poly=dispPoly(s);if(poly)L.polygon(poly,{color:"#f5c400",weight:1.5,fillColor:"#f5c400",fillOpacity:.18,interactive:false}).addTo(grp)}
  line=L.polyline(P.map(ll),{color:"#f5c400",weight:3,dashArray:"8 6",interactive:false}).addTo(grp);
  for(const s of S){
    const mid=[(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2];
    L.tooltip({permanent:true,direction:"center",className:"lbl"}).setLatLng(mid).setContent(`${Math.round(s.d)} m${s.pl!=null&&Math.abs(s.pl-s.d)>=1?" · joue "+Math.round(s.pl):""}${s.club?" · "+esc(s.club.n):""}`).addTo(grp);
  }
  P.forEach((p,i)=>{
    const nm=nameOf(i,n),cls=nm==="Départ"?"tee":nm==="Green"?"green":"",txt=nm==="Départ"?"D":nm==="Green"?"G":i;
    const m=L.marker(ll(p),{draggable:true,icon:L.divIcon({className:"",html:`<div class="pin ${cls}">${txt}</div>`,iconSize:[26,26],iconAnchor:[13,13]})}).addTo(grp);
    m.on("drag",e=>{const q=e.target.getLatLng();p.la=q.lat;p.lo=q.lng;line.setLatLngs(P.map(ll))});
    m.on("dragend",()=>persist());
    m.on("click",()=>{const b=document.createElement("button");b.textContent="Supprimer ce point";b.onclick=()=>{map.closePopup();P.splice(i,1);persist()};L.popup({offset:[0,-8]}).setLatLng(ll(p)).setContent(b).openOn(map)});
  });
  plan.reps.forEach((r,i)=>{
    const m=L.marker(ll(r),{draggable:true,icon:L.divIcon({className:"",html:`<div class="rep"><span>${i+1}</span></div>`,iconSize:[20,20],iconAnchor:[10,10]})}).addTo(grp);
    m.on("drag",e=>{const q=e.target.getLatLng();r.la=q.lat;r.lo=q.lng});m.on("dragend",()=>persist());
  });
  if(st.arcs)drawArcs();
}
function drawArcs(){
  const P=plan.pts;if(!P.length||!dem)return;
  const rev=st.dir==="rev",c=ll(rev?P[0]:P[P.length-1]),z0=elev(...c);if(z0==null)return;
  const o=osmHole();let ref=null;
  if(o){const t=rev?o.pts[0]:o.pts[o.pts.length-1];if(dist(c,t)>15)ref=t}
  if(!ref&&P.length>1){const t=ll(rev?P[P.length-1]:P[0]),[dx,dy]=local(t,c);ref=offs(c,dx,dy)}   // à défaut : dans le prolongement de la ligne déjà tracée
  let b0=0,span=180;if(ref){const[dx,dy]=local(c,ref);b0=Math.atan2(dx,dy)/RAD;span=65}
  usable().forEach((cl,ci)=>{
    const D=cl.d*adjF(),k=kOf(cl),pts=[];
    for(let b=b0-span;b<=b0+span+.01;b+=5){
      let r=D;for(let it=0;it<5;it++){const z=elev(...offs(c,r*Math.sin(b*RAD),r*Math.cos(b*RAD)));if(z==null)break;r=Math.max(5,D-k*(rev?z0-z:z-z0))}
      pts.push(offs(c,r*Math.sin(b*RAD),r*Math.cos(b*RAD)));
    }
    L.polyline(pts,{color:"#fff",weight:1.5,opacity:.85,interactive:false}).addTo(arcGrp);
    L.tooltip({permanent:true,direction:"center",className:"arc"}).setLatLng(pts[Math.max(0,Math.min(pts.length-1,Math.floor(pts.length/2)+Math.round((ci%4-1.5)*pts.length*.22)))]).setContent(esc(cl.n)+" "+Math.round(D)).addTo(arcGrp);
  });
}

/* ---------- rendu panneau ---------- */
function lieTxt(p,to){
  const g=grad(p,3);if(!g)return"";
  const[dx,dy]=local(p,to),n=Math.hypot(dx,dy)||1,ux=dx/n,uy=dy/n,along=(g[0]*ux+g[1]*uy)*100,right=(g[0]*uy-g[1]*ux)*100;
  const a=Math.abs(along)<2?"à plat dans l'axe":along>0?`en montée (${along.toFixed(0)} %)`:`en descente (${(-along).toFixed(0)} %)`;
  let c="à plat en travers";
  if(Math.abs(right)>=2.5){const feetHigh=bag.hand==="L"?right>0:right<0;c=(feetHigh?"balle sous les pieds":"balle au-dessus des pieds")+` (${Math.abs(right).toFixed(0)} %)`}
  return`<b>${a}</b>, ${c}`;
}
function profSvg(a,b,w){
  const L_=dist(a,b),n=Math.max(2,Math.round(L_/3)),pr=[];
  for(let i=0;i<=n;i++){const t=i/n,z=elev(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);if(z!=null)pr.push([t*L_,z])}
  if(pr.length<2)return"";
  const zs=pr.map(p=>p[1]),lo=Math.min(...zs),hi=Math.max(...zs),span=Math.max(hi-lo,4),H=64;
  const X=d=>(d/L_)*(w-2)+1,Y=z=>H-5-((z-lo)/span)*(H-18);
  const d=pr.map((p,i)=>(i?"L":"M")+X(p[0]).toFixed(1)+" "+Y(p[1]).toFixed(1)).join("");
  return`<svg class="prof" viewBox="0 0 ${w} ${H}" preserveAspectRatio="none" role="img" aria-label="Profil du terrain"><path d="${d}L${X(L_)} ${H}L1 ${H}Z" fill="currentColor" opacity=".12"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/><text x="4" y="11" font-size="11" fill="currentColor" opacity=".7">${(hi-lo).toFixed(1)} m entre le point bas et le point haut</text></svg>`;
}
const fmtDh=dh=>dh==null?"":`<span class="${dh>.5?"up":dh<-.5?"down":""}">${dh>0?"+":""}${dh.toFixed(1)} m</span>`;
function clubLine(s){
  if(!s.club)return"";
  const df=s.diff,txt=s.pl==null?"":Math.abs(df)<2.5?"pile la distance":df>0?`${Math.round(df)} m de trop`:`${Math.round(-df)} m trop court`;
  const far=s.pl!=null&&df<-12&&s.auto;
  return`<div class="clubrow"><select data-seg="${s.i}" aria-label="Club pour ce coup"><option value="">Auto : ${esc(s.auto?s.club.n:pickClub(s.d,s.dh,null).club.n)}</option>${usable().map(c=>`<option value="${esc(c.id)}"${!s.auto&&c.id===s.club.id?" selected":""}>${esc(c.n)} · ${Math.round(c.d*adjF())} m</option>`).join("")}</select><em class="${far?"warn":""}">${far?"hors de portée, "+txt:txt}</em></div>`;
}
function scanTxt(s){
  const out=[];
  for(const v of lineScan(s)){
    if(v.kind==="green"){if(v.to>=s.d-35)out.push(`Green : entrée à <b>${v.from} m</b>, fond à <b>${Math.min(v.to,Math.round(s.d+35))} m</b>`)}
    else if(v.from<=s.d+12){out.push(v.to<s.d-2?`${v.kind==="water"?"Eau":"Bunker"} sur la ligne de ${v.from} à ${v.to} m : <b>porter ${v.to} m</b>`:`<span class="warn">${v.kind==="water"?"Eau":"Bunker"} à ${v.from} m, au niveau de ta cible</span>`)}
  }
  return out;
}
function render(){
  if(!C)return;
  const S=segsOf(plan),P=plan.pts,n=P.length;
  drawMap(S);
  $("hTitle").textContent=holeName(st.hole);
  const o=osmHole();
  $("hPar").textContent=o&&o.par?"Par "+o.par:"";
  $("osm").hidden=!o;
  $("hint").hidden=n>=2&&st.mode!=="rep";
  $("hint").textContent=st.mode==="rep"?"Touche un obstacle ou un point de repère : tu auras sa distance depuis le départ et jusqu'au green.":st.dir==="rev"?(n?"Touche l'endroit d'où tu veux jouer ce coup. Active « Arcs clubs » pour voir d'où chaque club atteint la cible.":"Touche le green, puis remonte vers le départ."):(n?"Touche ta zone de chute, puis le green. Les points se déplacent au doigt.":"Touche la carte pour poser le départ, puis tes zones de chute, puis le green.");
  const w=$("shots").clientWidth||340;let html="",tot=0,totPl=0;
  for(const s of S){
    tot+=s.d;totPl+=s.pl??s.d;
    const from=nameOf(s.i-1,n),to=nameOf(s.i,n),haz=st.disp?dispHaz(s,dispPoly(s)):[],sc=scanTxt(s);
    html+=`<div class="shot"><div class="row"><span class="t">${from} → ${to}</span><span class="d">${Math.round(s.d)} m</span></div>
      <div class="row"><span class="pl">${s.pl==null?(C.dem?"relief…":"dénivelé indisponible"):"Joue ≈ "+Math.round(s.pl)+" m"} <em>${s.dh==null?"":"dénivelé "}${fmtDh(s.dh)}</em></span></div>
      ${clubLine(s)}
      ${haz.length?`<div class="info warn">Dans ta zone de dispersion : ${esc(haz.join(", "))}</div>`:""}
      ${sc.map(t=>`<div class="info">${t}</div>`).join("")}
      ${s.i>1?`<div class="lie">Lie au ${from.toLowerCase()} : ${lieTxt(s.a,s.b)}</div>`:""}
      ${dem?profSvg(s.a,s.b,w):""}</div>`;
  }
  if(n>1){const zt=elev(...ll(P[0])),zg=elev(...ll(P[n-1]));if(zt!=null&&zg!=null)html+=`<p class="empty">Départ à ${zt.toFixed(1)} m, green à ${zg.toFixed(1)} m : ${fmtDh(zg-zt)} au total.</p>`}
  $("shots").innerHTML=html||`<p class="empty">Pas encore de ligne pour ce trou.${o?" Tu peux partir de la ligne du parcours.":""}</p>`;
  $("tot").textContent=n>1?Math.round(totPl)+" m":"–";
  $("totL").textContent=n>1?`joués en ${S.length} coup${S.length>1?"s":""} jusqu'au green`:"longueur jouée";
  /* repères */
  const act=document.activeElement;
  if(!(act&&act.dataset&&act.dataset.rep!=null)){
    $("reps").innerHTML=(plan.reps.length?"<h3>Repères</h3>":"")+plan.reps.map((r,i)=>{
      const p=ll(r),v=[];
      if(n){const a=ll(P[0]),d=dist(a,p),za=elev(...a),zb=elev(...p);v.push(`${Math.round(d)} m du départ${za!=null&&zb!=null&&Math.abs(zb-za)>=1?" (joue "+Math.round(d+zb-za)+")":""}`)}
      if(n>1)v.push(`${Math.round(dist(p,ll(P[n-1])))} m du green`);
      return`<div class="repr"><span class="k">${i+1}</span><input type="text" data-rep="${i}" value="${esc(r.t||"")}" placeholder="Nom (bunker, eau, arbre…)" aria-label="Nom du repère ${i+1}"><button class="x" data-delrep="${i}" aria-label="Supprimer le repère ${i+1}">×</button><span class="v">${v.join(" · ")||"Pose le départ pour avoir la distance."}</span></div>`}).join("");
  }
  if($("note")!==act)$("note").value=plan.note||"";
  document.querySelectorAll("#holes button").forEach(b=>{b.setAttribute("aria-pressed",b.dataset.h===st.hole);const q=plans[st.course+"_"+b.dataset.h];b.classList.toggle("has",!!(q&&q.pts&&q.pts.length))});
  document.querySelectorAll(".mode button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.m===st.mode));
  $("lSlope").setAttribute("aria-pressed",st.slope);$("lRelief").setAttribute("aria-pressed",!!st.relief);
  if(st.relief&&!map.hasLayer(reliefLayer))reliefLayer.addTo(map);if(!st.relief&&map.hasLayer(reliefLayer))reliefLayer.remove();$("lArcs").setAttribute("aria-pressed",st.arcs);$("lDisp").setAttribute("aria-pressed",st.disp);
  $("legend").hidden=!st.slope;
  if(st.slope&&!map.hasLayer(slopeLayer))slopeLayer.addTo(map);if(!st.slope&&map.hasLayer(slopeLayer))slopeLayer.remove();
  if(st.tab==="carnet")renderBook();
  gpsInfo();
}
function planText(key,hole){
  const p=plans[key];if(!p||!p.pts||p.pts.length<2)return null;
  const S=segsOf(p),n=p.pts.length;
  return{title:holeName(hole),lines:S.map(s=>`${nameOf(s.i-1,n)} → ${nameOf(s.i,n)} : ${Math.round(s.d)} m`+(s.pl!=null&&Math.abs(s.pl-s.d)>=1?`, joue ${Math.round(s.pl)}`:"")+(s.club?` · ${s.club.n}`:"")),reps:(p.reps||[]).map((r,i)=>`${r.t||"Repère "+(i+1)} : ${Math.round(dist(ll(p.pts[0]),ll(r)))} m du départ`),note:p.note||""};
}
function renderBook(){
  const rows=C.groups.flatMap(g=>g.ids).map(h=>planText(C.key+"_"+h,h)).filter(Boolean);
  $("book").innerHTML=rows.length?rows.map(r=>`<div class="ch"><b>${esc(r.title)}</b>${r.lines.map(l=>`<span class="l">${esc(l)}</span>`).join("")}${r.reps.map(l=>`<span class="nt">${esc(l)}</span>`).join("")}${r.note?`<span class="nt">${esc(r.note)}</span>`:""}</div>`).join(""):`<p class="empty">Aucun trou planifié sur ${esc(C.name)} pour l'instant.</p>`;
}
const bookText=()=>C.groups.flatMap(g=>g.ids).map(h=>planText(C.key+"_"+h,h)).filter(Boolean).map(r=>[r.title,...r.lines,...r.reps,r.note].filter(Boolean).join("\n")).join("\n\n");

/* ---------- sac (onglet) ---------- */
const sumTxt=c=>`gauche ${+c.l||0} · droite ${+c.r||0} · court ${+c.s||0} · long ${+c.g||0} m`;
function renderBag(){
  $("adj").value=bag.adj||0;$("hand").value=bag.hand||"R";
  const fld=(i,k,lab,v,step)=>`<label class="f">${lab}<input type="number" inputmode="decimal" step="${step||1}" min="0" data-c="${i}" data-k="${k}" value="${esc(v??"")}"></label>`;
  $("clubs").innerHTML=bag.clubs.map((c,i)=>`<details class="club"><summary><span class="n">${esc(c.n)}</span>${c.e?'<span class="est">à confirmer</span>':""}<span class="dd">${+c.d||"–"} m</span><span class="ds">${sumTxt(c)}</span></summary>
    <div class="body"><div class="grid2"><label class="f">Nom<input type="text" data-c="${i}" data-k="n" value="${esc(c.n)}"></label>${fld(i,"d","Distance (m)",c.d)}</div>
    <div class="grid2">${fld(i,"l","Dispersion gauche (m)",c.l)}${fld(i,"r","Dispersion droite (m)",c.r)}${fld(i,"s","Court (m)",c.s)}${fld(i,"g","Long (m)",c.g)}</div>
    <div class="grid2">${fld(i,"a","Angle de chute (°)",c.a)}<button class="btn" data-delclub="${i}" style="align-self:end">Retirer du sac</button></div></div></details>`).join("");
}
let bagT=null;
function saveBag(){bag.updated=Date.now();ls.set("gp2-bag",bag);clearTimeout(bagT);bagT=setTimeout(()=>write("lists/bag/main",()=>bag),700);render()}

/* ---------- sauvegarde ---------- */
const timers={};
function write(){$("save").textContent="Enregistré sur cet appareil."}   // pas de serveur : tout vit dans le navigateur (voir Exporter / Importer)
function persist(r){
  const key=pk();
  plans[key]={pts:plan.pts.map(p=>({la:+p.la.toFixed(7),lo:+p.lo.toFixed(7),c:p.c||null})),reps:plan.reps.map(p=>({la:+p.la.toFixed(7),lo:+p.lo.toFixed(7),t:p.t||""})),note:plan.note||"",updated:Date.now()};
  ls.set("gp2-plans",plans);
  if(r!==false)render();
  clearTimeout(timers[key]);timers[key]=setTimeout(()=>write(key,()=>plans[key]),700);
}

/* ---------- événements ---------- */
let clickT=null;   // petit délai : un double-tap (zoom) ne doit pas poser de point
map.on("click",e=>{
  const p={la:e.latlng.lat,lo:e.latlng.lng};clearTimeout(clickT);
  clickT=setTimeout(()=>{if(st.mode==="rep")plan.reps.push({...p,t:""});else if(st.dir==="rev")plan.pts.unshift({...p,c:null});else plan.pts.push({...p,c:null});persist()},240);
});
map.on("dblclick zoomstart",()=>clearTimeout(clickT));
$("undo").onclick=()=>{if(!plan.pts.length)return;if(st.dir==="rev")plan.pts.shift();else plan.pts.pop();persist()};
$("clear").onclick=()=>{const b=$("clear");if(!plan.pts.length&&!plan.reps.length)return;if(b.dataset.arm){delete b.dataset.arm;b.textContent="Tout effacer";plan.pts=[];plan.reps=[];persist()}else{b.dataset.arm=1;b.textContent="Confirmer l'effacement";setTimeout(()=>{delete b.dataset.arm;b.textContent="Tout effacer"},3000)}};
$("osm").onclick=()=>{const o=osmHole();if(!o)return;plan.pts=o.pts.map(p=>({la:p[0],lo:p[1],c:null}));persist();frame()};
$("note").oninput=e=>{plan.note=e.target.value;persist(false)};
$("holes").onclick=e=>{const b=e.target.closest("button");if(b){st.hole=b.dataset.h;openHole()}};
$("course").onchange=e=>{st.course=e.target.value;st.hole=null;showCourse()};
document.querySelector(".mode").onclick=e=>{const b=e.target.closest("button");if(b){st.mode=b.dataset.m;if(st.mode!=="rep")st.dir=st.mode;savePref();render()}};
$("lSlope").onclick=()=>{st.slope=!st.slope;savePref();render()};
$("lRelief").onclick=()=>{st.relief=!st.relief;savePref();render()};
$("lArcs").onclick=()=>{st.arcs=!st.arcs;savePref();render()};
$("lDisp").onclick=()=>{st.disp=!st.disp;savePref();render()};
$("shots").onchange=e=>{const s=e.target.dataset.seg;if(s!=null){plan.pts[+s].c=e.target.value||null;persist()}};
$("reps").oninput=e=>{const i=e.target.dataset.rep;if(i!=null){plan.reps[+i].t=e.target.value;persist(false)}};
$("reps").onclick=e=>{const i=e.target.dataset.delrep;if(i!=null){plan.reps.splice(+i,1);persist()}};
document.querySelector(".tabs").onclick=e=>{const b=e.target.closest("button");if(b)setTab(b.dataset.t)};
function setTab(t){st.tab=t;savePref();for(const k of["trou","sac","carnet"]){$("t-"+k).hidden=k!==t}document.querySelectorAll(".tabs button").forEach(b=>b.setAttribute("aria-selected",b.dataset.t===t));if(t==="sac")renderBag();if(t==="carnet")renderBook()}
$("clubs").oninput=e=>{const i=e.target.dataset.c,k=e.target.dataset.k;if(i==null)return;const c=bag.clubs[+i];
  if(k==="n")c.n=e.target.value;else{c[k]=e.target.value===""?0:+e.target.value;if(k==="d")delete c.e}
  const det=e.target.closest("details");det.querySelector(".n").textContent=c.n;det.querySelector(".dd").textContent=(+c.d||"–")+" m";det.querySelector(".ds").textContent=sumTxt(c);const es=det.querySelector(".est");if(es&&!c.e)es.remove();
  saveBag()};
$("clubs").onclick=e=>{const i=e.target.dataset.delclub;if(i!=null){bag.clubs.splice(+i,1);renderBag();saveBag()}};
$("addClub").onclick=()=>{bag.clubs.push({id:"c"+Date.now().toString(36),n:"Nouveau club",d:0,a:45,l:0,r:0,s:0,g:0});bag.clubs.sort((a,b)=>(+b.d||0)-(+a.d||0));renderBag();saveBag();const d=[...document.querySelectorAll("details.club")].pop();if(d){d.open=true;d.scrollIntoView({block:"center"})}};
$("adj").oninput=e=>{bag.adj=+e.target.value||0;saveBag()};
$("hand").onchange=e=>{bag.hand=e.target.value;saveBag()};
async function copy(btn,text,label){try{await navigator.clipboard.writeText(text);btn.textContent="Copié"}catch(e){btn.textContent="Copie refusée"}setTimeout(()=>btn.textContent=label,1800)}
$("copy").onclick=()=>{const r=planText(pk(),st.hole);copy($("copy"),r?[C.name+" – "+r.title,...r.lines,...r.reps,r.note].filter(Boolean).join("\n"):"","Copier le plan")};
$("copyAll").onclick=()=>copy($("copyAll"),C.name+"\n\n"+bookText(),"Copier tout le carnet");
new ResizeObserver(()=>map.invalidateSize()).observe($("map"));
let lastW=0;const ro=new ResizeObserver(()=>{const w=$("shots").clientWidth;if(w&&w!==lastW){lastW=w;render()}});ro.observe($("shots"));

/* ---------- démarrage ---------- */
fetch("courses.json").then(r=>r.json()).then(cs=>{
  COURSES=cs.sort((a,b)=>a.name.localeCompare(b.name));
  $("course").innerHTML=COURSES.map(c=>`<option value="${esc(c.key)}">${esc(c.name)}</option>`).join("");
  setTab(st.tab||"trou");showCourse();
}).catch(()=>{$("hint").textContent="Impossible de charger la liste des parcours."});

/* ---------- hors ligne ----------
   sw.js met en cache l'application et tout fichier de parcours déjà vu.
   « Télécharger » récupère d'un coup tous les fichiers du parcours (liste dans c/<clé>/files.json). */
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
const CACHE="parcours-v1";
async function offState(){
  const b=$("offB"),t=$("offS");if(!C||!("caches" in window)){t.textContent="Hors ligne indisponible sur ce navigateur.";b.hidden=true;return}
  const key=C.key;
  try{
    const man=await(await fetch(`c/${key}/files.json`)).json(),cache=await caches.open(CACHE);
    let n=0;for(const f of man.files)if(await cache.match(f))n++;
    if(C.key!==key)return;
    const mo=(man.bytes/1e6).toFixed(0);
    if(n>=man.files.length){t.textContent=`Hors ligne : ${C.name} est sur cet appareil (${mo} Mo).`;b.textContent="Supprimer";b.dataset.a="del"}
    else{t.textContent=n?`Hors ligne : ${C.name} partiellement en cache.`:`Hors ligne : ${C.name} non téléchargé.`;b.textContent=`Télécharger (${mo} Mo)`;b.dataset.a="get"}
    b.hidden=false;
  }catch(e){t.textContent=navigator.onLine?"Hors ligne : état inconnu.":"Tu es hors ligne.";b.hidden=true}
}
$("offB").onclick=async()=>{
  const b=$("offB"),t=$("offS"),key=C.key,name=C.name;b.disabled=true;
  try{
    const man=await(await fetch(`c/${key}/files.json`)).json(),cache=await caches.open(CACHE);
    if(b.dataset.a==="del"){for(const f of man.files)await cache.delete(f)}
    else{
      navigator.storage?.persist?.();
      let done=0;const q=man.files.slice();
      const worker=async()=>{while(q.length){const f=q.shift();if(!(await cache.match(f))){const r=await fetch(f,{cache:"no-store"});if(!r.ok)throw new Error(f);await cache.put(f,r)}done++;t.textContent=`Téléchargement de ${name} : ${Math.round(done/man.files.length*100)} %`}};
      await Promise.all([worker(),worker(),worker(),worker()]);
    }
  }catch(e){t.textContent="Téléchargement interrompu. Réessaie avec du réseau."}
  b.disabled=false;if(C.key===key)offState();
};
addEventListener("online",offState);addEventListener("offline",offState);

/* ---------- position GPS ---------- */
let gpsId=null,gpsM=null,gpsC=null,gpsP=null,gpsErr=false;
function gpsInfo(){
  const el=$("gpsInfo");if(!gpsP){if(!gpsErr)el.hidden=true;return}
  const P=plan.pts,here=[gpsP.lat,gpsP.lon];let h="";
  if(P.length>1){
    const g=ll(P[P.length-1]),d=dist(here,g),za=elev(...here),zb=elev(...g),r=pickClub(d,za!=null&&zb!=null?zb-za:null,null);
    h=`Tu es à <b>${Math.round(d)} m</b> du green`+(r.pl!=null&&Math.abs(r.pl-d)>=1?` · joue ≈ ${Math.round(r.pl)} m`:"")+(r.club&&d<=Math.max(...usable().map(c=>c.d))*adjF()+15?` · ${esc(r.club.n)}`:"");
  }else h="Position trouvée. Trace le trou pour avoir ta distance au green.";
  el.innerHTML=h+` <span class="lie">(précision ± ${Math.round(gpsP.acc)} m)</span>`;el.hidden=false;
}
function gpsStop(msg){if(gpsId!=null)navigator.geolocation.clearWatch(gpsId);gpsId=null;gpsP=null;if(gpsM){gpsM.remove();gpsC.remove();gpsM=gpsC=null}$("lGps").setAttribute("aria-pressed","false");gpsErr=!!msg;const el=$("gpsInfo");if(msg){el.textContent=msg;el.hidden=false}else el.hidden=true}
$("lGps").onclick=()=>{
  if(gpsId!=null)return gpsStop();
  if(!navigator.geolocation)return gpsStop("La position n'est pas disponible sur ce navigateur.");
  $("lGps").setAttribute("aria-pressed","true");gpsErr=false;let first=true;
  gpsId=navigator.geolocation.watchPosition(p=>{
    gpsP={lat:p.coords.latitude,lon:p.coords.longitude,acc:p.coords.accuracy};const q=[gpsP.lat,gpsP.lon];
    if(!gpsM){gpsC=L.circle(q,{radius:gpsP.acc,color:"#2f7cf6",weight:1,fillOpacity:.12,interactive:false}).addTo(map);gpsM=L.marker(q,{interactive:false,zIndexOffset:1000,icon:L.divIcon({className:"",html:'<div class="gpsdot"></div>',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map)}
    else{gpsM.setLatLng(q);gpsC.setLatLng(q).setRadius(gpsP.acc)}
    if(first){first=false;const b=C.bounds;if(q[0]>b.s&&q[0]<b.n&&q[1]>b.w&&q[1]<b.e)map.panTo(q)}
    gpsInfo();
  },e=>gpsStop(e.code===1?"Position refusée : autorise la localisation pour ce site dans les réglages.":"Position introuvable pour l'instant."),{enableHighAccuracy:true,maximumAge:2000,timeout:20000});
};

/* ---------- export / import des données ---------- */
$("exp").onclick=()=>{
  const blob=new Blob([JSON.stringify({app:"plan-de-parcours",version:1,exported:new Date().toISOString(),bag,plans},null,1)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="plan-de-parcours-donnees.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
$("impB").onclick=()=>$("imp").click();
$("imp").onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const d=JSON.parse(await f.text());if(d.app!=="plan-de-parcours"||typeof d.plans!=="object")throw 0;
    let n=0;for(const k in d.plans){const v=d.plans[k],l=plans[k];if(!l||(v.updated||0)>(l.updated||0)){plans[k]=v;n++}}
    if(d.bag&&Array.isArray(d.bag.clubs)&&(d.bag.updated||0)>=(bag.updated||0))bag=d.bag;
    ls.set("gp2-plans",plans);ls.set("gp2-bag",bag);renderBag();openHole(true);
    $("impS").textContent=`Import terminé : ${n} trou${n>1?"s":""} ajouté${n>1?"s":""} ou mis à jour.`;
  }catch(err){$("impS").textContent="Ce fichier n'est pas un export de Plan de parcours."}
  e.target.value="";
};
}
