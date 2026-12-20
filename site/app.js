{
/* Plan de parcours — web app autonome (aucun serveur) : carte, relief, sac, plans par trou, hors ligne, GPS.
   Données par parcours : courses.json + c/<clé>/{dem.txt, osm.json, t/z/x/y.jpg} (générées par add_course.py). */
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const ls={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const clone=o=>JSON.parse(JSON.stringify(o));

/* ---------- sac par défaut ---------- */
// e:1 = distance estimée (à confirmer). Dispersions : point de départ, à ajuster.
// d = distance totale (vol + roule), cy = vol seul (« carry »). ro = roule estimée, retirée du total pour obtenir le vol par défaut.
const mk=(id,n,d,a,ro,w,e)=>({id,n,d,cy:d-ro,a,l:Math.round(d*(w?.08:.06)),r:Math.round(d*(w?.12:.09)),s:Math.round(d*.07),g:Math.round(d*.045),...(e?{e:1}:{})});
const BAG0={adj:0,hand:"R",updated:0,clubs:[
  {...mk("dr","Driver",240,35,18,1),l:20,r:35},mk("5w","Bois 5",200,37,12,1),mk("4h","Hybride 4",187,38,8,1),
  mk("5i","Fer 5",175,39,6),mk("6i","Fer 6",162,40,5,0,1),mk("7i","Fer 7",150,42,5),mk("8i","Fer 8",140,44,4),mk("9i","Fer 9",130,46,4),
  mk("pw","PW",118,48,3,0,1),mk("gw","GW 48°",106,50,3,0,1),mk("52","52°",94,51,2,0,1),mk("56","56°",80,52,2,0,1)]};
// vol d'un club : la valeur saisie, sinon une estimation (plus le club est long, plus la balle roule)
const cyOf=c=>+c.cy>0?+c.cy:Math.round(c.d*(c.d>=220?.92:c.d>=180?.95:c.d>=120?.97:.98));

let COURSES=[],C=null,dem=null,feat=null;
let st=Object.assign({course:null,hole:null,tab:"trou",mode:"fwd",dir:"fwd",tool:"green",bases:{},slope:false,arcs:false,disp:true},ls.get("gp2-pref")||{});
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
/* Contours du parcours = OpenStreetMap + tracés faits à la main (mode Dessiner).
   Les tracés vivent dans le navigateur (clé gp2-draw) ; traces.json, à la racine du site, en est la copie partagée. */
const KINDS=["fairway","tree","water","bunker","green","tee"];
const KCOL={fairway:"#9be36f",tree:"#1f5a2c",water:"#58b0ff",bunker:"#ffe9a3",green:"#35e08a",tee:"#ffffff",hole:"#f5c400"};
const KLAB={move:"Déplacer",green:"Green",fairway:"Fairway",bunker:"Bunker",water:"Eau",tee:"Départ",tree:"Arbres",hole:"Ligne du trou",erase:"Gomme"};
const bbOf=c=>{let a=90,b=180,e=-90,g=-180;for(const p of c){a=Math.min(a,p[0]);b=Math.min(b,p[1]);e=Math.max(e,p[0]);g=Math.max(g,p[1])}return[a,b,e,g]};
let osmRaw=null,TRACES=null,draw=null,undo=[];
/* Un contour OpenStreetMap n'a pas d'identifiant chez nous : on le reconnaît à son type, son premier point et son nombre de points.
   Si le contour est corrigé dans OpenStreetMap, la clé change et il réapparaît, ce qui est le comportement voulu. */
const okey=(k,c)=>k+":"+c[0][0].toFixed(6)+","+c[0][1].toFixed(6)+":"+c.length;
function rebuildFeat(){
  const f={holes:{},hidden:[],pins:(osmRaw&&osmRaw.pins)||[]};for(const k of KINDS)f[k]=[];
  const hid=new Set((draw&&draw.hide)||[]);
  if(osmRaw){for(const k of KINDS)for(const c of osmRaw[k]||[]){const key=okey(k,c);if(hid.has(key))f.hidden.push({k,c,key});else f[k].push({c,bb:bbOf(c),src:"osm",key})}for(const h in osmRaw.holes||{})f.holes[h]={...osmRaw.holes[h]}}
  if(draw){for(const k of KINDS)for(const t of draw[k]||[])f[k].push({c:t.c,bb:bbOf(t.c),src:"me",id:t.id});for(const h in draw.holes||{})f.holes[h]={...(f.holes[h]||{}),pts:draw.holes[h].pts,src:"me"}}
  feat=f;baseBuilt=false;if(map.hasLayer(baseGrp))applyBase();
}
const drawAll=()=>ls.get("gp2-draw")||{};
function initDraw(){
  const all=drawAll(),dev=all[C.key],r=TRACES&&TRACES.courses&&TRACES.courses[C.key];
  // la copie du dépôt remplace celle de l'appareil seulement si elle est plus récente et qu'il n'y a rien de non exporté ici
  if(r&&(!dev||(!dev.dirty&&(r.updated||0)>(dev.base||0)))){draw={...clone(r),base:r.updated||0,dirty:false};all[C.key]=draw;ls.set("gp2-draw",all)}
  else draw=dev||{updated:0,base:0,dirty:false};
  if(r&&draw.dirty&&(r.updated||0)>=(draw.updated||0)){draw.dirty=false;draw.base=r.updated}
  for(const k of KINDS)draw[k]=draw[k]||[];draw.holes=draw.holes||{};draw.hide=draw.hide||[];undo=[];
}
function saveDraw(){const was=isDrawn(C);draw.updated=Date.now();draw.dirty=true;const all=drawAll();all[C.key]=draw;ls.set("gp2-draw",all);rebuildFeat();if(isDrawn(C)!==was)fillCourses();render()}
const TR=fetch("traces.json").then(r=>r.ok?r.json():null).catch(()=>null);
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
map.createPane("base").style.zIndex=250;map.createPane("relief").style.zIndex=260;
const baseCv=L.canvas({pane:"base"}),baseGrp=L.layerGroup();
let tiles=null,line=null,osmLine=null,grp=L.layerGroup().addTo(map),arcGrp=L.layerGroup().addTo(map);
/* Un parcours est « dessiné » quand presque tous ses greens ont un contour (OpenStreetMap ou tracés) : on peut alors l'afficher en carte plutôt qu'en photo. */
const nHoles=c=>c.groups.reduce((a,g)=>a+g.ids.length,0);
const nGreens=c=>{const d=drawAll()[c.key]||(TRACES&&TRACES.courses&&TRACES.courses[c.key])||{};return((c.osm&&c.osm.green)||0)-(d.hide||[]).filter(k=>k.startsWith("green:")).length+(d.green||[]).length};
const isDrawn=c=>nGreens(c)>=.8*nHoles(c);
/* Part de photo dans le fond de carte : 0 = dessin seul, 1 = photo seule, entre les deux la photo se voit à travers le dessin.
   Un réglage par parcours, plus un réglage à part pour le mode Dessiner (on y veut la photo bien visible pour décalquer).
   st.bases est l'ancien réglage tout ou rien, relu pour ne pas perdre le choix déjà fait. */
const mixOf=()=>{if(!C)return 1;if(st.mode==="draw")return st.dmix==null?1:st.dmix;const m=st.mix&&st.mix[C.key];if(m!=null)return m;const b=st.bases&&st.bases[C.key];return b?(b==="photo"?1:0):isDrawn(C)?0:1};
const setMix=v=>{if(st.mode==="draw")st.dmix=v;else{st.mix=st.mix||{};st.mix[C.key]=v}};
const BSTY={tree:{fillColor:"#7fa56a",fillOpacity:.85,stroke:false},fairway:{fillColor:"#b7d98f",fillOpacity:1,stroke:false},water:{fillColor:"#a9d3ee",fillOpacity:1,color:"#5c9cc8",weight:1},
  bunker:{fillColor:"#f5e9c4",fillOpacity:1,color:"#b9a468",weight:1},green:{fillColor:"#8fd08a",fillOpacity:1,color:"#3f8f4a",weight:1.2},tee:{fillColor:"#6fa862",fillOpacity:1,color:"#3f7a3a",weight:1}};
let inkBase=false,baseBuilt=false;
function applyBase(force){
  const m=mixOf();if(force)baseBuilt=false;
  if(m<1){
    if(!baseBuilt){
      baseGrp.clearLayers();baseBuilt=true;
      L.rectangle([[C.bounds.s,C.bounds.w],[C.bounds.n,C.bounds.e]],{renderer:baseCv,stroke:false,fillColor:"#dfe9c8",fillOpacity:1,interactive:false}).addTo(baseGrp);
      if(feat)for(const k of KINDS)for(const f of feat[k])L.polygon(f.c,{renderer:baseCv,interactive:false,smoothFactor:.5,...BSTY[k]}).addTo(baseGrp);
    }
    if(!map.hasLayer(baseGrp))baseGrp.addTo(map);
  }else if(map.hasLayer(baseGrp))baseGrp.remove();
  // la photo n'est chargée que si on la voit : en dessin seul, aucune tuile n'est demandée
  if(tiles){if(m>0){if(!map.hasLayer(tiles))tiles.addTo(map)}else if(map.hasLayer(tiles))tiles.remove()}
  map.getPane("base").style.opacity=1-m;
  // courbes et flèches passent en encre sombre dès que le dessin domine, en clair sur la photo
  const ink=m<.5;if(ink!==inkBase||force){inkBase=ink;reliefLayer.redraw();slopeLayer.redraw()}
  const pc=Math.round(m*100);
  $("lBase").setAttribute("aria-pressed",m>0);$("lBase").textContent=m>0&&m<1?`Photo ${pc} %`:"Photo";
  $("lMix").value=pc;$("lMix").setAttribute("aria-valuetext",pc+" % de photo");
}
/* Pentes : flèches fines dans le sens de la descente. Rien sous 2 %, puis de plus en plus longues et nettes ; ambre au-delà de 10 %.
   Volontairement discret : une seule couleur, pas de contour, pour ne pas masquer le terrain. */
const Slope=L.GridLayer.extend({createTile(co){
  const cv=document.createElement("canvas"),sz=this.getTileSize();cv.width=sz.x;cv.height=sz.y;
  if(!dem)return cv;
  const g=cv.getContext("2d"),nw=co.scaleBy(sz),step=44,ink=inkBase;
  const mpp=40075016.686*Math.cos(map.getCenter().lat*RAD)/Math.pow(2,co.z+8),h=Math.max(dem.step||2,mpp*step*.4);
  g.lineCap="round";g.lineJoin="round";g.lineWidth=1.6;if(!ink){g.shadowColor="rgba(0,0,0,.5)";g.shadowBlur=2}
  for(let y=step/2;y<sz.y;y+=step)for(let x=step/2;x<sz.x;x+=step){
    const q=map.unproject(nw.add([x,y]),co.z),gr=grad([q.lat,q.lng],h);if(!gr)continue;
    const sl=Math.hypot(gr[0],gr[1])*100;if(sl<2)continue;
    const len=Math.min(15,5+sl),vx=-gr[0]/(sl/100),vy=gr[1]/(sl/100),x2=x+vx*len*.6,y2=y+vy*len*.6,x1=x-vx*len*.4,y1=y-vy*len*.4;
    g.strokeStyle=`rgba(${sl>=10?(ink?"176,90,0":"255,200,110"):(ink?"34,48,31":"255,255,255")},${Math.min(.85,.3+sl*.06).toFixed(2)})`;
    g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.moveTo(x2-vx*4-vy*3,y2-vy*4+vx*3);g.lineTo(x2,y2);g.lineTo(x2-vx*4+vy*3,y2-vy*4-vx*3);g.stroke();
  }
  return cv;
}});
const slopeLayer=new Slope({tileSize:264,updateWhenZooming:false,minZoom:15,zIndex:6,pane:"relief"});
/* Relief : courbes de niveau fines (tracées en vectoriel, donc nettes) sur un ombrage très léger.
   Courbes tous les mètres de près, 2 puis 5 m en dézoomant ; une sur cinq est un peu plus marquée. */
const Relief=L.GridLayer.extend({createTile(co){
  const sz=this.getTileSize().x,cv=document.createElement("canvas");cv.width=cv.height=sz;
  if(!dem)return cv;
  const c=8,n=sz/c+1,m=n+2,nw=co.scaleBy(L.point(sz,sz)),lat=new Float64Array(m),lon=new Float64Array(m);
  for(let i=0;i<m;i++){const q=map.unproject(nw.add([(i-1)*c,(i-1)*c]),co.z);lat[i]=q.lat;lon[i]=q.lng}
  const z=new Float32Array(m*m);for(let y=0;y<m;y++)for(let x=0;x<m;x++){const e=elev(lat[y],lon[x]);z[y*m+x]=e==null?NaN:e}
  const g=cv.getContext("2d"),ink=inkBase,cell=40075016.686*Math.cos(lat[m>>1]*RAD)/Math.pow(2,co.z+8)*c,iv=co.z>=18?1:co.z>=17?2:5;
  // ombrage : calculé sur la grille puis étiré en douceur, lumière du nord-ouest, relief exagéré ×3
  const tmp=document.createElement("canvas");tmp.width=tmp.height=n;const im=new ImageData(n,n),d=im.data;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const o=(y+1)*m+x+1,e=z[o+1],w=z[o-1],no=z[o-m],so=z[o+m],p=(y*n+x)*4;if(e!==e||w!==w||no!==no||so!==so)continue;
    const gx=(e-w)/(2*cell)*3,gy=(no-so)/(2*cell)*3,v=(gx*.5-gy*.5+.7071)/Math.sqrt(gx*gx+gy*gy+1)-.7071;
    if(v<0){d[p+3]=Math.min(ink?32:70,-v*(ink?150:230))}else{d[p]=d[p+1]=d[p+2]=255;d[p+3]=Math.min(ink?60:45,v*190)}
  }
  tmp.getContext("2d").putImageData(im,0,0);g.imageSmoothingEnabled=true;g.drawImage(tmp,-c/2,-c/2,n*c,n*c);
  const pn=new Path2D(),pi=new Path2D();
  for(let j=0;j<n-1;j++)for(let i=0;i<n-1;i++){
    const a=z[(j+1)*m+i+1],b=z[(j+1)*m+i+2],cc=z[(j+2)*m+i+2],dd=z[(j+2)*m+i+1];if(a!==a||b!==b||cc!==cc||dd!==dd)continue;
    const lo=Math.min(a,b,cc,dd),hi=Math.max(a,b,cc,dd);
    for(let L_=Math.ceil(lo/iv)*iv;L_<hi;L_+=iv){
      const pt=[],E=(z1,z2,i1,j1,i2,j2)=>{if((z1<L_)!==(z2<L_)){const t=(L_-z1)/(z2-z1);pt.push((i1+(i2-i1)*t)*c,(j1+(j2-j1)*t)*c)}};
      E(a,b,i,j,i+1,j);E(b,cc,i+1,j,i+1,j+1);E(cc,dd,i+1,j+1,i,j+1);E(dd,a,i,j+1,i,j);
      const P=Math.round(L_/iv)%5===0?pi:pn;for(let q=0;q+3<pt.length;q+=4){P.moveTo(pt[q],pt[q+1]);P.lineTo(pt[q+2],pt[q+3])}
    }
  }
  g.lineCap="round";g.strokeStyle=ink?"rgba(122,90,42,.45)":"rgba(255,255,255,.4)";g.lineWidth=1;g.stroke(pn);
  g.strokeStyle=ink?"rgba(122,90,42,.75)":"rgba(255,255,255,.7)";g.lineWidth=1.4;g.stroke(pi);
  return cv;
}});
const reliefLayer=new Relief({tileSize:256,updateWhenZooming:false,minZoom:15,zIndex:5,pane:"relief"});

async function showCourse(){
  C=COURSES.find(c=>c.key===st.course)||COURSES[0];st.course=C.key;
  const ids=C.groups.flatMap(g=>g.ids);if(!ids.includes(st.hole))st.hole=ids[0];
  const b=[[C.bounds.s,C.bounds.w],[C.bounds.n,C.bounds.e]];
  if(tiles)tiles.remove();baseBuilt=false;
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
  osmRaw=null;draw=null;
  Promise.all([fetch(`c/${key}/osm.json`).then(r=>r.json()).catch(()=>null),TR]).then(([o,t])=>{if(C.key!==key)return;osmRaw=o;TRACES=t;initDraw();rebuildFeat();openHole(true)});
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
  if(st.mode==="draw"&&feat){
    for(const k of KINDS)for(const f of feat[k]){
      const mine=f.src==="me",pg=L.polygon(f.c,{color:KCOL[k],weight:mine?2.5:1.5,dashArray:mine?null:"4 4",fillColor:KCOL[k],fillOpacity:mine?.3:.12,interactive:true}).addTo(grp);
      if(mine)pg.on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"){const a=draw[k],x=a.findIndex(t=>t.id===f.id);if(x>=0){undo.push({op:"del",k,t:a[x]});a.splice(x,1);saveDraw()}}});
      else pg.on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"&&draw){draw.hide.push(f.key);undo.push({op:"hide",key:f.key});saveDraw()}});
    }
    // contours OpenStreetMap masqués : gardés en gris pour pouvoir les remettre d'un coup de gomme
    for(const h of feat.hidden)L.polygon(h.c,{color:"#d0d0d0",weight:1.5,dashArray:"2 6",fillColor:"#fff",fillOpacity:.05,interactive:true}).addTo(grp)
      .on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"&&draw){draw.hide=draw.hide.filter(x=>x!==h.key);undo.push({op:"show",key:h.key});saveDraw()}});
    const hl=draw&&draw.holes[st.hole];
    if(hl){const pl=L.polyline(hl.pts,{color:KCOL.hole,weight:4,opacity:.9}).addTo(grp);pl.on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"){undo.push({op:"hole",h:st.hole,prev:hl});delete draw.holes[st.hole];saveDraw()}})}
  }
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
  return`<div class="clubrow"><select data-seg="${s.i}" aria-label="Club pour ce coup"><option value="">Auto : ${esc(s.auto?s.club.n:pickClub(s.d,s.dh,null).club.n)}</option>${usable().map(c=>`<option value="${esc(c.id)}"${!s.auto&&c.id===s.club.id?" selected":""}>${esc(c.n)} · ${Math.round(c.d*adjF())} m (vol ${Math.round(cyOf(c)*adjF())})</option>`).join("")}</select><em class="${far?"warn":""}">${far?"hors de portée, "+txt:txt}</em></div>`;
}
function scanTxt(s){
  const out=[],cy=s.club?cyOf(s.club)*adjF():null,[dx,dy]=local(s.a,s.b),za=elev(...s.a);
  for(const v of lineScan(s)){
    if(v.kind==="green"){if(v.to>=s.d-35)out.push(`Green : entrée à <b>${v.from} m</b>, fond à <b>${Math.min(v.to,Math.round(s.d+35))} m</b>`)}
    else if(v.from<=s.d+12){
      const nom=v.kind==="water"?"Eau":"Bunker";
      if(v.to<s.d-2){
        // vol nécessaire pour passer : la sortie de l'obstacle, corrigée du dénivelé à cet endroit
        const zx=elev(...offs(s.a,dx/s.d*v.to,dy/s.d*v.to)),need=v.to+(za!=null&&zx!=null&&s.club?(zx-za)*kOf(s.club):0),m=cy==null?null:cy-need;
        out.push(`${nom} sur la ligne de ${v.from} à ${v.to} m : <b>porter ${Math.round(need)} m</b>`+(m==null?"":m>=8?` · ça passe (vol ${Math.round(cy)} m)`:m>=0?` · <span class="warn">juste, ${Math.round(m)} m de marge (vol ${Math.round(cy)} m)</span>`:` · <span class="warn">ton vol de ${Math.round(cy)} m ne passe pas</span>`));
      }else out.push(`<span class="warn">${nom} à ${v.from} m, au niveau de ta cible</span>`);
    }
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
  $("hint").hidden=st.mode==="draw"?false:n>=2&&st.mode!=="rep";
  $("hint").textContent=st.mode==="draw"?(st.tool==="erase"?"Touche un tracé pour l'effacer. Un contour OpenStreetMap (pointillés) est masqué : retouche-le pour le remettre.":st.tool==="move"?"Déplace et zoome la carte, puis reprends un outil.":st.tool==="hole"?"Trace la ligne de jeu du trou, du départ jusqu'au green.":`Fais le tour ${({green:"du green",fairway:"du fairway",bunker:"du bunker",water:"de l'eau",tee:"du départ",tree:"du massif d'arbres"})[st.tool]} d'un seul trait${penSeen?" au stylet. Les doigts bougent la carte.":"."}`):st.mode==="rep"?"Touche un obstacle ou un point de repère : tu auras sa distance depuis le départ et jusqu'au green.":st.dir==="rev"?(n?"Touche l'endroit d'où tu veux jouer ce coup. Active « Arcs clubs » pour voir d'où chaque club atteint la cible.":"Touche le green, puis remonte vers le départ."):(n?"Touche ta zone de chute, puis le green. Les points se déplacent au doigt.":"Touche la carte pour poser le départ, puis tes zones de chute, puis le green.");
  const w=$("shots").clientWidth||340;let html="",tot=0,totPl=0;
  for(const s of S){
    tot+=s.d;totPl+=s.pl??s.d;
    const from=nameOf(s.i-1,n),to=nameOf(s.i,n),haz=st.disp?dispHaz(s,dispPoly(s)):[],sc=scanTxt(s);
    html+=`<div class="shot"><div class="row"><span class="t">${from} → ${to}</span><span class="d">${Math.round(s.d)} m</span></div>
      <div class="row"><span class="pl">${s.pl==null?(C.dem?"relief…":"dénivelé indisponible"):"Joue ≈ "+Math.round(s.pl)+" m"} <em>${s.dh==null?"":"dénivelé "}${fmtDh(s.dh)}</em></span></div>
      ${clubLine(s)}
      ${s.club?`<div class="info">Vol ≈ ${Math.round(cyOf(s.club)*adjF())} m, puis ≈ ${Math.max(0,Math.round((s.club.d-cyOf(s.club))*adjF()))} m de roule.</div>`:""}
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
  $("drawbar").hidden=st.mode!=="draw";
  if(st.mode==="draw"){
    document.querySelectorAll("#tools button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.t===st.tool));
    const nb=draw?KINDS.reduce((a,k)=>a+draw[k].length,0)+Object.keys(draw.holes).length+draw.hide.length:0;
    $("dInfo").textContent=!draw?"":nb?`${nb} tracé${nb>1?"s":""} sur ${C.name}${draw.dirty?", pas encore exporté"+(nb>1?"s":""):""}`:"Aucun tracé sur ce parcours.";
  }
  syncDrag();
  $("lSlope").setAttribute("aria-pressed",st.slope);$("lRelief").setAttribute("aria-pressed",!!st.relief);
  applyBase();
  {const on=st.relief||inkBase;if(on&&!map.hasLayer(reliefLayer))reliefLayer.addTo(map);if(!on&&map.hasLayer(reliefLayer))reliefLayer.remove();$("lRelief").setAttribute("aria-pressed",on);$("lRelief").disabled=inkBase}$("lArcs").setAttribute("aria-pressed",st.arcs);$("lDisp").setAttribute("aria-pressed",st.disp);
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
/* ---------- carnet de parcours : dessin vectoriel d'un trou ----------
   Le trou est tourné pour que le green soit en haut. Tout est calculé en mètres dans ce repère, puis mis à l'échelle. */
function holeLine(h){
  const p=plans[C.key+"_"+h];if(p&&p.pts&&p.pts.length>1)return{pts:p.pts.map(ll),plan:p};
  const o=feat&&feat.holes[h];return o&&o.pts&&o.pts.length>1?{pts:o.pts,plan:null,par:o.par}:null;
}
function smooth(q,closed){   // courbe lisse passant par les points (Catmull-Rom -> Bézier)
  const n=q.length;if(n<3)return"M"+q.map(p=>p[0].toFixed(1)+" "+p[1].toFixed(1)).join("L")+(closed?"Z":"");
  const at=i=>closed?q[(i+n)%n]:q[Math.max(0,Math.min(n-1,i))];let d=`M${q[0][0].toFixed(1)} ${q[0][1].toFixed(1)}`;
  for(let i=0;i<(closed?n:n-1);i++){const a=at(i-1),b=at(i),c=at(i+1),e=at(i+2);d+=`C${(b[0]+(c[0]-a[0])/6).toFixed(1)} ${(b[1]+(c[1]-a[1])/6).toFixed(1)} ${(c[0]-(e[0]-b[0])/6).toFixed(1)} ${(c[1]-(e[1]-b[1])/6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`}
  return d+(closed?"Z":"");
}
function contours(z,nx,ny,iv,px){   // courbes de niveau par « marching squares » ; renvoie deux chemins : normales et maîtresses (une sur cinq)
  let dn="",di="";
  for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
    const a=z[j*nx+i],b=z[j*nx+i+1],c=z[(j+1)*nx+i+1],d=z[(j+1)*nx+i];if(a!==a||b!==b||c!==c||d!==d)continue;
    const lo=Math.min(a,b,c,d),hi=Math.max(a,b,c,d);
    for(let L_=Math.ceil(lo/iv)*iv;L_<hi;L_+=iv){
      const pt=[],E=(z1,z2,i1,j1,i2,j2)=>{if((z1<L_)!==(z2<L_)){const t=(L_-z1)/(z2-z1);pt.push(px(i1+(i2-i1)*t,j1+(j2-j1)*t))}};
      E(a,b,i,j,i+1,j);E(b,c,i+1,j,i+1,j+1);E(c,d,i+1,j+1,i,j+1);E(d,a,i,j+1,i,j);
      for(let q=0;q+1<pt.length;q+=2){const t=`M${pt[q][0].toFixed(1)} ${pt[q][1].toFixed(1)}L${pt[q+1][0].toFixed(1)} ${pt[q+1][1].toFixed(1)}`;if(Math.abs(L_/(iv*5)-Math.round(L_/(iv*5)))<1e-6)di+=t;else dn+=t}
    }
  }
  return{n:dn,i:di};
}
const INK="#22301f";
function frameOf(P){   // repère du trou : origine au départ, axe Y vers le green
  const o=P[0],[gx,gy]=local(o,P[P.length-1]),th=Math.atan2(gx,gy),ct=Math.cos(th),sn=Math.sin(th);
  return{o,th,ct,sn,R:p=>{const[x,y]=local(o,p);return[x*ct-y*sn,x*sn+y*ct]},U:(x,y)=>offs(o,x*ct+y*sn,-x*sn+y*ct)};
}
function sceneSvg(F,x0,x1,y0,y1,W,cell,iv,extra,label){
  const k=W/(x1-x0),H=Math.round((y1-y0)*k),X=x=>(x-x0)*k,Y=y=>(y1-y)*k;
  const near=q=>q.some(p=>p[0]>x0-25&&p[0]<x1+25&&p[1]>y0-25&&p[1]<y1+25);
  const lay=(kind,style)=>feat?feat[kind].map(f=>{let c=f.c;if(c.length>3&&c[0][0]===c[c.length-1][0]&&c[0][1]===c[c.length-1][1])c=c.slice(0,-1);const q=c.map(F.R);return near(q)?`<path d="${smooth(q.map(p=>[X(p[0]),Y(p[1])]),true)}" ${style}/>`:""}).join(""):"";
  let ctr="";
  if(dem){
    const nx=Math.ceil((x1-x0)/cell)+1,ny=Math.ceil((y1-y0)/cell)+1,z=new Float32Array(nx*ny);let lo=1e9,hi=-1e9;
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const e=elev(...F.U(x0+i*cell,y0+j*cell));z[j*nx+i]=e==null?NaN:e;if(e!=null){lo=Math.min(lo,e);hi=Math.max(hi,e)}}
    const step=iv||(hi-lo<=12?1:hi-lo<=30?2:5),c=contours(z,nx,ny,step,(i,j)=>[X(x0+i*cell),Y(y0+j*cell)]);
    ctr=`<path d="${c.n}" fill="none" stroke="#7a5a2a" stroke-width=".5" opacity=".45"/><path d="${c.i}" fill="none" stroke="#7a5a2a" stroke-width="1" opacity=".6"/>`;
    label.iv=step;
  }
  return{k,H,X,Y,svg:`<svg class="hsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label.t)}"><rect width="${W}" height="${H}" fill="#dfe9c8"/>`
    +lay("tree",'fill="#7fa56a" opacity=".85"')+lay("fairway",'fill="#b7d98f"')+lay("water",'fill="#a9d3ee" stroke="#5c9cc8" stroke-width="1"')
    +lay("bunker",'fill="#f5e9c4" stroke="#b9a468" stroke-width="1"')+lay("green",'fill="#8fd08a" stroke="#3f8f4a" stroke-width="1.2"')+lay("tee",'fill="#6fa862" stroke="#3f7a3a" stroke-width="1"')
    +ctr+extra(X,Y,k,H)+`</svg>`};
}
function holeSvg(h){
  const hl=holeLine(h);if(!hl)return"";
  const P=hl.pts,F=frameOf(P),Lr=P.map(F.R),g=Lr[Lr.length-1];
  const x0=Math.min(...Lr.map(p=>p[0]))-52,x1=Math.max(...Lr.map(p=>p[0]))+52,y0=-26,y1=Math.max(...Lr.map(p=>p[1]))+36,lab={t:"Plan du trou "+holeName(h)};
  const S=hl.plan?segsOf(hl.plan):[];
  return sceneSvg(F,x0,x1,y0,y1,360,3,0,(X,Y,k,H)=>{
    let o="";
    for(let r=50;r<y1+20;r+=50){   // cercles : distance jusqu'au centre du green
      o+=`<circle cx="${X(g[0]).toFixed(1)}" cy="${Y(g[1]).toFixed(1)}" r="${(r*k).toFixed(1)}" fill="none" stroke="${INK}" stroke-width=".7" stroke-dasharray="1 4" opacity=".55"/>`;
      if(g[1]-r>y0+6)o+=`<text x="${(X(g[0])+3).toFixed(1)}" y="${(Y(g[1]-r)-3).toFixed(1)}" font-size="10" fill="${INK}" opacity=".8">${r}</text>`;
    }
    const pth=Lr.map(p=>[X(p[0]),Y(p[1])]);
    o+=`<path d="M${pth.map(p=>p[0].toFixed(1)+" "+p[1].toFixed(1)).join("L")}" fill="none" stroke="${INK}" stroke-width="1.4" stroke-dasharray="6 4"/>`;
    for(const sg of S){
      const dp=dispPoly(sg);if(dp)o+=`<path d="${smooth(dp.map(F.R).map(p=>[X(p[0]),Y(p[1])]),true)}" fill="#c0392b" fill-opacity=".1" stroke="#c0392b" stroke-width=".8" stroke-opacity=".6"/>`;
      const b=F.R(sg.b),right=b[0]<(x0+x1)/2,tx=X(b[0])+(right?9:-9),ty=Y(b[1])+4;
      o+=`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-size="11" font-weight="600" text-anchor="${right?"start":"end"}" fill="${INK}" stroke="#dfe9c8" stroke-width="3" paint-order="stroke">${Math.round(sg.d)} m${sg.club?" · "+esc(sg.club.n):""}</text>`;
      if(sg.pl!=null&&Math.abs(sg.pl-sg.d)>=1)o+=`<text x="${tx.toFixed(1)}" y="${(ty+12).toFixed(1)}" font-size="10" text-anchor="${right?"start":"end"}" fill="${INK}" stroke="#dfe9c8" stroke-width="3" paint-order="stroke">joue ${Math.round(sg.pl)}</text>`;
    }
    pth.forEach((p,i)=>{o+=i===pth.length-1?`<path d="M${p[0].toFixed(1)} ${p[1].toFixed(1)}v-16l10 4-10 4" fill="#c0392b" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/><circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2" fill="${INK}"/>`:`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${i?3:4}" fill="${i?"#fff":INK}" stroke="${INK}" stroke-width="1.2"/>`});
    // nord et échelle
    const nxp=336,nyp=26;o+=`<g transform="translate(${nxp} ${nyp}) rotate(${(-F.th/RAD).toFixed(1)})"><path d="M0 12V-10M-4-4L0-11L4-4" fill="none" stroke="${INK}" stroke-width="1.4"/></g><text x="${nxp}" y="${nyp+24}" font-size="9" text-anchor="middle" fill="${INK}">N</text>`;
    o+=`<path d="M10 ${H-10}h${(50*k).toFixed(1)}" stroke="${INK}" stroke-width="2"/><text x="10" y="${H-15}" font-size="9" fill="${INK}">50 m</text>`;
    return o;
  },lab).svg;
}
function greenSvg(h){
  const hl=holeLine(h);if(!hl||!dem)return"";
  const P=hl.pts,F=frameOf(P),g=F.R(P[P.length-1]);
  let gp=null;if(feat)for(const f of feat.green){const q=f.c.map(F.R),cx=q.reduce((a,p)=>a+p[0],0)/q.length,cy=q.reduce((a,p)=>a+p[1],0)/q.length;if(Math.hypot(cx-g[0],cy-g[1])<30&&(!gp||pip(P[P.length-1],f.c)))gp={q,cx,cy,f}}
  let cx=g[0],cy=g[1],half=20;
  if(gp){cx=gp.cx;cy=gp.cy;half=Math.max(14,...gp.q.map(p=>Math.max(Math.abs(p[0]-cx),Math.abs(p[1]-cy))))+5}
  const lab={t:"Green du trou "+holeName(h)};let dims="";
  if(gp){const ys=gp.q.map(p=>p[1]),xs=gp.q.map(p=>p[0]);dims=`${Math.round(Math.max(...ys)-Math.min(...ys))} m de profondeur, ${Math.round(Math.max(...xs)-Math.min(...xs))} m de large. `}
  const sc=sceneSvg(F,cx-half,cx+half,cy-half,cy+half,360,1,.25,(X,Y,k,H)=>{
    let o="";const st_=half>24?5:4;
    for(let y=cy-half+st_/2;y<cy+half;y+=st_)for(let x=cx-half+st_/2;x<cx+half;x+=st_){
      const p=F.U(x,y);if(gp&&!pip(p,gp.f.c))continue;const gr=grad(p,2);if(!gr)continue;
      const sl=Math.hypot(gr[0],gr[1])*100;if(sl<.7)continue;
      const dx=-(gr[0]*F.ct-gr[1]*F.sn),dy=-(gr[0]*F.sn+gr[1]*F.ct),n=Math.hypot(dx,dy),ux=dx/n,uy=-dy/n,len=Math.min(13,5+sl*1.6),px=X(x),py=Y(y),ex=px+ux*len,ey=py+uy*len;
      const col=sl<2?"#1d5fa8":sl<4?"#b06a00":"#b3261e";
      o+=`<path d="M${(px-ux*len*.5).toFixed(1)} ${(py-uy*len*.5).toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}M${(ex-ux*4-uy*3).toFixed(1)} ${(ey-uy*4+ux*3).toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}L${(ex-ux*4+uy*3).toFixed(1)} ${(ey-uy*4-ux*3).toFixed(1)}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>`;
    }
    o+=`<circle cx="${X(g[0]).toFixed(1)}" cy="${Y(g[1]).toFixed(1)}" r="3" fill="#c0392b" stroke="#fff" stroke-width="1"/>`;
    o+=`<path d="M10 ${H-10}h${(10*k).toFixed(1)}" stroke="${INK}" stroke-width="2"/><text x="10" y="${H-15}" font-size="9" fill="${INK}">10 m</text>`;
    return o;
  },lab);
  return{svg:sc.svg,txt:dims+"Flèches : sens de la descente (bleu sous 2 %, orange 2 à 4 %, rouge au-delà). Courbes tous les 25 cm."};
}
function renderBook(){
  const out=[];
  for(const h of C.groups.flatMap(g=>g.ids)){
    const hl=holeLine(h);if(!hl)continue;
    const t=planText(C.key+"_"+h,h),P=hl.pts,len=P.slice(1).reduce((a,p,i)=>a+dist(P[i],p),0),z0=elev(...P[0]),z1=elev(...P[P.length-1]),o=feat&&feat.holes[h],par=o&&o.par,gs=greenSvg(h);
    out.push(`<article class="ch"><div class="hh"><b>${esc(holeName(h))}</b><span>${par?"Par "+par+" · ":""}${Math.round(len)} m${z0!=null&&z1!=null?" · dénivelé "+(z1-z0>0?"+":"")+(z1-z0).toFixed(1)+" m":""}</span></div>
      <div class="hbody"><div>${holeSvg(h)}</div><div class="hside">${gs?`<h4>Green</h4>${gs.svg}<p class="nt">${esc(gs.txt)}</p>`:""}
      ${t?`<h4>Plan de jeu</h4>${t.lines.map(l=>`<span class="l">${esc(l)}</span>`).join("")}${t.reps.map(l=>`<span class="nt">${esc(l)}</span>`).join("")}${t.note?`<p class="nt">${esc(t.note)}</p>`:""}`:`<p class="nt">Pas encore de plan de jeu pour ce trou.</p>`}</div></div></article>`);
  }
  $("book").innerHTML=out.length?out.join(""):`<p class="empty">Rien à dessiner sur ${esc(C.name)} pour l'instant : trace un trou (onglet Trou) ou sa ligne de jeu (mode Dessiner).</p>`;
}
const bookText=()=>C.groups.flatMap(g=>g.ids).map(h=>planText(C.key+"_"+h,h)).filter(Boolean).map(r=>[r.title,...r.lines,...r.reps,r.note].filter(Boolean).join("\n")).join("\n\n");

/* ---------- sac (onglet) ---------- */
const sumTxt=c=>`vol ${cyOf(c)} m · gauche ${+c.l||0} · droite ${+c.r||0} · court ${+c.s||0} · long ${+c.g||0} m`;
function renderBag(){
  $("adj").value=bag.adj||0;$("hand").value=bag.hand||"R";
  const open=new Set([...document.querySelectorAll("details.club[open]")].map(d=>d.dataset.id));
  const fld=(i,k,lab,v,step)=>`<label class="f">${lab}<input type="number" inputmode="decimal" step="${step||1}" min="0" data-c="${i}" data-k="${k}" value="${esc(v??"")}"></label>`;
  $("clubs").innerHTML=bag.clubs.map((c,i)=>`<details class="club" data-id="${esc(c.id)}"${open.has(c.id)?" open":""}><summary><span class="grip" title="Glisser pour déplacer" aria-hidden="true">≡</span><span class="n">${esc(c.n)}</span>${c.e?'<span class="est">à confirmer</span>':""}<span class="dd">${+c.d||"–"} m</span><span class="ds">${sumTxt(c)}</span></summary>
    <div class="body"><div class="grid2"><label class="f">Nom<input type="text" data-c="${i}" data-k="n" value="${esc(c.n)}"></label>${fld(i,"d","Total (m)",c.d)}</div>
    <div class="grid2">${fld(i,"cy","Vol, ou carry (m)",c.cy||cyOf(c))}<p class="empty" style="align-self:end;font-size:13px">Le vol sert aux obstacles à survoler, le total au choix du club.</p></div>
    <div class="grid2">${fld(i,"l","Dispersion gauche (m)",c.l)}${fld(i,"r","Dispersion droite (m)",c.r)}${fld(i,"s","Court (m)",c.s)}${fld(i,"g","Long (m)",c.g)}</div>
    <div class="grid2">${fld(i,"a","Angle de chute (°)",c.a)}<button class="btn" data-delclub="${i}" style="align-self:end">Retirer du sac</button></div>
    <div class="grid2"><button class="btn" data-mv="${i}" data-by="-1"${i?"":" disabled"}>Monter</button><button class="btn" data-mv="${i}" data-by="1"${i<bag.clubs.length-1?"":" disabled"}>Descendre</button></div></div></details>`).join("");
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
  if(st.mode==="draw")return;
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
document.querySelector(".mode").onclick=e=>{const b=e.target.closest("button");if(b){st.mode=b.dataset.m;if(st.mode==="fwd"||st.mode==="rev")st.dir=st.mode;savePref();render()}};
$("lSlope").onclick=()=>{st.slope=!st.slope;savePref();render()};
$("lRelief").onclick=()=>{st.relief=!st.relief;savePref();render()};
$("lBase").onclick=()=>{setMix(mixOf()>0?0:1);savePref();render()};
// pendant le glissement on ne touche qu'à l'opacité (fluide) ; le reste de l'écran se met à jour au relâchement
$("lMix").oninput=e=>{setMix(e.target.value/100);applyBase()};
$("lMix").onchange=()=>{savePref();render()};
$("lArcs").onclick=()=>{st.arcs=!st.arcs;savePref();render()};
$("lDisp").onclick=()=>{st.disp=!st.disp;savePref();render()};
$("shots").onchange=e=>{const s=e.target.dataset.seg;if(s!=null){plan.pts[+s].c=e.target.value||null;persist()}};
$("reps").oninput=e=>{const i=e.target.dataset.rep;if(i!=null){plan.reps[+i].t=e.target.value;persist(false)}};
$("reps").onclick=e=>{const i=e.target.dataset.delrep;if(i!=null){plan.reps.splice(+i,1);persist()}};
document.querySelector(".tabs").onclick=e=>{const b=e.target.closest("button");if(b)setTab(b.dataset.t)};
function setTab(t){st.tab=t;savePref();for(const k of["trou","sac","carnet"]){$("t-"+k).hidden=k!==t}document.querySelectorAll(".tabs button").forEach(b=>b.setAttribute("aria-selected",b.dataset.t===t));if(t==="sac")renderBag();if(t==="carnet")renderBook()}
$("clubs").oninput=e=>{const i=e.target.dataset.c,k=e.target.dataset.k;if(i==null)return;const c=bag.clubs[+i];
  if(k==="n")c.n=e.target.value;else{c[k]=e.target.value===""?0:+e.target.value;if(k==="d"){delete c.e;const f=e.target.closest("details").querySelector('[data-k="cy"]');if(f&&document.activeElement!==f){delete c.cy;f.value=c.d?cyOf(c):""}}}
  const det=e.target.closest("details");det.querySelector(".n").textContent=c.n;det.querySelector(".dd").textContent=(+c.d||"–")+" m";det.querySelector(".ds").textContent=sumTxt(c);const es=det.querySelector(".est");if(es&&!c.e)es.remove();
  saveBag()};
$("clubs").onclick=e=>{
  const i=e.target.dataset.delclub,m=e.target.dataset.mv;
  if(i!=null){bag.clubs.splice(+i,1);renderBag();saveBag()}
  else if(m!=null){const a=+m,b=a+ +e.target.dataset.by;if(b>=0&&b<bag.clubs.length){[bag.clubs[a],bag.clubs[b]]=[bag.clubs[b],bag.clubs[a]];renderBag();saveBag()}}
};
/* Ordre des clubs : on attrape la poignée ≡ et on glisse. Le club suit le doigt dans la liste ; l'ordre est enregistré au lâcher. */
let dragEl=null;
$("clubs").addEventListener("pointerdown",e=>{const g=e.target.closest(".grip");if(!g)return;e.preventDefault();dragEl=g.closest("details");dragEl.classList.add("drag");try{g.setPointerCapture(e.pointerId)}catch(err){}});
$("clubs").addEventListener("pointermove",e=>{
  if(!dragEl)return;let before=null;
  for(const it of $("clubs").children){if(it===dragEl)continue;const r=it.getBoundingClientRect();if(e.clientY<r.top+r.height/2){before=it;break}}
  if(before!==dragEl.nextElementSibling)$("clubs").insertBefore(dragEl,before);
  if(e.clientY<70)scrollBy(0,-12);else if(e.clientY>innerHeight-70)scrollBy(0,12);
});
const dragEnd=()=>{if(!dragEl)return;dragEl.classList.remove("drag");dragEl=null;const ids=[...$("clubs").children].map(x=>x.dataset.id);bag.clubs.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));renderBag();saveBag()};
$("clubs").addEventListener("pointerup",dragEnd);$("clubs").addEventListener("pointercancel",dragEnd);
$("clubs").addEventListener("click",e=>{if(e.target.closest(".grip"))e.preventDefault()},true);
$("addClub").onclick=()=>{   // le nouveau club arrive en haut, ouvert ; on le glisse ensuite à sa place
  const c={id:"c"+Date.now().toString(36),n:"Nouveau club",d:0,cy:0,a:45,l:0,r:0,s:0,g:0};bag.clubs.unshift(c);renderBag();saveBag();
  const d=document.querySelector("details.club");if(d){d.open=true;d.scrollIntoView({block:"center"});const f=d.querySelector('[data-k="n"]');if(f){f.focus();f.select()}}
};
$("adj").oninput=e=>{bag.adj=+e.target.value||0;saveBag()};
$("hand").onchange=e=>{bag.hand=e.target.value;saveBag()};
async function copy(btn,text,label){try{await navigator.clipboard.writeText(text);btn.textContent="Copié"}catch(e){btn.textContent="Copie refusée"}setTimeout(()=>btn.textContent=label,1800)}
$("copy").onclick=()=>{const r=planText(pk(),st.hole);copy($("copy"),r?[C.name+" – "+r.title,...r.lines,...r.reps,r.note].filter(Boolean).join("\n"):"","Copier le plan")};
$("copyAll").onclick=()=>copy($("copyAll"),C.name+"\n\n"+bookText(),"Copier le texte");
$("print").onclick=()=>{renderBook();window.print()};
new ResizeObserver(()=>map.invalidateSize()).observe($("map"));
let lastW=0;const ro=new ResizeObserver(()=>{const w=$("shots").clientWidth;if(w&&w!==lastW){lastW=w;render()}});ro.observe($("shots"));

/* ---------- démarrage ---------- */
function fillCourses(){
  const grp_=(lab,l)=>l.length?`<optgroup label="${lab}">${l.map(c=>`<option value="${esc(c.key)}">${esc(c.name)}</option>`).join("")}</optgroup>`:"";
  $("course").innerHTML=grp_("Parcours dessinés",COURSES.filter(isDrawn))+grp_("Parcours en photo",COURSES.filter(c=>!isDrawn(c)));
  if(C)$("course").value=C.key;
}
Promise.all([fetch("courses.json").then(r=>r.json()),TR]).then(([cs,t])=>{
  TRACES=t;COURSES=cs.sort((a,b)=>a.name.localeCompare(b.name));
  fillCourses();setTab(st.tab||"trou");showCourse();
}).catch(()=>{$("hint").textContent="Impossible de charger la liste des parcours."});

/* ---------- mode Dessiner : tracé à main levée ----------
   Stylet (Apple Pencil) : il dessine, les doigts déplacent la carte. Sans stylet : le doigt ou la souris dessinent,
   et l'outil « Déplacer » rend la main à la carte. Le trait est simplifié, puis fermé en polygone (sauf la ligne du trou). */
let penSeen=false,stroke=null;
$("tools").innerHTML=["move","green","fairway","bunker","water","tee","tree","hole","erase"].map(t=>`<button data-t="${t}">${t in KCOL?`<i style="background:${KCOL[t]}"></i>`:""}${KLAB[t]}</button>`).join("");
$("tools").onclick=e=>{const b=e.target.closest("button");if(b){st.tool=b.dataset.t;savePref();render()}};
const isShape=()=>st.mode==="draw"&&st.tool!=="move"&&st.tool!=="erase";
function syncDrag(){if(stroke)return;if(isShape()&&!penSeen)map.dragging.disable();else map.dragging.enable()}
const mapEl=map.getContainer();
mapEl.addEventListener("pointerdown",e=>{
  if(e.pointerType==="pen"&&!penSeen){penSeen=true;if(!stroke)syncDrag()}
  if(stroke){if(e.pointerType==="touch"){stroke.line.remove();stroke=null;syncDrag()}return}   // deuxième doigt : on abandonne le trait pour laisser zoomer
  if(!isShape()||!draw||e.target.closest(".leaflet-control"))return;
  if(!(e.pointerType==="pen"||(e.pointerType==="mouse"&&e.button===0)||(e.pointerType==="touch"&&!penSeen&&e.isPrimary)))return;
  e.preventDefault();map.dragging.disable();try{mapEl.setPointerCapture(e.pointerId)}catch(err){}
  stroke={id:e.pointerId,tool:st.tool,px:[map.mouseEventToContainerPoint(e)],line:L.polyline([map.mouseEventToLatLng(e)],{color:KCOL[st.tool],weight:3,interactive:false}).addTo(map)};
},true);
mapEl.addEventListener("pointermove",e=>{
  if(!stroke||e.pointerId!==stroke.id)return;
  const p=map.mouseEventToContainerPoint(e),q=stroke.px[stroke.px.length-1];if(Math.hypot(p.x-q.x,p.y-q.y)<2)return;
  stroke.px.push(p);stroke.line.addLatLng(map.containerPointToLatLng(p));
},true);
function endStroke(e){
  if(!stroke||e.pointerId!==stroke.id)return;
  const t=stroke;stroke=null;t.line.remove();syncDrag();
  if(e.type==="pointercancel"||t.px.length<4)return;
  const xs=t.px.map(p=>p.x),ys=t.px.map(p=>p.y),size=Math.hypot(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));if(size<12)return;
  const toLL=p=>{const q=map.containerPointToLatLng(p);return[+q.lat.toFixed(6),+q.lng.toFixed(6)]};
  if(t.tool==="hole"){
    const pts=L.LineUtil.simplify(t.px,16).map(toLL);if(pts.length<2)return;
    undo.push({op:"hole",h:st.hole,prev:draw.holes[st.hole]||null});draw.holes[st.hole]={pts};
  }else{
    const c=L.LineUtil.simplify(t.px,2.2).map(toLL);if(c.length<3)return;
    const it={id:"t"+Date.now().toString(36)+Math.random().toString(36).slice(2,5),c};draw[t.tool].push(it);undo.push({op:"add",k:t.tool,id:it.id});
  }
  saveDraw();
}
mapEl.addEventListener("pointerup",endStroke,true);mapEl.addEventListener("pointercancel",endStroke,true);
$("dUndo").onclick=()=>{
  const u=undo.pop();if(!u||!draw)return;
  if(u.op==="add"){const a=draw[u.k],x=a.findIndex(t=>t.id===u.id);if(x>=0)a.splice(x,1)}
  else if(u.op==="del")draw[u.k].push(u.t);
  else if(u.op==="hole"){if(u.prev)draw.holes[u.h]=u.prev;else delete draw.holes[u.h]}
  else if(u.op==="hide")draw.hide=draw.hide.filter(x=>x!==u.key);
  else if(u.op==="show")draw.hide.push(u.key);
  saveDraw();
};
$("dExp").onclick=()=>{   // traces.json = tous les parcours, à déposer dans site/ du dépôt
  const all=drawAll(),courses={...((TRACES&&TRACES.courses)||{})};
  for(const k in all){const d=all[k],o={updated:d.updated||0,holes:d.holes||{},hide:d.hide||[]};for(const kd of KINDS)o[kd]=d[kd]||[];if(KINDS.some(kd=>o[kd].length)||Object.keys(o.holes).length||o.hide.length||courses[k])courses[k]=o}
  const blob=new Blob([JSON.stringify({app:"plan-de-parcours-traces",version:1,exported:new Date().toISOString(),courses})],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="traces.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  $("dInfo").textContent="traces.json téléchargé : dépose-le dans le dossier site/ du dépôt pour le partager.";
};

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
  const blob=new Blob([JSON.stringify({app:"plan-de-parcours",version:1,exported:new Date().toISOString(),bag,plans,draw:drawAll()},null,1)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="plan-de-parcours-donnees.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
$("impB").onclick=()=>$("imp").click();
$("imp").onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const d=JSON.parse(await f.text());if(d.app!=="plan-de-parcours"||typeof d.plans!=="object")throw 0;
    let n=0;for(const k in d.plans){const v=d.plans[k],l=plans[k];if(!l||(v.updated||0)>(l.updated||0)){plans[k]=v;n++}}
    if(d.bag&&Array.isArray(d.bag.clubs)&&(d.bag.updated||0)>=(bag.updated||0))bag=d.bag;
    if(d.draw&&typeof d.draw==="object"){const all=drawAll();for(const k in d.draw)if(!all[k]||(d.draw[k].updated||0)>(all[k].updated||0))all[k]=d.draw[k];ls.set("gp2-draw",all);if(C){initDraw();rebuildFeat()}}
    ls.set("gp2-plans",plans);ls.set("gp2-bag",bag);renderBag();openHole(true);
    $("impS").textContent=`Import terminé : ${n} trou${n>1?"s":""} ajouté${n>1?"s":""} ou mis à jour.`;
  }catch(err){$("impS").textContent="Ce fichier n'est pas un export de Plan de parcours."}
  e.target.value="";
};
}
