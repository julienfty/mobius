/* MOBIUS — images dans les documents TEXTE (pas dans les scénarios).
   - bouton « Image », glisser-déposer de fichiers, collage depuis le presse-papiers ;
   - l'image fait partie du flux : le texte passe autour ou en dessous, il n'est jamais caché ;
   - déplacement libre (glisser l'image où l'on veut, à gauche / centre / droite), redimensionnement, suppression ;
   - stockage : doc.images (une seule fois par image) ; le HTML du document ne contient que data-iid. */
(()=>{
'use strict';
const MAXD=1400, WARN=4e6, HARD=10e6, MINW=8, MAXPCT=100;
const store=new Map(), urls=new Map();
let ui=null, sel=null, drag=null, rs=null, inited=false, obs=null, scrollTimer=null, lastY=0;
const isText=()=>typeof docType!=='undefined'&&docType==='text'&&typeof docReady!=='undefined'&&docReady;
const page=()=>document.getElementById('ed-page');
const rid=()=>Math.random().toString(36).slice(2,10);
const toast=m=>{try{showToast(m)}catch(e){console.log(m)}};
const can=()=>{try{return canEdit()}catch(e){return false}};

function toBlob(d){const [h,b]=d.split(','),m=/data:([^;]+)/.exec(h);const bin=atob(b),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return new Blob([u],{type:m?m[1]:'image/jpeg'});}
function dataOf(id){return store.get(id)||(typeof doc!=='undefined'&&doc&&doc.images&&doc.images[id])||null;}
function urlFor(id){if(urls.has(id))return urls.get(id);const d=dataOf(id);if(!d)return null;const u=URL.createObjectURL(toBlob(d));urls.set(id,u);return u;}
function strip(html){return String(html).replace(/(<img\b[^>]*?)\s+src="blob:[^"]*"/g,'$1').replace(/\s*opacity:\s*\.3;?/g,'');}
function hydrate(root){
  (root||page()).querySelectorAll('img[data-iid]').forEach(img=>{
    const u=urlFor(img.dataset.iid);if(u&&img.getAttribute('src')!==u)img.setAttribute('src',u);
    img.draggable=false;
    if(!img._l){img._l=1;img.addEventListener('load',()=>{try{renderSide()}catch(e){}pos();});}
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
function makeFig(iid,side,pct,alt){
  const f=document.createElement('figure');f.className='ed-fig';f.dataset.iid=iid;f.dataset.side=side;f.contentEditable='false';f.style.width=pct+'%';
  const i=document.createElement('img');i.dataset.iid=iid;i.alt=alt||'';i.draggable=false;f.appendChild(i);return f;
}
function topChild(n){const p=page();while(n&&n.parentNode!==p)n=n.parentNode;return n&&n.parentNode===p?n:null;}
function caretBlock(){try{const r=getRange();return topChild(r.startContainer);}catch(e){return null;}}
function sideAt(x){const r=page().getBoundingClientRect(),t=(x-r.left)/r.width;return t<.34?'left':t>.66?'right':'center';}
function beforeAt(y,skip){
  const kids=[...page().children].filter(c=>c!==skip);
  for(const c of kids){const r=c.getBoundingClientRect();if(y<r.top+r.height/2)return c;}
  return null;
}
async function addFiles(files,at){
  if(!isText()||!can())return;
  const list=[...files].filter(f=>/^image\//.test(f.type));
  if(!list.length){toast('Aucune image dans ce que tu as déposé.');return;}
  let last=null;
  for(const f of list){
    if(f.size>25e6){toast('« '+f.name+' » est trop lourde (25 Mo max).');continue;}
    let r;try{r=await compress(f);}catch(e){console.error(e);toast('Impossible de lire « '+f.name+' ».');continue;}
    if(total()+r.data.length>HARD){toast('Trop d’images dans ce document (limite atteinte). Supprime-en ou réduis-les.');break;}
    const id=rid();store.set(id,r.data);(doc.images||(doc.images={}))[id]=r.data;
    const side=at?sideAt(at.x):'center';
    const fig=makeFig(id,side,side==='center'?60:40,f.name.replace(/\.[^.]+$/,''));
    const p=page(),ref=at?beforeAt(at.y,null):(last?last.nextSibling:(()=>{const b=caretBlock();return b?b.nextSibling:null;})());
    p.insertBefore(fig,ref);last=fig;
    hydrate(fig);
  }
  if(last){try{afterEdit();}catch(e){}select(last);if(total()>WARN)toast('Ce document contient beaucoup d’images : l’enregistrement peut devenir lent.');}
}
function pick(){
  if(!isText()){toast('Les images ne sont disponibles que dans les documents texte.');return;}
  if(!can())return;
  const i=document.createElement('input');i.type='file';i.accept='image/*';i.multiple=true;
  i.onchange=()=>{if(i.files.length)addFiles(i.files,null);};i.click();
}

/* ---------- sélection + barre flottante ---------- */
function buildUI(){
  if(ui)return;ui=document.createElement('div');ui.id='ed-img-ui';
  const b=(a,ic,t)=>`<button type="button" data-a="${a}" title="${t}" aria-label="${t}" onmousedown="event.preventDefault()"><i class="fa-solid ${ic}"></i></button>`;
  ui.innerHTML=`<div class="fr"></div><div class="bar">${b('left','fa-align-left','Image à gauche (le texte passe à droite)')}${b('center','fa-align-center','Image au centre')}${b('right','fa-align-right','Image à droite (le texte passe à gauche)')}<span class="sep"></span>${b('minus','fa-minus','Plus petite')}${b('plus','fa-plus','Plus grande')}<span class="sep"></span>${b('del','fa-trash','Supprimer l’image')}</div><div class="hd" title="Redimensionner"></div>`;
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
function pos(){
  if(!ui)return;if(!sel||!sel.isConnected||!isText()){ui.style.display='none';return;}
  const r=sel.getBoundingClientRect();
  if(r.bottom<0||r.top>innerHeight){ui.style.display='none';return;}
  Object.assign(ui.style,{display:'block',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  ui.classList.toggle('below',r.top<64);
  const hd=ui.querySelector('.hd');hd.classList.toggle('l',sel.dataset.side==='right');
  ui.querySelectorAll('.bar button[data-a=left],[data-a=center],[data-a=right]').forEach(x=>x.classList.toggle('on',x.dataset.a===sel.dataset.side));
}
const pct=f=>parseFloat(f.style.width)||50;
function act(a){
  const f=sel;if(!f)return;
  if(a==='del'){const s=f;sel=null;ui.style.display='none';s.remove();commit();return;}
  if(a==='left'||a==='center'||a==='right'){f.dataset.side=a;if(a!=='center'&&pct(f)>60)f.style.width='45%';}
  if(a==='plus')f.style.width=Math.min(MAXPCT,pct(f)+10)+'%';
  if(a==='minus')f.style.width=Math.max(MINW,pct(f)-10)+'%';
  commit();
}
function commit(){try{afterEdit();}catch(e){console.error(e);}requestAnimationFrame(pos);}

/* ---------- redimensionner ---------- */
function contentW(){const p=page(),cs=getComputedStyle(p);return p.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);}
function startResize(e){
  if(!sel)return;e.preventDefault();e.stopPropagation();
  rs={f:sel,x0:e.clientX,w0:sel.getBoundingClientRect().width,dir:sel.dataset.side==='right'?-1:1,cw:contentW()};
  document.addEventListener('pointermove',onResize);
  document.addEventListener('pointerup',()=>{document.removeEventListener('pointermove',onResize);if(rs){rs=null;commit();}},{once:true});
}
function onResize(e){if(!rs)return;const w=rs.w0+rs.dir*(e.clientX-rs.x0);rs.f.style.width=Math.max(MINW,Math.min(MAXPCT,w/rs.cw*100)).toFixed(1)+'%';pos();}

/* ---------- déplacement libre ---------- */
function onDown(e){
  if(!isText())return;
  const f=e.target.closest&&e.target.closest('.ed-fig');
  if(!f||!page().contains(f)){if(!(e.target.closest&&e.target.closest('#ed-img-ui')))select(null);return;}
  if(!can())return;
  e.preventDefault();select(f);
  drag={f,x0:e.clientX,y0:e.clientY,on:false};
  document.addEventListener('pointermove',onMove);
  document.addEventListener('pointerup',onUp,{once:true});
  document.addEventListener('pointercancel',onCancel,{once:true});
  document.addEventListener('keydown',onKey);
}
function startDrag(){
  const f=drag.f,r=f.getBoundingClientRect();drag.on=true;
  const g=f.cloneNode(true);g.removeAttribute('contenteditable');
  g.style.cssText=`position:fixed;z-index:80;pointer-events:none;opacity:.85;margin:0;float:none;width:${r.width}px;box-shadow:0 12px 32px rgba(0,0,0,.3);border-radius:8px`;
  document.body.appendChild(g);drag.g=g;drag.gw=r.width;drag.gh=r.height;
  const d=document.createElement('div');d.id='ed-img-drop';d.innerHTML='<span></span>';document.body.appendChild(d);drag.d=d;
  f.style.opacity='.3';ui.style.display='none';
  scrollTimer=setInterval(()=>{const sc=document.getElementById('ed-scroll');if(!sc)return;const r=sc.getBoundingClientRect();if(lastY<r.top+60)sc.scrollTop-=16;else if(lastY>r.bottom-60)sc.scrollTop+=16;},30);
}
function onMove(e){
  if(!drag)return;lastY=e.clientY;
  if(!drag.on){if(Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<6)return;startDrag();}
  const g=drag.g;g.style.left=(e.clientX-drag.gw/2)+'px';g.style.top=(e.clientY-Math.min(drag.gh,160)/2)+'px';
  const pr=page().getBoundingClientRect(),side=sideAt(e.clientX),ref=beforeAt(e.clientY,drag.f);
  let y;if(ref)y=ref.getBoundingClientRect().top-2;else{const k=[...page().children].filter(c=>c!==drag.f).pop();y=k?k.getBoundingClientRect().bottom+2:pr.top+20;}
  const w=pr.width*(side==='center'?.5:.4),x=side==='left'?pr.left+16:side==='right'?pr.right-16-w:pr.left+(pr.width-w)/2;
  Object.assign(drag.d.style,{left:x+'px',top:y+'px',width:w+'px'});
  drag.d.firstChild.textContent={left:'à gauche',center:'au centre',right:'à droite'}[side];
  drag.side=side;drag.ref=ref;
}
function endDrag(){
  document.removeEventListener('pointermove',onMove);document.removeEventListener('keydown',onKey);
  clearInterval(scrollTimer);if(!drag)return;
  if(drag.g)drag.g.remove();if(drag.d)drag.d.remove();drag.f.style.opacity='';
  if(!drag.f.getAttribute('style'))drag.f.removeAttribute('style');
}
function onUp(){
  const d=drag;if(!d)return;const moved=d.on;endDrag();drag=null;
  if(!moved){pos();return;}
  const f=d.f;f.dataset.side=d.side;if(d.side!=='center'&&pct(f)>60)f.style.width='45%';
  if(d.ref!==f&&d.ref!==f.nextSibling||d.ref===null)page().insertBefore(f,d.ref);
  select(f);commit();
}
function onCancel(){endDrag();drag=null;pos();}
function onKey(e){if(e.key==='Escape'&&drag){endDrag();drag=null;document.removeEventListener('pointerup',onUp);pos();}}

/* ---------- fichiers déposés / collés ---------- */
const hasFiles=e=>e.dataTransfer&&[...(e.dataTransfer.types||[])].includes('Files');
function init(){
  if(inited||!page())return;inited=true;const p=page();
  obs=new MutationObserver(()=>{if(isText())hydrate();});obs.observe(p,{childList:true,subtree:true});
  p.addEventListener('pointerdown',onDown);
  document.addEventListener('pointerdown',e=>{if(sel&&!(e.target.closest&&(e.target.closest('#ed-img-ui')||e.target.closest('.ed-fig'))))select(null);});
  p.addEventListener('dragstart',e=>{if(e.target.closest&&e.target.closest('.ed-fig'))e.preventDefault();});
  p.addEventListener('dragover',e=>{if(!isText()||!can()||!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';p.classList.add('ed-filedrag');});
  p.addEventListener('dragleave',()=>p.classList.remove('ed-filedrag'));
  p.addEventListener('drop',e=>{p.classList.remove('ed-filedrag');if(!isText()||!can()||!hasFiles(e))return;e.preventDefault();e.stopPropagation();addFiles(e.dataTransfer.files,{x:e.clientX,y:e.clientY});});
  p.addEventListener('paste',e=>{if(!isText()||!can())return;const fs=[...(e.clipboardData&&e.clipboardData.files||[])].filter(f=>/^image\//.test(f.type));if(!fs.length)return;e.preventDefault();addFiles(fs,null);});
  addEventListener('resize',pos);addEventListener('scroll',pos,true);
  new ResizeObserver(pos).observe(p);
}
function onOpen(){
  init();store.clear();
  if(typeof doc!=='undefined'&&doc&&doc.images)Object.entries(doc.images).forEach(([k,v])=>store.set(k,v));
  select(null);
  if(isText()){hydrate();try{hist.base=snap();}catch(e){}}
}
window.EdImages={pick,addFiles,strip,gc,hydrate,dataOf,onOpen,init};
if(document.readyState!=='loading')init();else document.addEventListener('DOMContentLoaded',init);
})();
