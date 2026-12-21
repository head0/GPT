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
/* Dispersion : coupée par défaut. Hugo ne connaît pas encore la sienne (les chiffres du sac sont théoriques) : tant que la case de l'onglet Mon sac
   n'est pas cochée, l'app ne raisonne qu'en distances — pas de zones sur la carte ni dans le carnet, pas d'alerte de dispersion, et le plan proposé
   ne garde qu'une marge fixe autour de la cible. Le code reste, pour le jour où il aura de vrais chiffres. */
const DISP=()=>!!st.useDisp;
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
// un coup joué nettement en dessous de la distance pleine du club (petite approche) disperse moins : la dispersion suit la distance, sans descendre sous 40 %
const dScale=s=>{const D=s.club&&s.club.d*adjF();return D&&s.d<D*.85?Math.max(.4,s.d/D):1};
function dispPoly(s){
  const c=s.club;if(!c)return null;const ks=dScale(s);
  const[dx,dy]=local(s.a,s.b),n=Math.hypot(dx,dy)||1,ux=dx/n,uy=dy/n,rx=uy,ry=-ux,out=[];
  for(let t=0;t<360;t+=10){const ct=Math.cos(t*RAD),sn=Math.sin(t*RAD),lat=ks*ct*(ct>=0?+c.r||0:+c.l||0),al=ks*sn*(sn>=0?+c.g||0:+c.s||0);out.push(offs(s.b,rx*lat+ux*al,ry*lat+uy*al))}
  return out;
}

/* ---------- obstacles (OpenStreetMap) ---------- */
/* Contours du parcours = OpenStreetMap + tracés faits à la main (mode Dessiner).
   Les tracés vivent dans le navigateur (clé gp2-draw) ; traces.json, à la racine du site, en est la copie partagée. */
const KINDS=["fairway","tree","pr","py","water","bunker","green","tee"];   // pr, py = zones à pénalité rouge et jaune (tracés seulement)
/* Hors-limites : une LIGNE (celle des piquets blancs), jamais fermée. Rangée à part dans draw.ob et feat.ob. */
const segX=(a,b,c,d)=>{const r=[b[0]-a[0],b[1]-a[1]],q=[d[0]-c[0],d[1]-c[1]],den=r[0]*q[1]-r[1]*q[0];if(Math.abs(den)<1e-9)return null;
  const t=((c[0]-a[0])*q[1]-(c[1]-a[1])*q[0])/den,w=((c[0]-a[0])*r[1]-(c[1]-a[1])*r[0])/den;return t>=0&&t<=1&&w>=0&&w<=1?t:null};
/* Arbre isolé = arbre tracé à la main. Il se dessine PAR-DESSUS le fairway (les bois d'OpenStreetMap restent dessous). */
/* Trois lignes de piquets, rangées ensemble dans draw.ob / feat.ob : blanche (hors-limites, pas de champ k), rouge (k:"r") et jaune (k:"y").
   Pour le rouge et le jaune on trace la ligne et tout ce qui est au-delà est en zone à pénalité : inutile d'inventer le fond de la zone. */
const LIN={ob:{k:"",s:"OB",c:"#ffffff",al:"hors-limites",n:"Hors-limites"},lr:{k:"r",s:"rouge",c:"#e5372b",al:"pénalité rouge",n:"Ligne rouge (pénalité)"},ly:{k:"y",s:"jaune",c:"#f2c200",al:"pénalité jaune",n:"Ligne jaune (pénalité)"}};
const linOf=f=>f.k==="r"?LIN.lr:f.k==="y"?LIN.ly:LIN.ob;
const TEEMAX=80;   // au-delà de cette distance du début de la ligne, un départ est tenu pour étranger au trou
const loneTree=f=>f.src==="me",soloTree=f=>f.src==="me"&&treeSize(f)<30,treeSize=f=>dist([f.bb[0],f.bb[1]],[f.bb[2],f.bb[3]]);
const KCOL={fairway:"#9be36f",tree:"#1f5a2c",water:"#58b0ff",bunker:"#ffe9a3",green:"#35e08a",tee:"#ffffff",hole:"#f5c400",ty:"#f2c200",tw:"#ffffff",pr:"#ff4a3d",py:"#ffd21f",ob:"#ffffff",lr:"#ff4a3d",ly:"#ffd21f"};
const KLAB={move:"Déplacer",green:"Green",fairway:"Fairway",bunker:"Bunker",water:"Eau",tee:"Contour départ",tree:"Arbres",hole:"Ligne du trou",erase:"Gomme",ty:"Départ jaune",tw:"Départ blanc",pr:"Zone rouge",py:"Zone jaune",ob:"Hors-limites",lr:"Ligne rouge",ly:"Ligne jaune"};
/* Départs par couleur : un point par trou et par couleur, posé d'un toucher. La ligne du trou donne le chemin ; le départ choisi en remplace le premier point. */
const TEE={y:{n:"jaunes",s:"jaune",c:"#f2c200"},w:{n:"blancs",s:"blanc",c:"#ffffff"}};
const bbOf=c=>{let a=90,b=180,e=-90,g=-180;for(const p of c){a=Math.min(a,p[0]);b=Math.min(b,p[1]);e=Math.max(e,p[0]);g=Math.max(g,p[1])}return[a,b,e,g]};
let osmRaw=null,TRACES=null,draw=null,undo=[];
/* Un contour OpenStreetMap n'a pas d'identifiant chez nous : on le reconnaît à son type, son premier point et son nombre de points.
   Si le contour est corrigé dans OpenStreetMap, la clé change et il réapparaît, ce qui est le comportement voulu. */
const okey=(k,c)=>k+":"+c[0][0].toFixed(6)+","+c[0][1].toFixed(6)+":"+c.length;
function rebuildFeat(){
  const f={holes:{},hidden:[],tees:(draw&&draw.tees)||{},pins:(osmRaw&&osmRaw.pins)||[],ob:((draw&&draw.ob)||[]).map(t=>({c:t.c,k:t.k,bb:bbOf(t.c),src:"me",id:t.id}))};for(const k of KINDS)f[k]=[];
  const hid=new Set((draw&&draw.hide)||[]);
  if(osmRaw){for(const k of KINDS)for(const c of osmRaw[k]||[]){const key=okey(k,c);if(hid.has(key))f.hidden.push({k,c,key});else f[k].push({c,bb:bbOf(c),src:"osm",key})}for(const h in osmRaw.holes||{})f.holes[h]={...osmRaw.holes[h]}}
  if(draw){for(const k of KINDS)for(const t of draw[k]||[])if(!t.open)f[k].push({c:t.c,bb:bbOf(t.c),src:"me",id:t.id});for(const h in draw.holes||{})f.holes[h]={...(f.holes[h]||{}),pts:draw.holes[h].pts,src:"me"}}
  /* Sens de la ligne du trou : elle doit aller du départ au green, mais rien n'empêche de la tracer en partant du green.
     On la remet dans le bon sens : son bout le plus proche du départ posé devient le début ; sans départ, le bout posé sur un green devient la fin.
     Sans ça, le carnet remplaçait le « premier point » (en fait le green) par le départ et la page disparaissait. */
  for(const h in f.holes){const o=f.holes[h],P=o.pts;if(!P||P.length<2)continue;const t=f.tees[h],a=t&&(t.y||t.w),gd=p=>f.green.reduce((m,g)=>Math.min(m,dist(cen(g.c),p)),1e9);
    // un départ à plus de 80 m des deux bouts n'est pas celui de ce trou (posé avec le mauvais trou sélectionné) : on ne s'y fie pas
    const ok=a&&Math.min(dist(a,P[0]),dist(a,P[P.length-1]))<TEEMAX;
    if(ok?dist(a,P[P.length-1])<dist(a,P[0]):gd(P[0])<35&&gd(P[P.length-1])>=35)f.holes[h]={...o,pts:P.slice().reverse()}}
  /* Ligne déduite : un trou qui a ses départs mais pas de ligne tracée en reçoit une, droite, du départ au green visé.
     Le green visé est le plus proche dans la direction blanc -> jaune (les deux départs donnent le sens du trou). Tracer la ligne du trou la remplace. */
  for(const h in f.tees){if(f.holes[h]&&f.holes[h].pts)continue;const t=f.tees[h],a=t.y||t.w;if(!a)continue;
    const dir=t.y&&t.w?local(t.w,t.y):null,dn=dir?Math.hypot(dir[0],dir[1]):0;let best=null,bd=1e9;
    for(const g of f.green){const c=[g.c.reduce((s,p)=>s+p[0],0)/g.c.length,g.c.reduce((s,p)=>s+p[1],0)/g.c.length],v=local(a,c),D=Math.hypot(v[0],v[1]);
      if(D<60||D>650||(dn>3&&(v[0]*dir[0]+v[1]*dir[1])/(D*dn)<.5))continue;if(D<bd){bd=D;best=c}}
    if(best)f.holes[h]={pts:[a,[+best[0].toFixed(6),+best[1].toFixed(6)]],src:"auto"}}
  feat=f;baseBuilt=false;if(map.hasLayer(baseGrp))applyBase();
}
const drawAll=()=>ls.get("gp2-draw")||{};
let hintK="",hintT=0;   // aide du mode Dessiner : dernier outil annoncé, minuterie d'effacement
function initDraw(){
  const all=drawAll(),dev=all[C.key],r=TRACES&&TRACES.courses&&TRACES.courses[C.key];
  // la copie du dépôt remplace celle de l'appareil seulement si elle est plus récente et qu'il n'y a rien de non exporté ici
  if(r&&(!dev||(!dev.dirty&&(r.updated||0)>(dev.base||0)))){draw={...clone(r),base:r.updated||0,dirty:false};all[C.key]=draw;ls.set("gp2-draw",all)}
  else draw=dev||{updated:0,base:0,dirty:false};
  if(r&&draw.dirty&&(r.updated||0)>=(draw.updated||0)){draw.dirty=false;draw.base=r.updated}
  for(const k of KINDS)draw[k]=draw[k]||[];draw.holes=draw.holes||{};draw.hide=draw.hide||[];draw.tees=draw.tees||{};draw.ob=draw.ob||[];undo=[];
}
function saveDraw(){const was=isDrawn(C);draw.updated=Date.now();draw.dirty=true;const all=drawAll();all[C.key]=draw;ls.set("gp2-draw",all);rebuildFeat();if(isDrawn(C)!==was)fillCourses();render()}
const TR=fetch("traces.json").then(r=>r.ok?r.json():null).catch(()=>null);
const inBB=(p,bb,m)=>p[0]>=bb[0]-m&&p[0]<=bb[2]+m&&p[1]>=bb[1]-m&&p[1]<=bb[3]+m;
const KN={water:"eau",bunker:"bunker",green:"green",pr:"pénalité rouge",py:"pénalité jaune"};
function lineScan(s){
  if(!feat||s.d<5)return[];
  const ext=s.d+35,[dx,dy]=local(s.a,s.b),ux=dx/s.d,uy=dy/s.d,end=offs(s.a,ux*ext,uy*ext),res=[];
  const lb=[Math.min(s.a[0],end[0]),Math.min(s.a[1],end[1]),Math.max(s.a[0],end[0]),Math.max(s.a[1],end[1])];
  for(const f of feat.ob){   // hors-limites : la ligne de jeu coupe-t-elle la ligne blanche ?
    if(f.bb[0]>lb[2]||f.bb[2]<lb[0]||f.bb[1]>lb[3]||f.bb[3]<lb[1])continue;
    const q=f.c.map(p=>local(s.a,p)),e=[ux*ext,uy*ext];let m=null;for(let i=1;i<q.length;i++){const t=segX([0,0],e,q[i-1],q[i]);if(t!=null&&(m==null||t<m))m=t}
    if(m!=null)res.push({kind:"ob",nm:linOf(f).n,from:Math.round(m*ext),to:Math.round(m*ext)});
  }
  for(const kind of["water","pr","py","bunker","green"])for(const f of feat[kind]){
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
    const side=Math.abs(lat)>=Math.abs(al)?(lat>0?"à droite":"à gauche"):(al>0?"long":"court");
    for(const kind of["water","bunker","pr","py"])for(const f of feat[kind])if(inBB(p,f.bb,0)&&pip(p,f.c))hit.add(KN[kind]+" "+side);
    /* Hors-limites : une ligne ne dit pas de quel côté on est dehors. On part du principe que le coup est joué depuis l'intérieur :
       un point de la dispersion est dehors si le trajet qui y mène depuis le point de frappe coupe la ligne blanche un nombre impair de fois. */
    const w=local(s.a,p),nx={};for(const f of feat.ob){const q=f.c.map(z=>local(s.a,z)),a=linOf(f).al;for(let i=1;i<q.length;i++)if(segX([0,0],w,q[i-1],q[i])!=null)nx[a]=(nx[a]||0)+1}
    for(const a in nx)if(nx[a]%2)hit.add(a+" "+side);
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
  bunker:{fillColor:"#f5e9c4",fillOpacity:1,color:"#b9a468",weight:1},green:{fillColor:"#8fd08a",fillOpacity:1,color:"#3f8f4a",weight:1.2},tee:{fillColor:"#6fa862",fillOpacity:1,color:"#3f7a3a",weight:1},
  pr:{fillColor:"#e5372b",fillOpacity:.14,color:"#d12a1f",weight:1.6},py:{fillColor:"#f2c200",fillOpacity:.18,color:"#c99a00",weight:1.6}};
const TREE1={fillColor:"#4f8a45",fillOpacity:1,color:"#2c5e2a",weight:1};
let inkBase=false,baseBuilt=false;
function applyBase(force){
  const m=mixOf();if(force)baseBuilt=false;
  if(m<1){
    if(!baseBuilt){
      baseGrp.clearLayers();baseBuilt=true;
      L.rectangle([[C.bounds.s,C.bounds.w],[C.bounds.n,C.bounds.e]],{renderer:baseCv,stroke:false,fillColor:"#dfe9c8",fillOpacity:1,interactive:false}).addTo(baseGrp);
      if(feat){for(const k of KINDS)for(const f of feat[k])L.polygon(f.c,{renderer:baseCv,interactive:false,smoothFactor:.5,...(k==="tree"&&soloTree(f)?TREE1:BSTY[k])}).addTo(baseGrp);
        // le liseré des zones à pénalité repasse au-dessus de l'eau, puis les hors-limites : trait blanc cerné de sombre
        for(const k of["pr","py"])for(const f of feat[k])L.polygon(f.c,{renderer:baseCv,interactive:false,fill:false,color:BSTY[k].color,weight:1.6}).addTo(baseGrp);
        for(const f of feat.ob){const l=linOf(f);L.polyline(f.c,{renderer:baseCv,interactive:false,color:"#1f2b22",weight:5}).addTo(baseGrp);L.polyline(f.c,{renderer:baseCv,interactive:false,color:l.c,weight:2.5,dashArray:l.k?null:"9 6"}).addTo(baseGrp)}}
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
  $("propS").textContent="";   // l'explication d'une proposition ne vaut que pour le trou où elle a été faite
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
    for(const k of KINDS)for(const x of draw[k])if(x.open){   // contour en cours : une ligne, son début, et le point orange où reprendre
      L.polyline(x.c,{color:KCOL[k],weight:3.5}).addTo(grp).on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"){undo.push({op:"del",k,t:x});draw[k]=draw[k].filter(q=>q!==x);saveDraw()}});
      L.circleMarker(x.c[0],{radius:6,color:"#fff",weight:2,fillColor:KCOL[k],fillOpacity:1,interactive:false}).addTo(grp);L.circleMarker(x.c[x.c.length-1],{radius:9,color:"#fff",weight:2,fillColor:"#ff7a1a",fillOpacity:1,interactive:false}).addTo(grp)}
    for(const x of draw.ob){   // hors-limites : trait blanc cerné de sombre, point orange au bout où l'on peut reprendre
      L.polyline(x.c,{color:"#1f2b22",weight:7,interactive:false}).addTo(grp);
      L.polyline(x.c,{color:linOf(x).c,weight:3.5,dashArray:x.k?null:"10 7"}).addTo(grp).on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"){undo.push({op:"del",k:"ob",t:x});draw.ob=draw.ob.filter(q=>q!==x);saveDraw()}});
      if(LIN[st.tool]&&LIN[st.tool].k===(x.k||""))L.circleMarker(x.c[x.c.length-1],{radius:7,color:"#fff",weight:2,fillColor:"#ff7a1a",fillOpacity:1,interactive:false}).addTo(grp)}
    for(const hh in draw.tees)for(const k in draw.tees[hh]){const p=draw.tees[hh][k];if(!TEE[k])continue;
      L.circleMarker(p,{radius:hh===st.hole?8:5,color:"#10201a",weight:2,fillColor:TEE[k].c,fillOpacity:1}).addTo(grp).on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"){undo.push({op:"tee",h:hh,k,prev:p});delete draw.tees[hh][k];saveDraw()}})}
    // contours OpenStreetMap masqués : gardés en gris pour pouvoir les remettre d'un coup de gomme
    for(const h of feat.hidden)L.polygon(h.c,{color:"#d0d0d0",weight:1.5,dashArray:"2 6",fillColor:"#fff",fillOpacity:.05,interactive:true}).addTo(grp)
      .on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"&&draw){draw.hide=draw.hide.filter(x=>x!==h.key);undo.push({op:"show",key:h.key});saveDraw()}});
    const hl=draw&&draw.holes[st.hole];
    if(hl){const pl=L.polyline(hl.pts,{color:KCOL.hole,weight:4,opacity:.9}).addTo(grp);pl.on("click",ev=>{L.DomEvent.stop(ev);if(st.tool==="erase"){undo.push({op:"hole",h:st.hole,prev:hl});delete draw.holes[st.hole];saveDraw()}})}
  }
  if(st.disp&&DISP())for(const s of S){const poly=dispPoly(s);if(poly)L.polygon(poly,{color:"#f5c400",weight:1.5,fillColor:"#f5c400",fillOpacity:.18,interactive:false}).addTo(grp)}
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
    if(v.kind==="ob"){if(v.from<=s.d+12)out.push(`<span class="warn">${v.nm} sur la ligne à ${v.from} m</span>`)}
    else if(v.kind==="green"){if(v.to>=s.d-35)out.push(`Green : entrée à <b>${v.from} m</b>, fond à <b>${Math.min(v.to,Math.round(s.d+35))} m</b>`)}
    else if(v.from<=s.d+12){
      const nom={water:"Eau",bunker:"Bunker",pr:"Pénalité rouge",py:"Pénalité jaune"}[v.kind];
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
  $("hint").textContent=st.mode==="draw"?(st.tool==="erase"?"Touche un tracé pour l'effacer. Un contour OpenStreetMap (pointillés) est masqué : retouche-le pour le remettre.":st.tool==="move"?"Déplace et zoome la carte, puis reprends un outil.":st.tool==="ty"||st.tool==="tw"?`Touche l'emplacement du départ ${TEE[st.tool[1]].s} du trou affiché.`:st.tool==="hole"?"Trace la ligne de jeu du trou, du départ jusqu'au green.":LIN[st.tool]?(st.tool==="ob"?"Suis la ligne des piquets blancs.":`Suis la ligne des piquets ${LIN[st.tool].s}s : au-delà, c'est la zone à pénalité.`)+" C'est une ligne, pas un contour : elle ne se ferme pas. Reprends au point orange pour la prolonger.":`Fais le tour ${({green:"du green",fairway:"du fairway",bunker:"du bunker",water:"de l'eau",tee:"du départ",tree:"de l'arbre ou du massif",pr:"de la zone à pénalité rouge",py:"de la zone à pénalité jaune"})[st.tool]}${penSeen?" au stylet":""}. Tu peux lever le stylet : reprends au point orange. Le contour se ferme quand tu reviens au départ.`):st.mode==="rep"?"Touche un obstacle ou un point de repère : tu auras sa distance depuis le départ et jusqu'au green.":st.dir==="rev"?(n?"Touche l'endroit d'où tu veux jouer ce coup. Active « Arcs clubs » pour voir d'où chaque club atteint la cible.":"Touche le green, puis remonte vers le départ."):(n?"Touche ta zone de chute, puis le green. Les points se déplacent au doigt.":"Touche la carte pour poser le départ, puis tes zones de chute, puis le green.");
  {const hh=$("hint");if(st.mode!=="draw"){hh.classList.remove("gone");hintK=""}else if(hintK!==st.tool){hintK=st.tool;hh.classList.remove("gone");clearTimeout(hintT);hintT=setTimeout(()=>hh.classList.add("gone"),7000)}}
  const w=$("shots").clientWidth||340;let html="",tot=0,totPl=0;
  for(const s of S){
    tot+=s.d;totPl+=s.pl??s.d;
    const from=nameOf(s.i-1,n),to=nameOf(s.i,n),haz=st.disp&&DISP()?dispHaz(s,dispPoly(s)):[],sc=scanTxt(s);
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
  document.body.classList.toggle("drawing",st.mode==="draw");$("dHole").textContent=st.hole||"";   // carte plein écran en mode Dessiner (voir la feuille de style)
  if(st.mode==="draw"){
    document.querySelectorAll("#tools button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.t===st.tool));
    const nb=draw?KINDS.reduce((a,k)=>a+draw[k].length,0)+draw.ob.length+Object.keys(draw.holes).length+draw.hide.length+Object.values(draw.tees).reduce((a,t)=>a+Object.keys(t).length,0):0;
    const op=!!draw&&KINDS.some(k=>draw[k].some(x=>x.open));$("dClose").hidden=!op;
    $("dExp").classList.toggle("dirty",!!(draw&&draw.dirty));$("dExp").title=draw&&draw.dirty?"Des tracés ne sont pas encore exportés":"";
    $("dInfo").textContent=!draw?"":op?"Contour ouvert : reprends au point orange, ou touche Fermer.":nb?`${nb} tracé${nb>1?"s":""} sur ${C.name}${draw.dirty?", pas encore exporté"+(nb>1?"s":""):""}`:"Aucun tracé sur ce parcours.";
  }
  syncDrag();
  $("lSlope").setAttribute("aria-pressed",st.slope);$("lRelief").setAttribute("aria-pressed",!!st.relief);
  applyBase();
  {const on=st.relief||inkBase;if(on&&!map.hasLayer(reliefLayer))reliefLayer.addTo(map);if(!on&&map.hasLayer(reliefLayer))reliefLayer.remove();$("lRelief").setAttribute("aria-pressed",on);$("lRelief").disabled=inkBase}$("lDisp").hidden=!DISP();$("lArcs").setAttribute("aria-pressed",st.arcs);$("lDisp").setAttribute("aria-pressed",st.disp);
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
function smooth(q,closed,dp){   // courbe lisse passant par les points (Catmull-Rom -> Bézier) ; dp = décimales (2 pour les pages en millimètres)
  if(dp){const k=10**dp;return smooth(q.map(p=>[p[0]*k,p[1]*k]),closed).replace(/-?\d+\.\d/g,m=>(+m/k).toFixed(dp))}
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
/* ---------- carnet A6 vierge : une page de poche par trou, tirée du seul terrain ----------
   Aucun club, aucun plan de jeu : la ligne du trou (tracée ou OpenStreetMap), le relief et les contours.
   Repère de la page : origine au départ, « le long » vers le green, « en travers » positif à droite du joueur. */
const cen=c=>[c.reduce((a,p)=>a+p[0],0)/c.length,c.reduce((a,p)=>a+p[1],0)/c.length];
function a6Page(h,photo,PG){   // PG = plan de jeu du trou : la page devient la page « plan » (fond dessin, coups, dispersion, ce qu'il faut éviter)
  if(PG)photo=false;
  const o=feat&&feat.holes[h];if(!o||!o.pts||o.pts.length<2)return null;
  const tz0=(feat.tees&&feat.tees[h])||{},tz={},far=[];for(const q in tz0)if(TEE[q]){if(dist(tz0[q],o.pts[0])<TEEMAX)tz[q]=tz0[q];else far.push(q)}   // far = départs posés loin de la ligne : sans doute ceux d'un autre trou
  const tk=st.tee==="w"?"w":"y",raw=tz[tk]?[tz[tk]].concat(o.pts.slice(1)):o.pts,T=raw[0],end=raw[raw.length-1];let gp=null,gd=35;
  for(const f of feat.green){const d=dist(cen(f.c),end);if(d<gd){gd=d;gp=f.c}}
  const G=gp?cen(gp):end,uv=local(T,G),LS=Math.hypot(uv[0],uv[1]);if(LS<30)return null;
  const u=[uv[0]/LS,uv[1]/LS],v=[u[1],-u[0]];
  const fr=p=>{const d=local(T,p);return[d[0]*u[0]+d[1]*u[1],d[0]*v[0]+d[1]*v[1]]},un=(a,c)=>offs(T,a*u[0]+c*v[0],a*u[1]+c*v[1]);
  const zf=(a,c)=>{const e=elev(...un(a,c));return e==null?NaN:e};
  const LINE=raw.slice(0,-1).map(fr).concat([[LS,0]]),seg=LINE.slice(1).map((p,i)=>Math.hypot(p[0]-LINE[i][0],p[1]-LINE[i][1])),LP=seg.reduce((a,b)=>a+b,0);
  const onLine=s=>{s=Math.max(0,Math.min(LP,s));for(let i=0;i<seg.length;i++){if(s<=seg[i]||i===seg.length-1){const t=Math.min(1,s/seg[i]),a=LINE[i],b=LINE[i+1];return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]}s-=seg[i]}};
  const dLine=p=>{let m=1e9;for(let i=0;i<seg.length;i++){const a=LINE[i],b=LINE[i+1],t=Math.max(0,Math.min(1,((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/(seg[i]*seg[i]||1)));m=Math.min(m,Math.hypot(p[0]-a[0]-(b[0]-a[0])*t,p[1]-a[1]-(b[1]-a[1])*t))}return m};
  // profil le long de la ligne, tous les 2 m
  const SS=[],PL=[],ZP=[];for(let s=0;s<=LP+.01;s+=2){const p=onLine(s);SS.push(s);PL.push(p);ZP.push(zf(p[0],p[1]))}
  const zG=zf(LS,0),hasZ=!!dem&&ZP.every(z=>z===z)&&zG===zG,zi=s=>{s=Math.max(0,Math.min(LP,s));const i=Math.min(ZP.length-2,Math.floor(s/2)),t=s/2-i;return ZP[i]+(ZP[i+1]-ZP[i])*t};
  const slope=s=>{const a=Math.max(0,s-10),b=Math.min(LP,s+10);return(zi(b)-zi(a))/(b-a)*100};
  let sG=null,hidden=[],steep=[],iC=0,sl=[];
  if(hasZ){
    // visibilité : yeux à 1,65 m, on cherche à voir la surface du green par-dessus le sol nu (les arbres ne comptent pas)
    const nV=Math.max(1,SS.length-8),vis=[];
    for(let i=0;i<nV;i++){const a=PL[i][0],c=PL[i][1],d=Math.hypot(LS-a,c),n=Math.max(2,Math.floor(d/2)),eye=ZP[i]+1.65;let ok=true;for(let q=1;q<n&&ok;q++){const t=q/n;if(zf(a+(LS-a)*t,c-c*t)>=eye+(zG-eye)*t)ok=false}vis.push(ok)}
    for(let i=nV-1;i>=0&&vis[i];i--)sG=SS[i];
    const runs=(m,len)=>{const r=[];for(let i=0;i<m.length;i++)if(m[i]){let j=i;while(j+1<m.length&&m[j+1])j++;if(SS[j]-SS[i]>=len)r.push([i,j]);i=j}return r};
    sl=SS.map(slope);const inn=s=>s>12&&s<LP-12;
    steep=runs(SS.map((s,i)=>inn(s)&&sl[i]<=-8),16).concat(runs(SS.map((s,i)=>inn(s)&&sl[i]>=8),16));hidden=runs(SS.map((s,i)=>i<nV&&!vis[i]),20);
    ZP.forEach((z,i)=>{if(z>ZP[iC])iC=i});
  }
  // côté d'un point par rapport à la ligne du trou : écart, signe (+ = à droite du joueur) et distance le long de la ligne
  const sLine=p=>{let m=1e9,sg=1,al=0,acc=0;for(let i=0;i<seg.length;i++){const a=LINE[i],b=LINE[i+1],ex=b[0]-a[0],ey=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*ex+(p[1]-a[1])*ey)/(seg[i]*seg[i]||1))),d=Math.hypot(p[0]-a[0]-ex*t,p[1]-a[1]-ey*t);
    if(d<m){m=d;sg=ex*(p[1]-a[1])-ey*(p[0]-a[0])>=0?1:-1;al=acc+seg[i]*t}acc+=seg[i]}return{d:m,sg,al}};
  const zones=feat.pr.concat(feat.py),haz=[],lat=[],rad=p=>Math.hypot(p[0],p[1]);
  for(const[kind,L]of[["bunker",feat.bunker],["eau",feat.water]])for(const f of L){
    if(kind==="eau"&&zones.some(z=>pip(cen(f.c),z.c)))continue;   // une eau prise dans une zone à pénalité : c'est la zone qui porte les distances
    const ex=f.c.map(fr).filter(p=>dLine(p)<42);if(!ex.length)continue;const dd=ex.map(rad),d0=Math.min(...dd),d1=Math.max(...dd);
    if(d0>70&&d1<LS-35)haz.push({kind,d0,d1,a:ex.reduce((s,p)=>s+p[0],0)/ex.length,c:ex.reduce((s,p)=>s+p[1],0)/ex.length,cmin:Math.min(...ex.map(p=>p[1])),cmax:Math.max(...ex.map(p=>p[1]))})}
  /* Zones à pénalité et lignes de piquets. Deux lectures, parce qu'elles n'appellent pas la même décision :
     - ce que la ligne du trou FRANCHIT (un fossé en travers) : distances d'entrée et de sortie, comme un obstacle ;
     - ce qui LONGE le trou (un bois, une clôture) : de quel côté, sur quelle étendue, et à combien de la ligne au plus près. */
  const dens=(q,closed)=>{const o=[];for(let j=closed?0:1;j<q.length;j++){const a=q[(j+q.length-1)%q.length],b=q[j],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/4));for(let i=0;i<n;i++)o.push([a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n])}if(!closed)o.push(q[q.length-1]);return o};
  const cuts=(q,closed)=>{const o=[];for(let i=0;i<seg.length;i++)for(let j=closed?0:1;j<q.length;j++){const a=q[(j+q.length-1)%q.length],b=q[j],t=segX(LINE[i],LINE[i+1],a,b);
      if(t!=null)o.push([LINE[i][0]+(LINE[i+1][0]-LINE[i][0])*t,LINE[i][1]+(LINE[i+1][1]-LINE[i][1])*t])}return o.sort((u,v)=>rad(u)-rad(v))};
  // ce qui longe : un côté à la fois (une zone qui traverse le trou longe la gauche avant, la droite après)
  const along=(pts,nom)=>{const all=pts.map(p=>({r:sLine(p),d:rad(p)})).filter(e=>e.r.d<42&&e.d>60&&e.d<LS+15);
    for(const sg of[-1,1]){const ex=all.filter(e=>e.r.sg===sg);if(ex.length<2)continue;
      const d0=Math.min(...ex.map(e=>e.d)),d1=Math.max(...ex.map(e=>e.d));if(d1-d0<40)continue;lat.push({nom,sg,e:Math.min(...ex.map(e=>e.r.d)),d0,d1,toG:d1>=LS-20})}};
  const okCut=x=>rad(x)>40&&rad(x)<LS-10;
  for(const[nom,L]of[["rouge",feat.pr],["jaune",feat.py]])for(const f of L){const q=f.c.map(fr),cu=cuts(q,1);let rest=dens(q,1);
    // la ligne du trou entre dans la zone puis en sort : les coupures vont par deux
    for(let i=0;i+1<cu.length;i+=2){const d0=rad(cu[i]),d1=rad(cu[i+1]),m=[(cu[i][0]+cu[i+1][0])/2,(cu[i][1]+cu[i+1][1])/2];if(!okCut(cu[i]))continue;
      haz.push({kind:nom+" à franchir",d0,d1,a:m[0],c:m[1],cmin:m[1]-5,cmax:m[1]+5});rest=rest.filter(p=>Math.abs(rad(p)-(d0+d1)/2)>25+(d1-d0)/2)}
    along(rest,nom)}
  for(const f of feat.ob){const nom=linOf(f).s,cu=cuts(f.c.map(fr),0).filter(okCut);let q=dens(f.c.map(fr),0);
    for(const x of cu){haz.push({kind:nom+" à franchir",one:1,d0:rad(x),d1:rad(x),a:x[0],c:x[1],cmin:x[1]-5,cmax:x[1]+5});q=q.filter(p=>Math.abs(rad(p)-rad(x))>25)}
    along(q,nom)}
  lat.sort((a,b)=>(a.nom==="OB"?0:1)-(b.nom==="OB"?0:1)||a.d0-b.d0);
  // arbres isolés (tracés à la main, moins de 30 m) : une seule distance, celle du tronc, et le côté
  const trees=feat.tree.filter(loneTree).map(t=>({t,p:fr(cen(t.c))}));
  for(const{t,p}of trees){const q=sLine(p),d=rad(p);if(treeSize(t)<30&&q.d<42&&d>70&&d<LS-20)haz.push({kind:"arbre "+(q.d<6?"axe":q.sg>0?"droite":"gauche"),one:1,d0:d,d1:d,a:p[0],c:p[1],cmin:p[1]-3,cmax:p[1]+3})}
  haz.sort((a,b)=>a.d0-b.d0);const hzT=z=>z.one?Math.round(z.d0):Math.round(z.d0)+"·"+Math.round(z.d1);
  // ----- mise en page (millimètres)
  const PW=105,PH=148,MX=5,MY=18,MW=52,MH=123.5,PX=58.6,PWD=9,CX=70,CW=30,IK="#1f2b22",RU="#b4411a",GR="#5b655d",f=n=>n.toFixed(2),mn=n=>Math.abs(n)<.5?"0":(n>0?"+":"−")+Math.abs(n).toFixed(0);
  let MB=14,MF=27;const k=Math.min(.62,MH/(LS+MB+MF)),pad=(MH/k-(LS+MB+MF))/2;MB+=pad;MF+=pad;
  const cs=LINE.map(p=>p[1]),c0=(Math.min(...cs)+Math.max(...cs))/2,X=c=>MX+MW/2+(c-c0)*k,Y=a=>MY+MH-(a+MB)*k,aLo=-MB,aHi=LS+MF,cLo=c0-MW/2/k,cHi=c0+MW/2/k;
  const pth=(q,cl)=>"M"+q.map(p=>f(p[0])+","+f(p[1])).join("L")+(cl?"Z":""),mp=q=>q.map(p=>[X(p[1]),Y(p[0])]),HALO='style="paint-order:stroke;stroke:#fff;stroke-width:.7;stroke-linejoin:round"';
  const near=c=>{const p=fr(c[0]);return p[0]>aLo-150&&p[0]<aHi+150&&Math.abs(p[1]-c0)<250},shp=(L,at)=>L.filter(x=>near(x.c)).map(x=>`<path d="${smooth(mp(x.c.map(fr)),true,2)}" ${at}/>`).join("");   // contours rendus en courbes : plus de facettes sur les formes à peu de points
  const S=[`<clipPath id="m${esc(h)}${PG?"p":""}"><rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" rx="1.2"/></clipPath><g clip-path="url(#m${esc(h)}${PG?"p":""})">`];
  if(photo){   // tuiles photo redressées : chaque tuile est posée par une transformation affine calculée sur trois de ses coins
    const lg=Math.log2((C.tiles.size||1024)/256),z=Math.max(C.tiles.min,C.tiles.max-1)-lg,n=2**z,tx=lo=>(lo+180)/360*n,ty=la=>(1-Math.asinh(Math.tan(la*RAD))/Math.PI)/2*n;
    const cr=[un(aLo,cLo),un(aLo,cHi),un(aHi,cLo),un(aHi,cHi)],cl=(v,a,b)=>Math.max(a,Math.min(b,v));
    const x0=cl(Math.floor(Math.min(...cr.map(p=>tx(p[1])))),Math.floor(tx(C.bounds.w)),Math.floor(tx(C.bounds.e))),x1=cl(Math.floor(Math.max(...cr.map(p=>tx(p[1])))),Math.floor(tx(C.bounds.w)),Math.floor(tx(C.bounds.e)));
    const y0=cl(Math.floor(Math.min(...cr.map(p=>ty(p[0])))),Math.floor(ty(C.bounds.n)),Math.floor(ty(C.bounds.s))),y1=cl(Math.floor(Math.max(...cr.map(p=>ty(p[0])))),Math.floor(ty(C.bounds.n)),Math.floor(ty(C.bounds.s)));
    const P=(x,y)=>{const p=fr([Math.atan(Math.sinh(Math.PI*(1-2*y/n)))/RAD,x/n*360-180]);return[X(p[1]),Y(p[0])]};
    S.push(`<rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" fill="#e6e9e2"/>`);
    for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const a=P(x,y),b=P(x+1,y),c=P(x,y+1);S.push(`<image href="c/${C.key}/t/${z}/${x}/${y}.jpg" width="1.004" height="1.004" preserveAspectRatio="none" transform="matrix(${f(b[0]-a[0])} ${f(b[1]-a[1])} ${f(c[0]-a[0])} ${f(c[1]-a[1])} ${f(a[0])} ${f(a[1])})"/>`)}
    S.push(`<rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" fill="#eef1ee" opacity=".4"/>`);
  }else S.push(`<rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" fill="#e4ead3"/>`);
  S.push(shp(feat.tree||[],`fill="#9dbb8b" fill-opacity="${photo?.25:1}"`)+shp(feat.fairway,`fill="${photo?"#cfe6a8":"#bcdc8f"}" fill-opacity="${photo?.42:1}" stroke="${photo?"#fff":"#8fb468"}" stroke-width=".22"`)+shp(feat.water,`fill="#a9d3ee" fill-opacity="${photo?.55:1}" stroke="#4f8fbd" stroke-width=".18"`)
    +shp(feat.pr,`fill="#e5372b" fill-opacity=".13" stroke="#d12a1f" stroke-width=".32"`)+shp(feat.py,`fill="#f2c200" fill-opacity=".2" stroke="#b88a00" stroke-width=".32"`));
  if(hasZ){const st_=3,nc=Math.ceil((cHi-cLo)/st_)+1,na=Math.ceil((aHi-aLo)/st_)+1,Z=new Float64Array(nc*na);for(let j=0;j<na;j++)for(let i=0;i<nc;i++)Z[j*nc+i]=zf(aLo+j*st_,cLo+i*st_);
    const ct=contours(Z,nc,na,1,(i,j)=>[X(cLo+i*st_)*10,Y(aLo+j*st_)*10]);S.push(`<g transform="scale(.1)" fill="none" stroke="#5a3d1e"><path d="${ct.n}" stroke-opacity=".42" stroke-width=".9"/><path d="${ct.i}" stroke-opacity=".75" stroke-width="2"/></g>`)}
  S.push(shp(feat.tee,`fill="#9cc48a" fill-opacity="${photo?.5:1}" stroke="#4d7f45" stroke-width=".15"`)+shp(feat.bunker,`fill="#f6ecc9" stroke="#8d7a3f" stroke-width=".15"`)+shp(feat.green,`fill="#8fd08a" stroke="#2f7a3c" stroke-width=".22"`));
  // arbres isolés : par-dessus le fairway, jamais plus petits qu'un point lisible (1 mm de rayon)
  for(const{t,p}of trees){if(!near(t.c))continue;const q=mp(t.c.map(fr)),cx=X(p[1]),cy=Y(p[0]),r=q.reduce((s,z)=>s+Math.hypot(z[0]-cx,z[1]-cy),0)/q.length,
      at=treeSize(t)<30?`fill="#3f7d3a" fill-opacity=".92" stroke="#173d1b" stroke-width=".22"`:`fill="#5f9a55" fill-opacity="${photo?.34:.8}" stroke="#2c5e2a" stroke-width=".22"`;   // un massif tracé à la main reste léger : il ne doit pas boucher la photo
    S.push(r<1?`<circle cx="${f(cx)}" cy="${f(cy)}" r="1" ${at}/>`:`<path d="${pth(q,1)}" ${at}/>`)}
  // lignes de piquets : blanche en tirets cernés de sombre (hors-limites), rouge ou jaune en trait plein
  for(const o_ of feat.ob){if(!near(o_.c))continue;const ln=linOf(o_),q=mp(o_.c.map(fr)),d=pth(q),mid=q.filter(z=>z[0]>MX+4&&z[0]<MX+MW-4&&z[1]>MY+4&&z[1]<MY+MH-4);
    S.push(`<path d="${d}" fill="none" stroke="${IK}" stroke-width=".8" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${ln.k==="r"?"#e5372b":ln.c}" stroke-width=".42"${ln.k?"":' stroke-dasharray="1.5 1"'}/>`);
    if(mid.length&&!ln.k)S.push(`<text x="${f(mid[mid.length>>1][0])}" y="${f(mid[mid.length>>1][1]+.7)}" font-size="1.9" font-weight="700" fill="${IK}" text-anchor="middle" ${HALO}>OB</text>`)}
  if(!gp)S.push(`<circle cx="${f(X(0))}" cy="${f(Y(LS))}" r="${f(11*k)}" fill="#8fd08a" fill-opacity=".35" stroke="#2f7a3c" stroke-width=".22" stroke-dasharray=".8 .6"/>`);
  const lab=(x,y,t,col,an,sz,w)=>`<text x="${f(x)}" y="${f(y)}" font-size="${sz||2.1}" font-weight="${w||600}" fill="${col||IK}" text-anchor="${an||"start"}" ${HALO}>${t}</text>`;
  for(let r=50;r<LS-5;r+=50){const q=[];for(let t=-180;t<=0;t+=2)q.push([LS+r*Math.sin(t*RAD),r*Math.cos(t*RAD)]);S.push(`<path d="${pth(mp(q))}" fill="none" stroke="${IK}" stroke-opacity=".55" stroke-width=".14"/>`);
    const dd=r*r-(cLo+9)*(cLo+9);if(dd>0&&r>50&&LS-Math.sqrt(dd)>aLo+6)S.push(lab(MX+1,Y(LS-Math.sqrt(dd))+.75,r))}
  if(!PG)for(const r of[100,150,200,250,300]){if(r>LS-35||(r===100&&LS>260)||(r===300&&LS<400))continue;const dd=r*r-(cHi-2)*(cHi-2);if(dd<=0)continue;const q=[];for(let i=0;i<12;i++){const c=cHi-22+i*2;q.push([Math.sqrt(Math.max(0,r*r-c*c)),c])}
    S.push(`<path d="${pth(mp(q))}" fill="none" stroke="${RU}" stroke-width=".3"/>`+lab(MX+MW-1,Y(Math.sqrt(dd))-.6,r,RU,"end"))}
  S.push(`<path d="${pth(mp(LINE))}" fill="none" stroke="${IK}" stroke-width=".28" stroke-dasharray="1.1 .8"/>${Object.keys(tz).filter(q=>q!==tk&&TEE[q]).map(q=>{const p=fr(tz[q]);return`<circle cx="${f(X(p[1]))}" cy="${f(Y(p[0]))}" r=".7" fill="${TEE[q].c}" stroke="${IK}" stroke-width=".18"/>`}).join("")}<circle cx="${f(X(0))}" cy="${f(Y(0))}" r=".95" fill="${tz[tk]?TEE[tk].c:"#d9d9d9"}" stroke="${IK}" stroke-width=".3"/>`);
  if(!PG)for(const z of haz.slice(0,6)){const right=z.c>0,xl=right?X(z.cmax)+.7:X(z.cmin)-.7;if(xl>MX+7&&xl<MX+MW-8)S.push(lab(xl,Y(z.a)+.6,hzT(z),RU,right?"start":"end",1.75))}
  const down=steep.filter(r=>sl[r[0]]<0);let win=null;
  if(!PG&&sG&&sG>100&&sG<=250&&down.length&&SS[down[0][0]]<300&&SS[down[0][0]]-sG>=15){   // fenêtre : le green est en vue et la forte descente n'a pas commencé
    const sD=SS[down[0][0]],aV=onLine(sG)[0],aD=onLine(sD)[0],xb=X(Math.max(onLine(sG)[1],onLine(sD)[1])+44),ym=(Y(aD)+Y(aV))/2;win=[sG,sD];
    S.push(`<path d="M${f(xb-1.6)},${f(Y(aD))}h1.6V${f(Y(aV))}h-1.6" fill="none" stroke="${IK}" stroke-width=".4"/><text x="${f(xb+2.3)}" y="${f(ym)}" font-size="1.9" font-weight="700" fill="${IK}" text-anchor="middle" letter-spacing=".1" transform="rotate(-90 ${f(xb+2.3)} ${f(ym)})" ${HALO}>FENÊTRE</text>`)}
  // plan de jeu : la zone de dispersion de chaque coup, le trajet, le numéro du coup avec club et distance
  const SG=PG?segsOf(PG):[];
  for(const sg of SG){const e=DISP()?dispPoly(sg):null,A=fr(sg.a),B=fr(sg.b);if(e)S.push(`<path d="${pth(mp(e.map(fr)),1)}" fill="#f5c400" fill-opacity=".26" stroke="#8a6d00" stroke-width=".2" stroke-dasharray=".8 .5"/>`);
    S.push(`<path d="M${f(X(A[1]))},${f(Y(A[0]))}L${f(X(B[1]))},${f(Y(B[0]))}" fill="none" stroke="${IK}" stroke-width=".45"/>`)}
  SG.forEach((sg,i)=>{const B=fr(sg.b),x=X(B[1]),yy=Y(B[0]),lf=B[1]>c0;S.push(`<circle cx="${f(x)}" cy="${f(yy)}" r="1.6" fill="${IK}" stroke="#fff" stroke-width=".25"/><text x="${f(x)}" y="${f(yy+.75)}" font-size="2.2" font-weight="700" fill="#fff" text-anchor="middle">${i+1}</text>`+lab(x+(lf?-2.3:2.3),yy+.7,(sg.club?esc(sg.club.n)+" · ":"")+Math.round(sg.d),IK,lf?"end":"start",1.9,700))});
  const na_=[u[1],v[1]],nx=MX+MW-5,ny=MY+MH-5,tx_=na_[1]*2.8,ty_=-na_[0]*2.8,an=Math.atan2(ty_,tx_);
  S.push(`</g><rect x="${MX}" y="${MY}" width="${MW}" height="${MH}" rx="1.2" fill="none" stroke="${IK}" stroke-width=".25"/><path d="M${f(nx-tx_)},${f(ny-ty_)}L${f(nx+tx_)},${f(ny+ty_)}M${f(nx+tx_-1.1*Math.cos(an+.5))},${f(ny+ty_-1.1*Math.sin(an+.5))}L${f(nx+tx_)},${f(ny+ty_)}L${f(nx+tx_-1.1*Math.cos(an-.5))},${f(ny+ty_-1.1*Math.sin(an-.5))}" fill="none" stroke="${IK}" stroke-width=".3"/>`+lab(nx,ny-3.4,"N",IK,"middle",1.7));
  // ----- profil aligné sur le plan
  const pl=(x,y,t,col,an,sz,w,rot)=>`<text x="${f(x)}" y="${f(y)}" font-size="${sz||1.75}" font-weight="${w||500}" fill="${col||IK}" text-anchor="${an||"start"}"${rot?` transform="rotate(${rot} ${f(x)} ${f(y)})"`:""}>${t}</text>`;
  S.push(`<rect x="${PX}" y="${MY}" width="${PWD}" height="${MH}" rx="1" fill="#f3f1e8"/>`+pl(PX+PWD/2,MY-1,"PROFIL",IK,"middle",1.7,600));
  const crest=hasZ&&SS[iC]>30&&SS[iC]<LP-30&&ZP[iC]-Math.max(ZP[0],zG)>=1;
  if(hasZ){const zlo=Math.floor(Math.min(...ZP,zG))-1,zhi=Math.ceil(Math.max(...ZP))+1,xz=z=>PX+1.2+(z-zlo)/(zhi-zlo)*(PWD-2.2),pr=PL.map((p,i)=>[xz(ZP[i]),Y(p[0])]);
    for(const r of hidden)S.push(`<rect x="${PX}" y="${f(Y(PL[r[1]][0]))}" width="1.1" height="${f(Y(PL[r[0]][0])-Y(PL[r[1]][0]))}" fill="#8a8f88"/>`);
    S.push(`<path d="${pth([[PX+1.2,pr[0][1]]].concat(pr,[[PX+1.2,pr[pr.length-1][1]]]),1)}" fill="#cdd9c0"/><path d="${pth(pr)}" fill="none" stroke="${IK}" stroke-width=".3"/>`);
    for(const r of steep)S.push(`<path d="${pth(pr.slice(r[0],r[1]+1))}" fill="none" stroke="${RU}" stroke-width=".7"/>`);
    if(hidden.length){const r=hidden.reduce((a,b)=>b[1]-b[0]>a[1]-a[0]?b:a);if(SS[r[1]]-SS[r[0]]>=60)S.push(pl(PX+3,(Y(PL[r[0]][0])+Y(PL[r[1]][0]))/2,"GREEN CACHÉ",IK,"middle",1.6,600,-90))}
    if(steep.length){const r=steep.reduce((a,b)=>b[1]-b[0]>a[1]-a[0]?b:a);let e=0;for(let i=r[0];i<=r[1];i++)if(Math.abs(sl[i])>Math.abs(e))e=sl[i];S.push(pl(PX+PWD-1.6,Y(PL[(r[0]+r[1])>>1][0]),mn(e)+" %",RU,"middle",2,700,-90))}
    S.push(pl(PX+PWD-.5,Math.min(MY+MH-.8,Y(0)+2.4),Math.round(ZP[0])+" m",IK,"end")+pl(PX+PWD-.5,Math.max(MY+2,Y(LS)-1.2),Math.round(zG)+" m",IK,"end"));
    if(crest)S.push(pl(PX+1.7,Y(PL[iC][0])-.4,"crête",IK,"start",1.55)+pl(PX+1.7,Y(PL[iC][0])+1.6,Math.round(ZP[iC])+" m",IK,"start",1.9,700));
  }else S.push(pl(PX+PWD/2,MY+MH/2,"pas de relief",GR,"middle",1.6,500,-90));
  // ----- colonne : green, repères, notes
  const T2=(x,y,t,sz,w,col,an)=>`<text x="${f(x)}" y="${f(y)}" font-size="${sz||2.05}" font-weight="${w||400}" fill="${col||IK}" text-anchor="${an||"start"}">${t}</text>`,Hd=(t,y)=>`<text x="${CX}" y="${f(y)}" font-size="1.9" font-weight="700" fill="${IK}" letter-spacing=".12">${t}</text><path d="M${CX},${f(y+.8)}h${CW}" stroke="${IK}" stroke-width=".2"/>`;
  if(PG){   // ----- colonne de la page plan : un bloc par coup
    let y=MY;S.push(Hd("PLAN DE JEU",y+1.4));y+=2.6;const gq=gp?gp.map(fr):null;
    SG.forEach((sg,i)=>{const B=fr(sg.b),onG=gq?pip(B,gq):Math.hypot(B[0]-LS,B[1])<12,L=[],rest=Math.hypot(B[0]-LS,B[1]);
      // des distances : la distance jouée si le dénivelé compte, ce qu'il reste jusqu'au centre du green, et ce que le coup doit franchir (depuis le point de frappe)
      if(sg.pl!=null&&Math.abs(sg.pl-sg.d)>=4)L.push(["joue",Math.round(sg.pl)+" m ("+(sg.dh>0?"montée":"descente")+")"]);   // le club ne colle pas à la distance : c'est le dénivelé
      if(!onG)L.push(["reste",Math.round(rest)+" m au green"]);
      for(const v of lineScan(sg).filter(v=>v.kind!=="green"&&v.from>8&&v.from<=sg.d+5&&(v.kind==="ob"||v.to-v.from>=3)).slice(0,2))L.push([v.kind==="ob"?v.nm.toLowerCase().replace(" (pénalité)",""):{water:"eau",bunker:"bunker",pr:"zone rouge",py:"zone jaune"}[v.kind],v.kind==="ob"?"à "+v.from+" m":"de "+v.from+" à "+Math.min(v.to,Math.round(sg.d+35))+" m",RU]);
      if(DISP()){const av=avoidOf(sg,onG);if(av.avoid)L.push(["éviter",av.avoid,RU]);if(av.miss)L.push(["rater plutôt",av.miss])}
      y+=4.6;S.push(`<circle cx="${f(CX+1.6)}" cy="${f(y-.95)}" r="1.6" fill="${IK}"/><text x="${f(CX+1.6)}" y="${f(y-.2)}" font-size="2.2" font-weight="700" fill="#fff" text-anchor="middle">${i+1}</text>`+T2(CX+4.4,y,sg.club?esc(sg.club.n):"club ?",2.6,700)+T2(CX+CW,y,Math.round(sg.d)+" m",2.6,700,IK,"end"));
      for(const l of L){y+=2.75;S.push(T2(CX,y,l[0],1.85,400,GR)+T2(CX+CW,y,l[1],1.85,600,l[2]||IK,"end"))}
      y+=1.7;S.push(`<path d="M${CX},${f(y)}h${CW}" stroke="${IK}" stroke-opacity=".25" stroke-width=".12"/>`)});
    const lastB=SG.length?fr(SG[SG.length-1].b):null,home=lastB&&(gq?pip(lastB,gq):Math.hypot(lastB[0]-LS,lastB[1])<12);
    y+=3;S.push(T2(CX,y,home?`green en ${SG.length} coup${SG.length>1?"s":""}`:"le plan ne va pas jusqu'au green",1.9,600,home?IK:RU));
    y+=5;S.push(Hd("NOTES",y));const nt=(PG.note||"").trim();let yy=y+5.2;
    if(nt){const W=[];let cur="";for(const w of nt.split(/\s+/)){if((cur+" "+w).trim().length>34){W.push(cur);cur=w}else cur=(cur+" "+w).trim()}if(cur)W.push(cur);for(const l of W.slice(0,8)){S.push(T2(CX,yy-1,esc(l),1.95,400));yy+=3.1}yy+=2}
    for(;yy<MY+MH+.1;yy+=5.2)S.push(`<path d="M${CX},${f(yy)}h${CW}" stroke="${IK}" stroke-opacity=".3" stroke-width=".12"/>`);
  }else{
  let y=MY;S.push(Hd("GREEN",y+1.4));const gy=y+3.2,gh=38,gq=gp?gp.map(fr):null,inG=p=>gq?pip(p,gq):Math.hypot(p[0]-LS,p[1])<12;
  const bb=gq?[Math.min(...gq.map(p=>p[0])),Math.max(...gq.map(p=>p[0])),Math.min(...gq.map(p=>p[1])),Math.max(...gq.map(p=>p[1]))]:[LS-12,LS+12,-12,12];
  const ext=Math.max(bb[3]-bb[2],(bb[1]-bb[0])*CW/gh,30)+12,kg=CW/ext,ga=(bb[0]+bb[1])/2,gc=(bb[2]+bb[3])/2,gx=c=>CX+CW/2+(c-gc)*kg,gY=a=>gy+gh/2-(a-ga)*kg,gm=q=>q.map(p=>[gx(p[1]),gY(p[0])]);
  const a0=ga-gh/2/kg,a1=ga+gh/2/kg,cA=gc-CW/2/kg,cB=gc+CW/2/kg,gs=(L,at)=>L.filter(x=>dist(cen(x.c),G)<80).map(x=>`<path d="${pth(gm(x.c.map(fr)),1)}" ${at}/>`).join("");
  S.push(`<clipPath id="g${esc(h)}"><rect x="${CX}" y="${gy}" width="${CW}" height="${gh}" rx="1"/></clipPath><g clip-path="url(#g${esc(h)})"><rect x="${CX}" y="${gy}" width="${CW}" height="${gh}" fill="#eef1e4"/>`+gs(feat.fairway,`fill="#dbe9c0"`)+gs(feat.water,`fill="#a9d3ee" stroke="#4f8fbd" stroke-width=".18"`));
  S.push(gq?`<path d="${pth(gm(gq),1)}" fill="#a9dba2" stroke="#2f7a3c" stroke-width=".25"/>`:`<circle cx="${f(gx(0))}" cy="${f(gY(LS))}" r="${f(12*kg)}" fill="#a9dba2" fill-opacity=".45" stroke="#2f7a3c" stroke-width=".25" stroke-dasharray=".9 .7"/>`);
  S.push(gs(feat.bunker,`fill="#f6ecc9" stroke="#8d7a3f" stroke-width=".18"`));
  if(hasZ){const nc=Math.ceil(cB-cA)+9,na=Math.ceil(a1-a0)+9,Z=new Float64Array(nc*na);for(let j=0;j<na;j++)for(let i=0;i<nc;i++)Z[j*nc+i]=zf(a0-4+j,cA-4+i);
    const ct=contours(Z,nc,na,.25,(i,j)=>[gx(cA-4+i)*10,gY(a0-4+j)*10]);S.push(`<g transform="scale(.1)" fill="none" stroke="#5a3d1e"><path d="${ct.n}" stroke-opacity=".4" stroke-width=".8"/><path d="${ct.i}" stroke-opacity=".7" stroke-width="1.6"/></g>`);
    const stp=Math.max(3.5,ext/9.5);
    for(let a=Math.ceil(a0);a<a1;a+=stp)for(let c=Math.ceil(cA);c<cB;c+=stp){if(!inG([a,c])||!inG([a+1,c])||!inG([a-1,c])||!inG([a,c+1])||!inG([a,c-1]))continue;
      const da=(zf(a+1.5,c)-zf(a-1.5,c))/3,dc=(zf(a,c+1.5)-zf(a,c-1.5))/3,s=Math.hypot(da,dc)*100;if(!(s>=1))continue;
      const L=Math.min(3.2,.8+s*.28)/kg,ua=-da/(s/100),uc=-dc/(s/100),x1=gx(c-uc*L/2),y1=gY(a-ua*L/2),x2=gx(c+uc*L/2),y2=gY(a+ua*L/2),g=Math.atan2(y2-y1,x2-x1);
      S.push(`<path d="M${f(x1)},${f(y1)}L${f(x2)},${f(y2)}M${f(x2-.75*Math.cos(g+.5))},${f(y2-.75*Math.sin(g+.5))}L${f(x2)},${f(y2)}L${f(x2-.75*Math.cos(g-.5))},${f(y2-.75*Math.sin(g-.5))}" fill="none" stroke="${IK}" stroke-width="${s<4?.16:.28}"/>`)}}
  S.push(`<path d="M${f(gx(0)-.8)},${f(gY(LS))}h1.6M${f(gx(0))},${f(gY(LS)-.8)}v1.6" stroke="${RU}" stroke-width=".25"/></g><rect x="${CX}" y="${gy}" width="${CW}" height="${gh}" rx="1" fill="none" stroke="${IK}" stroke-width=".2"/>`);
  y=gy+gh+2.7;
  if(gq){const ap=[LINE[LINE.length-1][0]-LINE[LINE.length-2][0],LINE[LINE.length-1][1]-LINE[LINE.length-2][1]],an_=Math.hypot(ap[0],ap[1]),e=[ap[0]/an_,ap[1]/an_],ray=(dx,dy)=>{let t=0;while(t<70&&pip([LS+dx*(t+.5),dy*(t+.5)],gq))t+=.5;return t};
    S.push(T2(CX,y,`entrée <tspan font-weight="700">−${Math.round(ray(-e[0],-e[1]))}</tspan> · fond <tspan font-weight="700">+${Math.round(ray(e[0],e[1]))}</tspan> · large ${Math.round(ray(e[1],-e[0])+ray(-e[1],e[0]))} m`))}
  else S.push(T2(CX,y,"contour du green non tracé",1.85,500,GR));
  if(hasZ){y+=2.4;S.push(T2(CX,y,"courbes 25 cm · flèches = descente",1.6,400,GR))}
  const rep=[["longueur",Math.round(LP)+" m",600]];
  if(hasZ)rep.push(["départ → green",mn(zG-ZP[0])+" m",600]);
  if(win)rep.push(["fenêtre",Math.round(win[0])+" → "+Math.round(win[1])+" m",700]);
  if(crest)rep.push(["crête","à "+Math.round(SS[iC])+" m",600]);
  if(sG&&sG>30)rep.push(["green en vue","dès "+Math.round(sG)+" m",600]);
  for(const r of steep.slice(0,2))rep.push([sl[r[0]]<0?"forte descente":"forte montée",Math.round(SS[r[0]])+" → "+Math.round(SS[r[1]])+" m",600]);
  for(const b of lat.slice(0,4))rep.push([b.nom+" à "+(b.sg>0?"droite":"gauche"),Math.round(b.d0)+"→"+(b.toG?"green":Math.round(b.d1))+" · "+Math.round(b.e)+" m",700]);
  for(const z of haz.slice(0,5))rep.push([z.kind,z.one?Math.round(z.d0)+" m":Math.round(z.d0)+" · "+Math.round(z.d1)+" m",600]);
  y+=4.6;S.push(Hd("REPÈRES",y));y+=1.3;for(const r of rep.slice(0,12)){y+=2.9;S.push(T2(CX,y,r[0],2.05,r[2]>600?500:400)+T2(CX+CW,y,r[1],2.05,r[2],IK,"end"))}
  y+=2.4;S.push(T2(CX,y,lat.length?"étendue · écart à la ligne du trou":"distances depuis le départ",1.6,400,GR));
  y+=5;S.push(Hd("NOTES",y));for(let yy=y+5.2;yy<MY+MH+.1;yy+=5.2)S.push(`<path d="M${CX},${f(yy)}h${CW}" stroke="${IK}" stroke-opacity=".3" stroke-width=".12"/>`);
  }
  // ----- en-tête et pied
  const g=C.groups.find(g=>g.ids.includes(h)),num=h.replace(/^\D+/,"")||h,par=o.par?`Par ${o.par} · `:"";
  const hd=`<rect x="5" y="5" width="10.5" height="10.5" rx="1.6" fill="${IK}"/><text x="10.25" y="13.6" font-family="Barlow Semi Condensed" font-size="${num.length<2?9.4:7.6}" font-weight="700" fill="#fff" text-anchor="middle">${esc(num)}</text>
    <text x="17.6" y="9.3" font-family="Barlow Semi Condensed" font-size="4.6" font-weight="700" fill="${IK}" letter-spacing=".1">${esc(C.name.toUpperCase())}${g&&g.g?` <tspan font-weight="500">· ${esc(g.g)}</tspan>`:""}</text>
    <text x="17.6" y="14.2" font-size="2.9" font-weight="600" fill="${IK}">${par}${Math.round(LP)} m${tz[tk]?" "+TEE[tk].n:""}${hasZ?" · "+mn(zG-ZP[0])+" m":""}</text>
    <text x="${PW-5}" y="8.6" font-size="1.9" fill="${GR}" text-anchor="end"><tspan fill="${IK}" font-weight="600">150</tspan> au centre du green${PG?"":` · <tspan fill="${RU}" font-weight="600">150</tspan> depuis le départ`}</text>
    <text x="${PW-5}" y="11.6" font-size="1.9" fill="${GR}" text-anchor="end">${PG?(DISP()?`<tspan fill="#8a6d00" font-weight="600">zone jaune</tspan> : ta dispersion avec ce club`:"clubs et distances : ceux de ton sac"):`${hasZ?"courbes tous les mètres · ":""}<tspan fill="${RU}" font-weight="600">195·212</tspan> obstacle : entrée · sortie`}</text>
    <text x="${PW-5}" y="14.6" font-size="1.9" fill="${GR}" text-anchor="end">${far.length?"départs loin de la ligne : à vérifier · ":tz[tk]?"":"départ "+TEE[tk].n+" non posé · "}${Object.keys(tz).filter(q=>q!==tk&&TEE[q]).map(q=>TEE[q].n+" "+Math.round(LP-seg[0]+dist(tz[q],raw[1]))+" m · ").join("")}ligne ${o.src==="me"?"tracée":o.src==="auto"?"droite déduite des départs":"OpenStreetMap"}${gp?"":" · green non tracé"}</text>`;
  return`<svg class="a6" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PW} ${PH}" font-family="Barlow">${hd}${S.join("")}<text x="5" y="${PH-3.2}" font-size="1.55" fill="#7a827b">${PG?"Plan de jeu. Distances d'obstacle comptées depuis le point de frappe. ":"Carnet vierge. "}${esc(C.dem?"Relief : "+C.dem.src+". ":"")}Visibilité calculée sur le sol nu, sans les arbres. Contours : OpenStreetMap et tracés.</text></svg>`;
}
function renderA6(){
  const out=[],wp=st.book==="a6p";   // a6p : deux pages par trou, la carte vierge puis le plan de jeu
  for(const h of C.groups.flatMap(g=>g.ids)){const s=a6Page(h,st.a6photo!==false);if(!s)continue;out.push(s);const p=wp&&plans[C.key+"_"+h];if(p&&p.pts&&p.pts.length>1)out.push(a6Page(h,false,p))}
  $("book").innerHTML=out.length?out.join(""):`<p class="empty">Aucune ligne de trou sur ${esc(C.name)} : trace-les en mode Dessiner avec l'outil « Ligne du trou », du départ jusqu'au green.</p>`;
}

const INK="#22301f";
function frameOf(P){   // repère du trou : origine au départ, axe Y vers le green
  const o=P[0],[gx,gy]=local(o,P[P.length-1]),th=Math.atan2(gx,gy),ct=Math.cos(th),sn=Math.sin(th);
  return{o,th,ct,sn,R:p=>{const[x,y]=local(o,p);return[x*ct-y*sn,x*sn+y*ct]},U:(x,y)=>offs(o,x*ct+y*sn,-x*sn+y*ct)};
}
function sceneSvg(F,x0,x1,y0,y1,W,cell,iv,extra,label){
  const k=W/(x1-x0),H=Math.round((y1-y0)*k),X=x=>(x-x0)*k,Y=y=>(y1-y)*k;
  const near=q=>q.some(p=>p[0]>x0-25&&p[0]<x1+25&&p[1]>y0-25&&p[1]<y1+25);
  const lay=(kind,style,flt)=>feat?feat[kind].filter(f=>!flt||flt(f)).map(f=>{let c=f.c;if(c.length>3&&c[0][0]===c[c.length-1][0]&&c[0][1]===c[c.length-1][1])c=c.slice(0,-1);const q=c.map(F.R);return near(q)?`<path d="${smooth(q.map(p=>[X(p[0]),Y(p[1])]),true)}" ${style}/>`:""}).join(""):"";
  let ctr="";
  if(dem){
    const nx=Math.ceil((x1-x0)/cell)+1,ny=Math.ceil((y1-y0)/cell)+1,z=new Float32Array(nx*ny);let lo=1e9,hi=-1e9;
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const e=elev(...F.U(x0+i*cell,y0+j*cell));z[j*nx+i]=e==null?NaN:e;if(e!=null){lo=Math.min(lo,e);hi=Math.max(hi,e)}}
    const step=iv||(hi-lo<=12?1:hi-lo<=30?2:5),c=contours(z,nx,ny,step,(i,j)=>[X(x0+i*cell),Y(y0+j*cell)]);
    ctr=`<path d="${c.n}" fill="none" stroke="#7a5a2a" stroke-width=".5" opacity=".45"/><path d="${c.i}" fill="none" stroke="#7a5a2a" stroke-width="1" opacity=".6"/>`;
    label.iv=step;
  }
  return{k,H,X,Y,svg:`<svg class="hsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label.t)}"><rect width="${W}" height="${H}" fill="#dfe9c8"/>`
    +lay("tree",'fill="#7fa56a" opacity=".85"')+lay("fairway",'fill="#b7d98f"')+lay("tree",'fill="#4f8a45" stroke="#2c5e2a" stroke-width="1"',soloTree)+lay("water",'fill="#a9d3ee" stroke="#5c9cc8" stroke-width="1"')
    +lay("pr",'fill="#e5372b" fill-opacity=".14" stroke="#d12a1f" stroke-width="1.6"')+lay("py",'fill="#f2c200" fill-opacity=".18" stroke="#c99a00" stroke-width="1.6"')
    +lay("bunker",'fill="#f5e9c4" stroke="#b9a468" stroke-width="1"')+lay("green",'fill="#8fd08a" stroke="#3f8f4a" stroke-width="1.2"')+lay("tee",'fill="#6fa862" stroke="#3f7a3a" stroke-width="1"')
    +ctr+(feat?feat.ob.map(f=>{const q=f.c.map(F.R);if(!near(q))return"";const d="M"+q.map(p=>X(p[0]).toFixed(1)+","+Y(p[1]).toFixed(1)).join("L");
      return`<path d="${d}" fill="none" stroke="#1f2b22" stroke-width="3.4" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${linOf(f).c}" stroke-width="1.8"${f.k?"":' stroke-dasharray="7 5"'}/>`}).join(""):"")+extra(X,Y,k,H)+`</svg>`};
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
      const dp=DISP()?dispPoly(sg):null;if(dp)o+=`<path d="${smooth(dp.map(F.R).map(p=>[X(p[0]),Y(p[1])]),true)}" fill="#c0392b" fill-opacity=".1" stroke="#c0392b" stroke-width=".8" stroke-opacity=".6"/>`;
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
function syncBook(){   // A6 = carnet vierge de poche ; A4 = l'ancien carnet avec le plan de jeu. Le format de page d'impression suit le choix.
  const a6=st.book==="a6"||st.book==="a6p";$("bA6").setAttribute("aria-pressed",st.book==="a6");$("bA6p").setAttribute("aria-pressed",st.book==="a6p");$("bA4").setAttribute("aria-pressed",!a6);$("propAllW").hidden=st.book!=="a6p";$("a6photo").checked=st.a6photo!==false;$("a6opt").hidden=!a6;$("a6teeL").hidden=!a6;$("a6tee").value=st.tee==="w"?"w":"y";$("copyAll").hidden=a6;
  let e=document.getElementById("pgA6");if(a6&&!e){e=document.createElement("style");e.id="pgA6";e.textContent="@media print{@page{size:105mm 148mm;margin:0}#book{display:block}svg.a6{width:105mm;height:148mm;max-width:none;border:0;border-radius:0;break-after:page}svg.a6:last-child{break-after:auto}}";document.body.append(e)}
  if(!a6&&e)e.remove();
}
function renderBook(){
  syncBook();if(!C)return;   // au démarrage sur l'onglet Carnet, le parcours n'est pas encore chargé
  if(st.book==="a6"||st.book==="a6p")return renderA6();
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
const sumTxt=c=>`vol ${cyOf(c)} m`+(DISP()?` · gauche ${+c.l||0} · droite ${+c.r||0} · court ${+c.s||0} · long ${+c.g||0} m`:"");
function renderBag(){
  $("adj").value=bag.adj||0;$("hand").value=bag.hand||"R";$("useDisp").checked=DISP();
  const open=new Set([...document.querySelectorAll("details.club[open]")].map(d=>d.dataset.id));
  const fld=(i,k,lab,v,step)=>`<label class="f">${lab}<input type="number" inputmode="decimal" step="${step||1}" min="0" data-c="${i}" data-k="${k}" value="${esc(v??"")}"></label>`;
  $("clubs").innerHTML=bag.clubs.map((c,i)=>`<details class="club" data-id="${esc(c.id)}"${open.has(c.id)?" open":""}><summary><span class="grip" title="Glisser pour déplacer" aria-hidden="true">≡</span><span class="n">${esc(c.n)}</span>${c.e?'<span class="est">à confirmer</span>':""}<span class="dd">${+c.d||"–"} m</span><span class="ds">${sumTxt(c)}</span></summary>
    <div class="body"><div class="grid2"><label class="f">Nom<input type="text" data-c="${i}" data-k="n" value="${esc(c.n)}"></label>${fld(i,"d","Total (m)",c.d)}</div>
    <div class="grid2">${fld(i,"cy","Vol, ou carry (m)",c.cy||cyOf(c))}<p class="empty" style="align-self:end;font-size:13px">Le vol sert aux obstacles à survoler, le total au choix du club.</p></div>
    ${DISP()?`<div class="grid2">${fld(i,"l","Dispersion gauche (m)",c.l)}${fld(i,"r","Dispersion droite (m)",c.r)}${fld(i,"s","Court (m)",c.s)}${fld(i,"g","Long (m)",c.g)}</div>`:""}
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
/* Barre du mode Dessiner : en plein écran l'en-tête n'est plus là, il faut donc pouvoir changer de trou et sortir depuis la carte. */
$("dQuit").onclick=()=>{st.mode=st.dir||"fwd";savePref();render()};
const stepHole=d=>{const bs=[...document.querySelectorAll("#holes button")],i=bs.findIndex(b=>b.dataset.h===st.hole);if(bs.length)bs[(i+d+bs.length)%bs.length].click()};
$("dPrev").onclick=()=>stepHole(-1);$("dNext").onclick=()=>stepHole(1);
$("holes").onclick=e=>{const b=e.target.closest("button");if(b){st.hole=b.dataset.h;openHole()}};
$("course").onchange=e=>{st.course=e.target.value;st.hole=null;showCourse()};
document.querySelector(".mode").onclick=e=>{const b=e.target.closest("button");if(b){st.mode=b.dataset.m;if(st.mode==="fwd"||st.mode==="rev")st.dir=st.mode;savePref();render()}};
$("lSlope").onclick=()=>{st.slope=!st.slope;savePref();render()};
$("lRelief").onclick=()=>{st.relief=!st.relief;savePref();render()};
$("lBase").onclick=()=>{setMix(mixOf()>0?0:1);savePref();render()};
// pendant le glissement on ne touche qu'à l'opacité (fluide) ; le reste de l'écran se met à jour au relâchement
$("lMix").oninput=e=>{setMix(e.target.value/100);applyBase()};
$("lMix").onchange=()=>{savePref();render()};
// colonne des calques repliable : en mode Dessiner elle masque une bande de carte où l'on veut tracer
const syncLay=()=>{document.querySelector(".lay").classList.toggle("min",!!st.layMin);$("lMin").textContent=st.layMin?"Calques":"Masquer";$("lMin").setAttribute("aria-expanded",!st.layMin)};
$("lMin").onclick=()=>{st.layMin=!st.layMin;savePref();syncLay()};syncLay();
// plein écran : sur grand écran, le panneau de droite (Trou, Mon sac, Carnet) se masque pour laisser toute la largeur à la carte
const syncPan=()=>{document.querySelector("main").classList.toggle("full",!!st.panOff);$("lPan").textContent=st.panOff?"Panneau":"Plein écran";$("lPan").setAttribute("aria-pressed",!!st.panOff)};
$("lPan").onclick=()=>{st.panOff=!st.panOff;savePref();syncPan()};syncPan();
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
$("useDisp").onchange=e=>{st.useDisp=e.target.checked;savePref();renderBag();render()};
async function copy(btn,text,label){try{await navigator.clipboard.writeText(text);btn.textContent="Copié"}catch(e){btn.textContent="Copie refusée"}setTimeout(()=>btn.textContent=label,1800)}
$("copy").onclick=()=>{const r=planText(pk(),st.hole);copy($("copy"),r?[C.name+" – "+r.title,...r.lines,...r.reps,r.note].filter(Boolean).join("\n"):"","Copier le plan")};
$("copyAll").onclick=()=>copy($("copyAll"),C.name+"\n\n"+bookText(),"Copier le texte");
$("print").onclick=()=>{renderBook();window.print()};
$("bA6").onclick=()=>{st.book="a6";savePref();render()};$("bA6p").onclick=()=>{st.book="a6p";savePref();render()};$("bA4").onclick=()=>{st.book="a4";savePref();render()};$("a6photo").onchange=e=>{st.a6photo=e.target.checked;savePref();render()};$("a6tee").onchange=e=>{st.tee=e.target.value;savePref();render()};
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
let penSeen=false,stroke=null,lastShape=null;
// ferme un contour ouvert : lissage, puis il devient une surface ; trop court, il est retiré
function closeShape(k,it){if(it.c.length<3){draw[k]=draw[k].filter(x=>x!==it);return}it.c=smoothC(it.c,smoothW());delete it.open}
/* Lissage d'un contour fermé. Le tremblement du stylet fait un à deux mètres : on rééchantillonne le contour tous les mètres,
   on remplace chaque point par la moyenne de ses voisins sur 7 m (deux passes), puis on allège. Un green de 20 m ne rétrécit que de quelques centimètres. */
// La largeur du lissage suit le zoom : tracé de loin, un tremblement de quelques pixels vaut plusieurs mètres.
const smoothW=()=>{const a=map.containerPointToLatLng([0,0]),b=map.containerPointToLatLng([100,0]);return Math.min(40,Math.max(3,24*dist([a.lat,a.lng],[b.lat,b.lng])/100))};
function smoothC(c,win){
  if(c.length<4)return c;const o=c[0],P=c.map(p=>local(o,p)),Q0=[];
  for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length],n=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])));for(let k=0;k<n;k++)Q0.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n])}
  const n=Q0.length,w=Math.min(Math.round((win||7)/2),Math.floor(n/8));if(w<1)return c;let Q=Q0;
  for(let pass=0;pass<2;pass++)Q=Q.map((_,i)=>{let x=0,y=0;for(let k=-w;k<=w;k++){const q=Q[(i+k+n)%n];x+=q[0];y+=q[1]}return[x/(2*w+1),y/(2*w+1)]});
  return L.LineUtil.simplify(Q.map(q=>({x:q[0],y:q[1]})),.25).map(q=>{const r=offs(o,q.x,q.y);return[+r[0].toFixed(6),+r[1].toFixed(6)]});
}
$("tools").innerHTML=["move","hole","ty","tw","green","fairway","bunker","water","tree","pr","py","lr","ly","ob","tee","erase"].map(t=>`<button data-t="${t}">${t in KCOL?`<i style="background:${KCOL[t]}"></i>`:""}${KLAB[t]}</button>`).join("");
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
  if(t.tool==="ty"||t.tool==="tw"){   // départ : un simple toucher, on garde le point où le stylet se lève
    if(e.type==="pointercancel")return;const q=map.containerPointToLatLng(t.px[t.px.length-1]),k=t.tool[1],cur=draw.tees[st.hole]||{};
    undo.push({op:"tee",h:st.hole,k,prev:cur[k]||null});draw.tees[st.hole]={...cur,[k]:[+q.lat.toFixed(6),+q.lng.toFixed(6)]};saveDraw();return}
  if(e.type==="pointercancel"||t.px.length<4)return;
  const xs=t.px.map(p=>p.x),ys=t.px.map(p=>p.y),size=Math.hypot(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));if(size<12)return;
  const toLL=p=>{const q=map.containerPointToLatLng(p);return[+q.lat.toFixed(6),+q.lng.toFixed(6)]};
  if(t.tool==="hole"){
    const pts=L.LineUtil.simplify(t.px,16).map(toLL);if(pts.length<2)return;
    undo.push({op:"hole",h:st.hole,prev:draw.holes[st.hole]||null});draw.holes[st.hole]={pts};
  }else if(LIN[t.tool]){const kk=LIN[t.tool].k;
    /* Hors-limites : une ligne qui reste une ligne. Un trait commencé près du bout d'une ligne existante la prolonge, sinon il en ouvre une autre. */
    const c=L.LineUtil.simplify(t.px,3).map(toLL);if(c.length<2)return;
    const it=draw.ob.find(x=>{if((x.k||"")!==kk)return false;const e=map.latLngToContainerPoint(x.c[x.c.length-1]);return Math.hypot(e.x-t.px[0].x,e.y-t.px[0].y)<60});
    if(it){undo.push({op:"obx",id:it.id,prev:it.c.slice()});it.c=it.c.concat(c)}
    else{const id="t"+Date.now().toString(36)+Math.random().toString(36).slice(2,5);draw.ob.push(kk?{id,c,k:kk}:{id,c});undo.push({op:"add",k:"ob",id})}
  }else{
    /* Un contour reste OUVERT tant que le trait n'est pas revenu à son point de départ : lever le stylet ne ferme plus rien.
       On reprend au point orange (fin du contour) ; un trait commencé ailleurs ferme le contour en cours et en ouvre un autre. */
    const k=t.tool,c=L.LineUtil.simplify(t.px,2.2).map(toLL);if(c.length<2)return;
    const cp=q=>map.latLngToContainerPoint(q);let it=draw[k].find(x=>x.open);
    if(it){const e=cp(it.c[it.c.length-1]);if(Math.hypot(e.x-t.px[0].x,e.y-t.px[0].y)>=60){undo.push({op:"cls",k,id:it.id,prev:it.c.slice()});closeShape(k,it);it=null}}
    if(it){undo.push({op:"ext",k,id:it.id,prev:it.c.slice()});it.c=it.c.concat(c)}
    else{it={id:"t"+Date.now().toString(36)+Math.random().toString(36).slice(2,5),c,open:true};draw[k].push(it);undo.push({op:"add",k,id:it.id})}
    const a0=cp(it.c[0]);let far=false,cut=-1;it.c.forEach((q,n)=>{const p=cp(q),d=Math.hypot(p.x-a0.x,p.y-a0.y);if(d>60)far=true;else if(far&&d<24)cut=n});
    if(cut>0){it.c=it.c.slice(0,cut+1);closeShape(k,it)}
  }
  saveDraw();
}
mapEl.addEventListener("pointerup",endStroke,true);mapEl.addEventListener("pointercancel",endStroke,true);
$("dUndo").onclick=()=>{
  const u=undo.pop();if(!u||!draw)return;
  if(u.op==="add"){const a=draw[u.k],x=a.findIndex(t=>t.id===u.id);if(x>=0)a.splice(x,1)}
  else if(u.op==="del")draw[u.k].push(u.t);
  else if(u.op==="hole"){if(u.prev)draw.holes[u.h]=u.prev;else delete draw.holes[u.h]}
  else if(u.op==="all"){JSON.parse(u.prev).forEach((a,i)=>{draw[KINDS[i]]=a})}
  else if(u.op==="ext"||u.op==="cls"){const x=draw[u.k].find(q=>q.id===u.id);if(x){x.c=u.prev;x.open=true}}
  else if(u.op==="obx"){const x=draw.ob.find(q=>q.id===u.id);if(x)x.c=u.prev}
  else if(u.op==="tee"){const c=draw.tees[u.h]||{};if(u.prev)c[u.k]=u.prev;else delete c[u.k];draw.tees[u.h]=c}
  else if(u.op==="hide")draw.hide=draw.hide.filter(x=>x!==u.key);
  else if(u.op==="show")draw.hide.push(u.key);
  saveDraw();
};
const closeAll=()=>{let n=0;for(const k of KINDS)for(const x of draw[k].slice())if(x.open){undo.push({op:"cls",k,id:x.id,prev:x.c.slice()});closeShape(k,x);n++}return n};
$("dClose").onclick=()=>{if(draw&&closeAll())saveDraw()};
$("dSmooth").onclick=()=>{   // repasse un lissage sur tous les contours déjà tracés de ce parcours (ceux d'avant le lissage automatique)
  if(!draw)return;undo.push({op:"all",prev:JSON.stringify(KINDS.map(k=>draw[k]))});for(const k of KINDS)for(const x of draw[k])if(!x.open)x.c=smoothC(x.c,smoothW());lastShape=null;saveDraw();
};
$("dExp").onclick=()=>{   // traces.json = tous les parcours, à déposer dans site/ du dépôt
  if(draw&&closeAll())saveDraw();
  const all=drawAll(),courses={...((TRACES&&TRACES.courses)||{})};
  for(const k in all){const d=all[k],o={updated:d.updated||0,holes:d.holes||{},hide:d.hide||[],tees:d.tees||{},ob:d.ob||[]};for(const kd of KINDS)o[kd]=d[kd]||[];if(KINDS.some(kd=>o[kd].length)||o.ob.length||Object.keys(o.holes).length||o.hide.length||Object.keys(o.tees).length||courses[k])courses[k]=o}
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

/* ---------- plan proposé ----------
   L'app propose un plan de jeu, Hugo le corrige. Le principe, en mots :
   - pour chaque coup, on essaie chaque club du sac et plusieurs visées (sur la ligne du trou, un peu à gauche, un peu à droite) ;
   - on pose la dispersion du club sur la cible et on regarde où finit la balle : fairway, rough, bunker, arbres, pénalité, hors-limites ;
   - chaque terrain coûte en moyenne une fraction de coup (PEN) ; on ajoute un petit malus si la balle s'arrête dans une forte pente ou sans vue sur le green ;
   - on garde l'enchaînement de coups qui coûte le moins jusqu'au trou, en comptant ce que vaut ce qu'il reste à jouer.
   L'app ne connaît que ce qui est tracé : un bois non tracé n'est pour elle que « loin du fairway ». */
const PEN={ob:2,pen:1.1,tree:.6,bunker:.45,far:.7,mid:.35,rough:.15,fw:0,green:0};          // coût moyen, en coups, de finir là sur un coup de placement
const AFTER={green:2,fw:2.5,rough:2.7,mid:2.9,bunker:3,far:3.2,tree:3.3,pen:3.7,ob:4.3};    // coups restants en moyenne après une attaque de green qui finit là
const FARG=.004;   // une attaque de green coûte aussi par sa longueur : même sur le green, on finit plus loin du trou avec un fer 5 qu'avec un wedge (0,4 coup par 100 m)
const WNAME={ob:"hors-limites",pen:"pénalité",tree:"arbres",bunker:"bunker",far:"loin du fairway",mid:"rough épais",rough:"rough"};
const SNAME={g:"à gauche",d:"à droite",c:"court",l:"long"};
const teeOnly=c=>c.id==="dr"||/driver/i.test(c.n);   // le driver ne se joue que sur un tee : jamais proposé depuis le fairway
const obsFrom=a=>feat.ob.filter(f=>inBB(a,f.bb,.006)).map(f=>({ob:!linOf(f).k,q:f.c.map(z=>local(a,z))}));   // lignes de piquets vues depuis le point de frappe
function whereIs(p,a,obs){
  // hors-limites et lignes de pénalité : une ligne ne dit pas quel côté est dehors, on compte les traversées depuis le point de frappe (impair = dehors)
  const w=local(a,p);let nO=0,nP=0;
  for(const o of obs)for(let i=1;i<o.q.length;i++)if(segX([0,0],w,o.q[i-1],o.q[i])!=null){if(o.ob)nO++;else nP++}
  if(nO%2)return"ob";if(nP%2)return"pen";
  const inK=k=>feat[k].some(f=>inBB(p,f.bb,0)&&pip(p,f.c));
  if(inK("water")||inK("pr")||inK("py"))return"pen";
  if(inK("green"))return"green";if(inK("bunker"))return"bunker";if(inK("tree"))return"tree";if(inK("fairway"))return"fw";
  // hors fairway : plus on s'en éloigne, plus c'est cher (rien n'est tracé là : bois, hautes herbes, autre trou)
  let m=1e9;for(const k of["fairway","green"])for(const f of feat[k]){if(!inBB(p,f.bb,.0006))continue;const q=f.c.map(z=>local(p,z));
    for(let i=0;i<q.length;i++){const A=q[i],B=q[(i+1)%q.length],ex=B[0]-A[0],ey=B[1]-A[1],t=Math.max(0,Math.min(1,-(A[0]*ex+A[1]*ey)/((ex*ex+ey*ey)||1)));m=Math.min(m,Math.hypot(A[0]+ex*t,A[1]+ey*t))}}
  return m<=20?"rough":m<=40?"mid":"far";
}
/* Où finit la balle : part de la dispersion par terrain, au total (sh) et par côté (side : g, d, c, l). fine = plus de points, pour le plan retenu. */
function spread(s,fine){
  const c=s.club,[dx,dy]=local(s.a,s.b),n=Math.hypot(dx,dy)||1,ux=dx/n,uy=dy/n,rx=uy,ry=-ux,obs=s.obs||(s.obs=obsFrom(s.a)),sh={},side={g:{},d:{},c:{},l:{}},on=DISP(),ks=on?dScale(s):1,D=on?{l:+c.l||0,r:+c.r||0,s:+c.s||0,g:+c.g||0}:{l:8,r:8,s:10,g:10};let W=0;   // sans dispersion : marge fixe de 8 m de côté et 10 m en long
  const add=(p,w,sd)=>{const k=whereIs(p,s.a,obs);sh[k]=(sh[k]||0)+w;W+=w;if(sd){side[sd][k]=(side[sd][k]||0)+w;side[sd]._=(side[sd]._||0)+w}};
  add(s.b,1.5);
  for(const[fr,w]of!on?[[1,.5]]:fine?[[.3,1.2],[.55,1.1],[.8,.8],[1,.4]]:[[.45,1.2],[.9,.7]])for(let t=0;t<360;t+=!on?90:fine?20:45){const ct=Math.cos(t*RAD),sn=Math.sin(t*RAD),lat=ks*fr*ct*(ct>=0?D.r:D.l),al=ks*fr*sn*(sn>=0?D.g:D.s);
    add(offs(s.b,rx*lat+ux*al,ry*lat+uy*al),w,Math.abs(ct)>=Math.abs(sn)-1e-9?(ct>0?"d":"g"):(sn>0?"l":"c"))}
  for(const k in sh)sh[k]/=W;
  // la balle vole jusqu'au « vol » du club puis roule : si elle retombe dans une pénalité ou un bunker, elle y reste
  const cp=offs(s.a,ux*n*cyOf(c)/c.d,uy*n*cyOf(c)/c.d),ck=whereIs(cp,s.a,obs);
  return{sh,side,carry:ck==="pen"||ck==="ob"||ck==="bunker"?ck:null};
}
const costOf=(sp,T)=>{let v=0;for(const k in sp.sh)v+=sp.sh[k]*T[k];return v};
function sees(a,b){   // voit-on le drapeau depuis a ? (sol nu, yeux à 1,65 m, drapeau à 2 m)
  const za=elev(...a),zb=elev(...b);if(za==null||zb==null)return true;const d=dist(a,b),n=Math.max(2,Math.round(d/8));
  for(let i=1;i<n;i++){const t=i/n,z=elev(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);if(z!=null&&z>za+1.65+(zb+2-za-1.65)*t)return false}return true;
}
const lieOf=p=>{const g=grad(p,5);if(!g)return 0;const s=Math.hypot(g[0],g[1])*100;return s>=14?.5:s>=10?.3:s>=7?.12:0};   // jouer le coup suivant dans une forte pente coûte : un demi-coup au-delà de 14 %
/* Ce qu'il faut éviter sur un coup, et où rater : le côté de la dispersion qui coûte le plus, celui qui coûte le moins. */
function avoidOf(s,onGreen){
  if(!feat||!s.club)return{};const sp=spread(s,true),T=onGreen?AFTER:PEN,base=onGreen?2:0,c={};
  // par côté : v = coût moyen de rater de ce côté ; hv = la part due à un vrai danger (le simple rough n'en est pas un)
  for(const sd in sp.side){const o=sp.side[sd];if(!o._)continue;let v=0,hv=0,top=null,tv=0;for(const k in o){if(k==="_")continue;const x=o[k]/o._*(T[k]-base);v+=x;if(WNAME[k]&&k!=="rough"){hv+=x;if(x>tv){tv=x;top=k}}}c[sd]={v,hv,top}}
  const ks=Object.keys(c);if(!ks.length)return{};const worst=ks.reduce((a,b)=>c[b].hv>c[a].hv?b:a),best=ks.reduce((a,b)=>c[b].v<c[a].v?b:a),out={sp};
  if(c[worst].hv>=.08&&c[worst].top)out.avoid=SNAME[worst]+" ("+WNAME[c[worst].top]+")";
  if(out.avoid&&best!==worst&&c[worst].v-c[best].v>=.1)out.miss=SNAME[best];
  return out;
}
function proposePlan(h){
  const o=feat&&feat.holes[h];if(!o||!o.pts||o.pts.length<2)return null;
  const pol=st.drv||"never",cl=usable().filter(c=>pol!=="never"||!teeOnly(c));if(!cl.length)return null;   // driver « jamais » par défaut : en l'état, Hugo ne le joue pas
  const OFF=DISP()?[-16,-8,0,8,16]:[0];   // sans dispersion, pas de visée décalée : la cible est sur la ligne du trou
  const tz=(feat.tees&&feat.tees[h])||{},tk=st.tee==="w"?"w":"y",tee=tz[tk]&&dist(tz[tk],o.pts[0])<TEEMAX?tz[tk]:o.pts[0];
  // chemin du trou : du départ au centre du green
  let gp=null,gd=35;const end=o.pts[o.pts.length-1];for(const f of feat.green){const d=dist(cen(f.c),end);if(d<gd){gd=d;gp=f.c}}
  const G=gp?cen(gp):end,path=[tee].concat(o.pts.slice(1,-1),[G]),acc=[0];for(let i=1;i<path.length;i++)acc.push(acc[i-1]+dist(path[i-1],path[i]));
  const LT=acc[acc.length-1];if(LT<40)return null;
  const at=(s,off)=>{s=Math.max(0,Math.min(LT,s));let i=1;while(i<path.length-1&&acc[i]<s)i++;const a=path[i-1],[dx,dy]=local(a,path[i]),n=Math.hypot(dx,dy)||1,t=s-acc[i-1];return offs(a,dx/n*t+dy/n*(off||0),dy/n*t-dx/n*(off||0))};   // off > 0 = à droite de la ligne
  const sOf=p=>{let bs=0,bd=1e9;for(let s=0;s<=LT;s+=4){const d=dist(p,at(s));if(d<bd){bd=d;bs=s}}return bs};
  const zG=elev(...G);
  // cibles sur le green : le centre, et quatre points à mi-chemin du bord (gauche, droite, avant, fond) s'ils sont sur le green
  const aims=p=>{const out=[G];if(!gp)return out;const[dx,dy]=local(p,G),n=Math.hypot(dx,dy)||1,ux=dx/n,uy=dy/n;
    for(const[la,al]of[[-1,0],[1,0],[0,-1],[0,1]]){let r=0;for(let t=2;t<40;t+=2){if(!pip(offs(G,(uy*la+ux*al)*t,(-ux*la+uy*al)*t),gp))break;r=t}if(r>=6)out.push(offs(G,(uy*la+ux*al)*r*.5,(-ux*la+uy*al)*r*.5))}return out};
  const shot=(a,b,c,obs)=>({a,b,club:c,d:dist(a,b),obs});
  const approach=(p,all,obs)=>{   // meilleure attaque du green depuis p, ou null si aucun club n'y arrive
    const zp=elev(...p);let best=null;obs=obs||obsFrom(p);
    for(const b of all&&DISP()?aims(p):[G]){const d=dist(p,b),dh=zp!=null&&zG!=null?zG-zp:null;let e=null;for(const c of cl){if(p!==tee&&teeOnly(c))continue;const x=pickClub(d,dh,c.id);if(!e||Math.abs(x.diff)<Math.abs(e.diff))e=x}
      if(!e||!e.club||e.D<(e.pl==null?d:e.pl)-8)continue;
      const s=shot(p,b,e.club,obs),sp=spread(s,all),v=1+costOf(sp,AFTER)+(sp.carry?PEN[sp.carry]*.6:0)+FARG*d;if(!best||v<best.cost)best={cost:v,shots:[s]}}
    return best};
  // cible d'un coup de placement : le point de la ligne du trou que ce club atteint, dénivelé compris
  const target=(p,s0,c,off)=>{const D=c.d*adjF(),zp=elev(...p);let s=s0+D,q=null;for(let i=0;i<3;i++){q=at(s,off);const zq=elev(...q),pl=dist(p,q)+(zp!=null&&zq!=null?(zq-zp)*kOf(c):0);s+=D-pl}
    return s>=LT-12||s<=s0+20?null:{q:at(s,off),s}};
  const maxLay=LT<230?1:LT<560?2:3;   // coups de placement permis avant l'attaque du green
  function best(p,s0,depth){
    const obs=obsFrom(p);let out=approach(p,false,obs);
    if(depth<maxLay)for(const c of cl){if(teeOnly(c)||c.d*adjF()<Math.max(60,(LT-s0)*.3))continue;   // un coup trop court pour ce qu'il reste n'est pas un placement
      for(const off of depth?[0]:OFF){const t=target(p,s0,c,off);if(!t)continue;
        const s=shot(p,t.q,c,obs),sp=spread(s,false),v=1+costOf(sp,PEN)+(sp.carry?PEN[sp.carry]*.6:0)+lieOf(t.q)+(dist(t.q,G)>60&&!sees(t.q,G)?.12:0);
        if(out&&v+3.1>=out.cost)continue;   // même suivi d'une attaque parfaite (un coup et deux putts), ce placement ne ferait pas mieux
        const r=best(t.q,t.s,depth+1);if(!r)continue;if(!out||v+r.cost<out.cost)out={cost:v+r.cost,shots:[s].concat(r.shots)}}}
    if(!out&&depth>=maxLay)out={cost:3.3+.0095*dist(p,G),shots:[]};   // green hors de portée après les placements permis : estimation, sans coups
    return out}
  // par premier club : ce que coûterait le trou en partant avec lui (pour expliquer le choix)
  /* Choix du premier coup. Le calcul donne souvent des écarts minuscules entre deux clubs : plutôt que de laisser le hasard trancher,
     on applique des règles lisibles, qui sont celles de Hugo (bois 5 = club sans question, driver seulement quand il n'y a pas de risque) :
     - à moins de 0,05 coup d'écart, on garde le club le plus long hors driver ;
     - le driver (réglage « prudent ») ne sort que si sa dispersion ne touche presque rien d'autre que du fairway ou du rough proche,
       et s'il fait gagner au moins 0,1 coup. « libre » : dès qu'il fait mieux. « jamais » : jamais. */
  const obs0=obsFrom(tee),byClub={},lieS=s=>{const[dx,dy]=local(s.a,s.b),n=Math.hypot(dx,dy)||1,c=s.club;return(lieOf(s.b)+lieOf(offs(s.b,-dx/n*(+c.s||0)*.5,-dy/n*(+c.s||0)*.5))+lieOf(offs(s.b,dx/n*(+c.g||0)*.5,dy/n*(+c.g||0)*.5)))/3};
  const direct=approach(tee,true,obs0);let drvSp=null;
  for(const c of cl){if(c.d*adjF()<Math.max(60,LT*.3))continue;for(const off of OFF){const t=target(tee,0,c,off);if(!t)continue;
    const s=shot(tee,t.q,c,obs0),sp=spread(s,true),v=1+costOf(sp,PEN)+(sp.carry?PEN[sp.carry]*.6:0)+lieS(s)+(dist(t.q,G)>60&&!sees(t.q,G)?.12:0),r=best(t.q,t.s,1);if(!r||!r.shots.length)continue;
    const tot=v+r.cost;if(!byClub[c.id]||tot<byClub[c.id].cost)byClub[c.id]={cost:tot,shots:[s].concat(r.shots),sp,c,lie:lieS(s),blind:dist(t.q,G)>60&&!sees(t.q,G)}}}
  const lay=Object.values(byClub).filter(x=>!teeOnly(x.c)),dr=Object.values(byClub).find(x=>teeOnly(x.c));let plan=null,drvNote="";
  if(lay.length){const m=Math.min(...lay.map(x=>x.cost));plan=lay.filter(x=>x.cost<=m+.05).sort((a,b)=>b.c.d-a.c.d)[0]}
  if(dr){const sh=dr.sp.sh,pen=(sh.ob||0)+(sh.pen||0),wild=(sh.mid||0)+(sh.far||0)+(sh.tree||0)+(sh.bunker||0),gain=plan?plan.cost-dr.cost:1,pc=x=>Math.round(x*100)+" %";
    if(pol==="safe"&&pen>.03)drvNote="Pas de driver : son arrivée est trop près d'une pénalité ou d'un hors-limites.";
    else if(pol==="safe"&&wild>.1)drvNote="Pas de driver : son arrivée est trop près d'un bunker, d'arbres, ou trop loin du fairway.";
    else if(gain<(pol==="safe"?.1:.001))drvNote=gain>0?`Pas de driver : il ne ferait gagner que ${gain.toFixed(2).replace(".",",")} coup en moyenne.`:"Pas de driver : il ne rapporte rien ici (arrivée dans la pente ou coup suivant moins bon).";
    else{plan=dr;drvNote=`Driver : arrivée dégagée, et il fait gagner environ ${gain.toFixed(1).replace(".",",")} coup.`}}
  // un club plus court que le plus long disponible a été retenu au départ : dire pourquoi
  if(plan&&!teeOnly(plan.c)&&!drvNote){const lg=lay.slice().sort((a,b)=>b.c.d-a.c.d)[0];if(lg&&lg.c!==plan.c){const sh=lg.sp.sh,bad=Object.keys(sh).filter(k=>PEN[k]>=.45&&sh[k]>=.15).sort((a,b)=>sh[b]*PEN[b]-sh[a]*PEN[a])[0];
    drvNote=`${plan.c.n} au départ plutôt que ${lg.c.n} : avec le ${lg.c.n}, la balle arrive ${bad?(bad==="ob"?"près du hors-limites":bad==="pen"?"près d'une zone à pénalité":bad==="bunker"?"près d'un bunker":bad==="tree"?"près des arbres":"loin du fairway"):lg.lie>=.12?"dans une forte pente":lg.blind?"sans vue sur le green":"à une moins bonne distance pour le coup suivant"}.`}}
  if(direct&&(!plan||direct.cost<=plan.cost+.05)){plan=direct;drvNote=""}   // le green est à portée du départ : on l'attaque
  if(!plan||!plan.shots.length)return null;
  // dernier coup : on reprend l'attaque avec toutes les cibles possibles sur le green
  const S=plan.shots,la=S[S.length-1],fin=approach(la.a,true);if(fin)S[S.length-1]=fin.shots[0];
  // explication du premier coup : le club plus long écarté, et pourquoi
  const why=drvNote&&S.length>1?[drvNote]:[];
  return{pts:[{la:tee[0],lo:tee[1],c:null}].concat(S.map(s=>({la:s.b[0],lo:s.b[1],c:s.club.id}))),cost:plan.cost,why};
}

/* Bouton « Proposer un plan » (onglet Trou) : remplace le plan du trou par la proposition, après confirmation s'il y en a déjà un. */
$("drv").value=st.drv||"never";$("drv").onchange=e=>{st.drv=e.target.value;savePref()};
$("prop").onclick=()=>{const b=$("prop");
  if(plan.pts.length>1&&!b.dataset.arm){b.dataset.arm=1;b.textContent="Confirmer : remplacer mon plan";setTimeout(()=>{delete b.dataset.arm;b.textContent="Proposer un plan"},4000);return}
  delete b.dataset.arm;b.textContent="Proposer un plan";const r=proposePlan(st.hole);
  if(!r){$("propS").textContent=osmHole()?"Pas de proposition possible : vérifie le sac (distances) et la ligne du trou.":"Trace d'abord la ligne du trou en mode Dessiner.";return}
  plan.pts=r.pts;persist();frame();
  $("propS").textContent=`Plan proposé depuis les départs ${TEE[st.tee==="w"?"w":"y"].n} : ${r.pts.length-1} coup${r.pts.length>2?"s":""} jusqu'au green. ${r.why.join(" ")} Déplace les points sur la carte pour corriger.`};
/* Carnet : proposer un plan pour chaque trou qui n'en a pas. Les plans déjà faits ne sont pas touchés. */
$("propAll").onclick=()=>{let n=0,k=0;for(const hh of C.groups.flatMap(g=>g.ids)){const key=C.key+"_"+hh,p=plans[key];if(p&&p.pts&&p.pts.length>1)continue;const r=proposePlan(hh);if(!r){if(feat.holes[hh])k++;continue}
    plans[key]={pts:r.pts,reps:(p&&p.reps)||[],note:(p&&p.note)||"",updated:Date.now()};n++}
  ls.set("gp2-plans",plans);$("propAllS").textContent=n?`${n} plan${n>1?"s":""} proposé${n>1?"s":""}.${k?` ${k} trou${k>1?"s":""} sans proposition.`:""} Corrige-les trou par trou dans l'onglet Trou.`:"Tous les trous tracés ont déjà un plan.";openHole(true)};

/* ---------- export / import des données ---------- */
$("exp").onclick=()=>{
  const blob=new Blob([JSON.stringify({app:"plan-de-parcours",version:1,exported:new Date().toISOString(),bag,plans,draw:drawAll()},null,1)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="plan-de-parcours-donnees.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
$("impB").onclick=()=>$("imp").click();
$("imp").onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const d=JSON.parse(await f.text());
    if(d.app==="plan-de-parcours-traces"&&d.courses&&typeof d.courses==="object"){   // fichier « Exporter les tracés » : même règle que le reste, le plus récent gagne
      const all=drawAll();let m=0;for(const k in d.courses)if(!all[k]||(d.courses[k].updated||0)>(all[k].updated||0)){all[k]={...d.courses[k],base:(all[k]&&all[k].base)||0,dirty:true};m++}
      ls.set("gp2-draw",all);if(C){initDraw();rebuildFeat();openHole(true)}
      $("impS").textContent=m?`Tracés importés pour ${m} parcours.`:"Les tracés de cet appareil sont déjà plus récents : rien n'a été remplacé.";e.target.value="";return}
    if(d.app!=="plan-de-parcours"||typeof d.plans!=="object")throw 0;
    let n=0;for(const k in d.plans){const v=d.plans[k],l=plans[k];if(!l||(v.updated||0)>(l.updated||0)){plans[k]=v;n++}}
    if(d.bag&&Array.isArray(d.bag.clubs)&&(d.bag.updated||0)>=(bag.updated||0))bag=d.bag;
    if(d.draw&&typeof d.draw==="object"){const all=drawAll();for(const k in d.draw)if(!all[k]||(d.draw[k].updated||0)>(all[k].updated||0))all[k]=d.draw[k];ls.set("gp2-draw",all);if(C){initDraw();rebuildFeat()}}
    ls.set("gp2-plans",plans);ls.set("gp2-bag",bag);renderBag();openHole(true);
    $("impS").textContent=`Import terminé : ${n} trou${n>1?"s":""} ajouté${n>1?"s":""} ou mis à jour.`;
  }catch(err){$("impS").textContent="Ce fichier n'est pas un export de Plan de parcours."}
  e.target.value="";
};
}
