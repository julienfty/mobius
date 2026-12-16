/* MOBIUS — images dans les documents TEXTE (pas dans les scénarios).
   Deux façons de placer une image :
   · « dans le texte » : à gauche / au centre / à droite, le texte passe autour ou en dessous ;
   · « libre » (tableau blanc) : n'importe où sur la page, même sans texte ; l'image reste DERRIÈRE le texte.
   Dans les deux cas le texte n'est jamais caché. Stockage : doc.images (une fois par image) ; le HTML du document ne contient que data-iid. */
(()=>{
'use strict';
const MAXD=1400, WARN=4e6, HARD=10e6, MINW=8, FREEW=35, PAGEH=1056;
const store=new Map(), urls=new Map(), grips=new Map();
let ui=null, gl=null, sel=null, drag=null, rs=null, inited=false, scrollTimer=null, lastX=0, lastY=0, raf=0;
const isText=()=>typeof docType!=='undefined'&&docType==='text'&&typeof docReady!=='undefined'&&docReady;
const page=()=>document.getElementById('ed-page');
const rid=()=>Math.random().toString(36).slice(2,10);
const toast=m=>{try{showToast(m)}catch(e){console.log(m)}};
const can=()=>{try{return canEdit()}catch(e){return false}};
const isFree=f=>f.dataset.side==='free';
const pct=f=>parseFloat(f.style.width)||50;

function toBlob(d){const [h,b]=d.split(','),m=/data:([^;]+)/.exec(h);const bin=atob(b),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return new Blob([u],{type:m?m[1]:'image/jpeg'});}
function dataOf(id){return store.get(id)||(typeof doc!=='undefined'&&doc&&doc.images&&doc.images[id])||null;}
function urlFor(id){if(urls.has(id))return urls.get(id);const d=dataOf(id);if(!d)return null;const u=URL.createObjectURL(toBlob(d));urls.set(id,u);return u;}
function strip(html){return String(html).replace(/(<img\b[^>]*?)\s+src="blob:[^"]*"/g,'$1').replace(/\s+data-drag="[^"]*"/g,'').replace(/\s*opacity:\s*\.3;?/g,'');}
function hydrate(root){
  (root||page()).querySelectorAll('img[data-iid]').forEach(img=>{
    const u=urlFor(img.dataset.iid);if(u&&img.getAttribute('src')!==u)img.setAttribute('src',u);
    img.draggable=false;
    if(!img._l){img._l=1;img.addEventListener('load',()=>{try{renderSide()}catch(e){}fit();schedule();});}
  });
}
function gc(){
  if(typeof doc==='undefined'||!doc)return;
  const ids=new Set(),scan=h=>String(h||'').replace(/data-iid="([^"]+)"/g,(m,i)=>{ids.add(i);return m;});
  scan(doc.html);(doc.versions||[]).forEach(v=>scan(v.html));
  const im=doc.images||(doc.images={});
  ids.forEach(i=>{if(!im[i]&&store.has(i))im[i]=store.get(i);});
  Object.keys(im).forEach(i=>{if(!ids.has(i))delete im[i];});
  if(!Object.keys(im).length)delete doc.images;
}
const total=()=>{const im=(typeof doc!=='undefined'&&doc&&doc.images)||{};return Object.values(im).reduce((t,d)=>t+d.length,0);};

/* ---------- géométrie ---------- */
function contentW(){const p=page(),cs=getComputedStyle(p);return p.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);}
const basis=f=>isFree(f)?page().clientWidth:contentW();   // 100 % = largeur de la boîte de rendu (libre) ou du texte (dans le texte)
function setPos(f,x,y){const w=pct(f);x=Math.max(0,Math.min(100-w,x));y=Math.max(0,y);f.style.left=x.toFixed(2)+'%';f.style.top=Math.round(y)+'px';}
function fit(){   // la page grandit pour contenir les images libres (même tout en bas)
  const p=page();if(!p)return;let h=0;
  p.querySelectorAll('.ed-fig[data-side="free"]').forEach(f=>{h=Math.max(h,f.offsetTop+f.offsetHeight);});
  p.style.minHeight=h?Math.max(PAGEH,h+60)+'px':'';
}
function toFree(f){
  const p=page(),pr=p.getBoundingClientRect(),r=f.getBoundingClientRect(),cw=p.clientWidth;
  const x=(r.left-pr.left-p.clientLeft)/cw*100,y=r.top-pr.top-p.clientTop;
  f.dataset.side='free';f.style.width=Math.min(100,r.width/cw*100).toFixed(1)+'%';setPos(f,x,y);fit();
}
function flowChildren(skip){return [...page().children].filter(c=>c!==skip&&c.dataset.side!=='free');}
function beforeAt(y,skip){for(const c of flowChildren(skip)){const r=c.getBoundingClientRect();if(y<r.top+r.height/2)return c;}return null;}
function toFlow(f,side){
  const r=f.getBoundingClientRect(),p=page(),cw=contentW();
  let w=r.width/cw*100;if(side!=='center'&&w>60)w=45;
  const ref=beforeAt(r.top+r.height/2,f);
  f.style.left='';f.style.top='';f.dataset.side=side;f.style.width=Math.min(100,w).toFixed(1)+'%';
  p.insertBefore(f,ref);fit();
}

/* ---------- import : redimensionne et compresse ---------- */
async function compress(file){
  let bmp;
  try{bmp=await createImageBitmap(file);}catch(e){bmp=await new Promise((res,rej)=>{const u=URL.createObjectURL(file),i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=u;});}
  let w=bmp.width||bmp.naturalWidth||800,h=bmp.height||bmp.naturalHeight||600;
  const k=Math.min(1,MAXD/Math.max(w,h));w=Math.max(1,Math.round(w*k));h=Math.max(1,Math.round(h*k));
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});
  x.drawImage(bmp,0,0,w,h);
  let alpha=false;
  if(/png|gif|webp|svg/.test(file.type)){const d=x.getImageData(0,0,w,h).data;for(let i=3;i<d.length;i+=4){if(d[i]<250){alpha=true;break;}}}
  if(!alpha){const t=document.createElement('canvas');t.width=w;t.height=h;const y=t.getContext('2d');y.fillStyle='#fff';y.fillRect(0,0,w,h);y.drawImage(c,0,0);return{data:t.toDataURL('image/jpeg',.82),w,h};}
  return{data:c.toDataURL('image/png'),w,h};
}
function makeFig(iid,side,w,alt){
  const f=document.createElement('figure');f.className='ed-fig';f.dataset.iid=iid;f.dataset.side=side;f.contentEditable='false';f.style.width=w+'%';
  const i=document.createElement('img');i.dataset.iid=iid;i.alt=alt||'';i.draggable=false;f.appendChild(i);return f;
}
function topChild(n){const p=page();while(n&&n.parentNode!==p)n=n.parentNode;return n&&n.parentNode===p?n:null;}
function caretBlock(){try{return topChild(getRange().startContainer);}catch(e){return null;}}
async function addFiles(files,at){
  if(!isText()||!can())return;
  const list=[...files].filter(f=>/^image\//.test(f.type));
  if(!list.length){toast('Aucune image dans ce que tu as déposé.');return;}
  let last=null,n=0;
  for(const f of list){
    if(f.size>25e6){toast('Une image est trop lourde (25 Mo maximum).');continue;}
    let r;try{r=await compress(f);}catch(e){console.error(e);toast('Impossible de lire cette image.');continue;}
    if(total()+r.data.length>HARD){toast('Trop d’images dans ce document (limite atteinte). Supprime-en ou réduis-les.');break;}
    const id=rid();store.set(id,r.data);(doc.images||(doc.images={}))[id]=r.data;
    const p=page(),alt=f.name.replace(/\.[^.]+$/,'');let fig;
    if(at){   // déposée à la souris : posée exactement là (libre)
      fig=makeFig(id,'free',FREEW,alt);p.appendChild(fig);
      const pr=p.getBoundingClientRect(),cw=p.clientWidth;
      setPos(fig,(at.x-pr.left-p.clientLeft)/cw*100-FREEW/2+n*3,at.y-pr.top-p.clientTop-30+n*30);n++;
    }else{    // bouton / collage : insérée dans le texte, au centre, sous le paragraphe en cours
      fig=makeFig(id,'center',60,alt);
      const ref=last?last.nextSibling:(()=>{const b=caretBlock();return b?b.nextSibling:null;})();p.insertBefore(fig,ref);
    }
    last=fig;hydrate(fig);
  }
  if(last){fit();try{afterEdit();}catch(e){}select(last);if(total()>WARN)toast('Ce document contient beaucoup d’images : l’enregistrement peut devenir lent.');}
}
function pick(){
  if(!isText()){toast('Les images ne sont disponibles que dans les documents texte.');return;}
  if(!can())return;
  const i=document.createElement('input');i.type='file';i.accept='image/*';i.multiple=true;
  i.onchange=()=>{if(i.files.length)addFiles(i.files,null);};i.click();
}

/* ---------- sélection, barre flottante, poignées ---------- */
function buildUI(){
  if(ui)return;ui=document.createElement('div');ui.id='ed-img-ui';
  const b=(a,ic,t)=>`<button type="button" data-a="${a}" title="${t}" aria-label="${t}" onmousedown="event.preventDefault()"><i class="fa-solid ${ic}"></i></button>`;
  ui.innerHTML=`<div class="fr"></div><div class="bar">${b('left','fa-align-left','Dans le texte, à gauche (le texte passe à droite)')}${b('center','fa-align-center','Dans le texte, au centre')}${b('right','fa-align-right','Dans le texte, à droite (le texte passe à gauche)')}${b('free','fa-up-down-left-right','Placer librement n’importe où (derrière le texte)')}<span class="sep"></span>${b('minus','fa-minus','Plus petite')}${b('plus','fa-plus','Plus grande')}<span class="sep"></span>${b('del','fa-trash','Supprimer l’image')}</div><div class="hd" title="Redimensionner"></div>`;
  document.body.appendChild(ui);
  ui.querySelector('.bar').addEventListener('click',e=>{const a=e.target.closest('button');if(!a||!sel)return;act(a.dataset.a);});
  ui.querySelector('.hd').addEventListener('pointerdown',startResize);
}
function select(f){
  buildUI();
  if(!f||!can()||!isText()){sel=null;ui.style.display='none';return;}
  sel=f;try{const r=document.createRange();r.selectNode(f);const s=getSelection();s.removeAllRanges();s.addRange(r);page().focus({preventScroll:true});}catch(e){}
  pos();
}
function syncGrips(){
  if(!gl){gl=document.createElement('div');gl.id='ed-img-grips';document.body.appendChild(gl);}
  const figs=(isText()&&can()&&page())?[...page().querySelectorAll('.ed-fig[data-side="free"]')]:[];
  grips.forEach((g,f)=>{if(!figs.includes(f)){g.remove();grips.delete(f);}});
  figs.forEach(f=>{
    let g=grips.get(f);
    if(!g){g=document.createElement('button');g.type='button';g.className='grip';g.title='Déplacer l’image';g.setAttribute('aria-label','Déplacer l’image');g.innerHTML='<i class="fa-solid fa-up-down-left-right"></i>';
      g.addEventListener('pointerdown',e=>{e.stopPropagation();beginDrag(f,e);});gl.appendChild(g);grips.set(f,g);}
    const r=f.getBoundingClientRect(),vis=r.bottom>0&&r.top<innerHeight&&!(drag&&drag.on);
    g.style.display=vis?'flex':'none';g.style.left=(r.left+6)+'px';g.style.top=(r.top+6)+'px';
  });
}
function pos(){
  syncGrips();if(!ui)return;
  if(!sel||!sel.isConnected||!isText()||(drag&&drag.on)){ui.style.display='none';return;}
  const r=sel.getBoundingClientRect();
  if(r.bottom<0||r.top>innerHeight){ui.style.display='none';return;}
  Object.assign(ui.style,{display:'block',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  ui.classList.toggle('below',r.top<64);
  ui.querySelector('.hd').classList.toggle('l',sel.dataset.side==='right');
  ui.querySelectorAll('.bar button[data-a]').forEach(x=>x.classList.toggle('on',x.dataset.a===sel.dataset.side));
}
function schedule(){if(raf)return;raf=requestAnimationFrame(()=>{raf=0;pos();});}
function act(a){
  const f=sel;if(!f)return;
  if(a==='del'){sel=null;ui.style.display='none';f.remove();fit();commit();return;}
  if(a==='free'){if(!isFree(f))toFree(f);}
  else if(a==='left'||a==='center'||a==='right'){if(isFree(f))toFlow(f,a);else{f.dataset.side=a;if(a!=='center'&&pct(f)>60)f.style.width='45%';}}
  else{
    const maxP=isFree(f)?100-(parseFloat(f.style.left)||0):100;
    f.style.width=Math.max(MINW,Math.min(maxP,pct(f)+(a==='plus'?10:-10)))+'%';
  }
  fit();commit();
}
function commit(){try{afterEdit();}catch(e){console.error(e);}requestAnimationFrame(pos);}

/* ---------- redimensionner ---------- */
function startResize(e){
  if(!sel)return;e.preventDefault();e.stopPropagation();
  rs={f:sel,x0:e.clientX,w0:sel.getBoundingClientRect().width,dir:sel.dataset.side==='right'?-1:1,cw:basis(sel)};
  document.addEventListener('pointermove',onResize);
  document.addEventListener('pointerup',()=>{document.removeEventListener('pointermove',onResize);if(rs){rs=null;fit();commit();}},{once:true});
}
function onResize(e){
  if(!rs)return;const f=rs.f,maxP=isFree(f)?100-(parseFloat(f.style.left)||0):100;
  const w=rs.w0+rs.dir*(e.clientX-rs.x0);f.style.width=Math.max(MINW,Math.min(maxP,w/rs.cw*100)).toFixed(1)+'%';fit();pos();
}

/* ---------- déplacement libre (comme un tableau blanc) ---------- */
function onDown(e){
  if(!isText())return;
  const f=e.target.closest&&e.target.closest('.ed-fig');
  if(!f||!page().contains(f)){if(!(e.target.closest&&e.target.closest('#ed-img-ui')))select(null);return;}
  beginDrag(f,e);
}
function beginDrag(f,e){
  if(!can())return;
  e.preventDefault();select(f);
  drag={f,x0:e.clientX,y0:e.clientY,on:false};lastX=e.clientX;lastY=e.clientY;
  document.addEventListener('pointermove',onMove);
  document.addEventListener('pointerup',onUp,{once:true});
  document.addEventListener('pointercancel',onCancel,{once:true});
  document.addEventListener('keydown',onKey);
}
function startDrag(){
  const f=drag.f;
  drag.orig={html:f.outerHTML,next:f.nextSibling,parent:f.parentNode};
  const r=f.getBoundingClientRect();drag.ox=drag.x0-r.left;drag.oy=drag.y0-r.top;
  if(!isFree(f))toFree(f);
  f.dataset.drag='1';drag.on=true;if(ui)ui.style.display='none';
  scrollTimer=setInterval(()=>{const sc=document.getElementById('ed-scroll');if(!sc)return;const r=sc.getBoundingClientRect();let d=0;if(lastY<r.top+60)d=-16;else if(lastY>r.bottom-60)d=16;if(d){sc.scrollTop+=d;moveTo(lastX,lastY);}},30);
}
function moveTo(cx,cy){
  const p=page(),pr=p.getBoundingClientRect(),cw=p.clientWidth;
  setPos(drag.f,(cx-drag.ox-pr.left-p.clientLeft)/cw*100,cy-drag.oy-pr.top-p.clientTop);fit();
}
function onMove(e){
  if(!drag)return;lastX=e.clientX;lastY=e.clientY;
  if(!drag.on){if(Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<6)return;startDrag();}
  moveTo(e.clientX,e.clientY);
}
function endDrag(){document.removeEventListener('pointermove',onMove);document.removeEventListener('keydown',onKey);clearInterval(scrollTimer);}
function onUp(){
  const d=drag;if(!d)return;endDrag();drag=null;
  if(!d.on){pos();return;}
  delete d.f.dataset.drag;select(d.f);commit();
}
function cancelDrag(){
  const d=drag;endDrag();drag=null;if(!d)return;
  if(d.on&&d.orig){const t=document.createElement('template');t.innerHTML=d.orig.html;const n=t.content.firstChild;d.f.replaceWith(n);hydrate(n);fit();select(n);}else pos();
}
function onCancel(){cancelDrag();}
function onKey(e){if(e.key==='Escape'&&drag){document.removeEventListener('pointerup',onUp);cancelDrag();}}

/* ---------- export PDF : les images libres sont placées selon leur hauteur sur la page ---------- */
function sideOf(f){if(!isFree(f))return f.dataset.side;const c=(parseFloat(f.style.left)||0)+pct(f)/2;return c<33?'left':c>66?'right':'center';}
function pdfItems(){
  const all=[...page().children].filter(e=>e.dataset&&(e.dataset.s||e.tagName==='FIGURE'));
  const flow=all.filter(e=>e.dataset.side!=='free'),free=all.filter(e=>e.dataset.side==='free').sort((a,b)=>a.offsetTop-b.offsetTop);
  free.forEach(f=>{const i=flow.findIndex(e=>e.offsetTop>=f.offsetTop);flow.splice(i<0?flow.length:i,0,f);});
  return flow;
}

/* ---------- fichiers déposés / collés ---------- */
const hasFiles=e=>e.dataTransfer&&[...(e.dataTransfer.types||[])].includes('Files');
function init(){
  if(inited||!page())return;inited=true;const p=page();
  new MutationObserver(()=>{if(isText()){hydrate();fit();schedule();}}).observe(p,{childList:true,subtree:true});
  p.addEventListener('pointerdown',onDown);
  document.addEventListener('pointerdown',e=>{if(sel&&!(e.target.closest&&(e.target.closest('#ed-img-ui')||e.target.closest('.ed-fig')||e.target.closest('#ed-img-grips'))))select(null);});
  p.addEventListener('dragstart',e=>{if(e.target.closest&&e.target.closest('.ed-fig'))e.preventDefault();});
  p.addEventListener('dragover',e=>{if(!isText()||!can()||!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';p.classList.add('ed-filedrag');});
  p.addEventListener('dragleave',()=>p.classList.remove('ed-filedrag'));
  p.addEventListener('drop',e=>{p.classList.remove('ed-filedrag');if(!isText()||!can()||!hasFiles(e))return;e.preventDefault();e.stopPropagation();addFiles(e.dataTransfer.files,{x:e.clientX,y:e.clientY});});
  p.addEventListener('paste',e=>{if(!isText()||!can())return;const fs=[...(e.clipboardData&&e.clipboardData.files||[])].filter(f=>/^image\//.test(f.type));if(!fs.length)return;e.preventDefault();addFiles(fs,null);});
  addEventListener('resize',()=>{fit();schedule();});addEventListener('scroll',schedule,true);
  new ResizeObserver(()=>{fit();schedule();}).observe(p);
}
function onOpen(){
  init();store.clear();
  if(typeof doc!=='undefined'&&doc&&doc.images)Object.entries(doc.images).forEach(([k,v])=>store.set(k,v));
  select(null);
  if(isText()){hydrate();fit();try{hist.base=snap();}catch(e){}}else{page().style.minHeight='';}
  schedule();
}
window.EdImages={pick,addFiles,strip,gc,hydrate,dataOf,onOpen,init,pdfItems,sideOf};
if(document.readyState!=='loading')init();else document.addEventListener('DOMContentLoaded',init);
})();
