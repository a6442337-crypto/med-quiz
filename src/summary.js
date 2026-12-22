// 과목 페이지 「요약자료」 탭(#summary) — 탭을 열 때만 불러온다(build.py가 assets/summary.js로 복사)
// 데이터: 같은 폴더의 summary-data.json (교수님별 정리표 HTML 조각·PDF 합본 정보, build.py 생성)
const CSS = `#smv .panel h1{font-size:22px;margin:4px 0 2px}
#smv .panel{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;margin-bottom:14px}
#smv .sm h2{font-size:18px;margin:0 0 4px;color:var(--ink);font-weight:800}
#smv .sm .src{font-size:12px;color:var(--mute);margin-bottom:8px}
#smv .sm details{border-top:1px solid var(--line);padding:12px 0}
#smv .sm summary{cursor:pointer;font-weight:700;font-size:15px}
#smv .sm summary small{color:var(--mute);font-weight:400}
#smv figure{margin:12px 0 18px}
#smv figure h3{font-size:14px;margin:0 0 6px}
#smv .pdl{margin:8px 0 2px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#smv .pdl a{font-size:12.5px;font-weight:700;color:#fff;background:var(--c3B6FE0,#3B6FE0);border-radius:8px;padding:5px 11px;text-decoration:none}
#smv .pdl a.ext{background:var(--c0F1719,#0f1719);color:#fff}
#smv .pdl a.ext::after{content:" ↗"}
#smv .pdl small{color:var(--mute);font-size:12px}
#smv .alldl{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 10px}
#smv .alldl a{font-size:13.5px;font-weight:700;color:#fff;background:var(--pri);border-radius:9px;padding:7px 14px;text-decoration:none}
#smv .alldl small{color:var(--mute);font-size:12px}
#smv .alldl a.ext{background:var(--c0F1719,#0f1719);color:#fff}
#smv .alldl a.ext::after{content:" ↗"}
#smv figure .dl{display:flex;gap:6px;margin:0 0 8px}
#smv figure .dl a{font-size:12.5px;font-weight:600;color:var(--c1748B8,#1748B8);background:var(--cEEF3FF,#EEF3FF);border-radius:8px;padding:4px 10px;text-decoration:none}
#smv .sheet{overflow:hidden;border:1px solid var(--line);border-radius:6px;position:relative}
/* 좁은 화면: 표를 원래 너비로 그린 뒤 화면 너비에 맞게 통째로 줄인다(zoom). 글자라서 확대해도 선명하다 */
#smv .sheet.fit{cursor:zoom-in}
#smv .sheet.fit .inner{transform-origin:0 0}
#smv .fithint{display:none;font-size:12px;color:var(--mute);margin:4px 0 0}
#smv .fithint b{color:var(--pri);font-weight:500}
#smv .sheet.fit+.fithint{display:block}
/* 크게 보기: 전체 화면에서 두 손가락 확대·끌어서 이동 */
#zv{position:fixed;inset:0;z-index:50;background:var(--cFFFFFF,#fff);display:none;flex-direction:column}
#zv.on{display:flex}
#zv .bar{display:flex;align-items:center;gap:6px;padding:8px 10px;background:var(--c1B2133,#1B2133);color:#fff;font-size:13px}
#zv .bar .t{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#zv .bar button{font:inherit;font-size:13px;background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:6px;padding:5px 10px;min-width:36px}
#zv .vp{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;background:var(--cEEF0F4,#eef0f4);overscroll-behavior:contain}
#zv .pg{background:var(--cFFFFFF,#fff);margin:0;transform-origin:0 0}
#zv .sheet{border:0;border-radius:0;overflow:visible}

body.zv-open{overflow:hidden}
:is(#smv,#zv) .sheet table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:13px;line-height:1.45}
:is(#smv,#zv) .sheet table.w5{min-width:900px}
:is(#smv,#zv) .sheet table.w4{min-width:640px}
:is(#smv,#zv) .sheet th,:is(#smv,#zv) .sheet td{border:1px solid var(--cC9CED8,#c9ced8);padding:5px 7px;vertical-align:top;text-align:left;overflow-wrap:anywhere}
:is(#smv,#zv) .sheet th{background:var(--c2F4A6D,#2f4a6d);color:#fff;font-weight:700;position:sticky;top:0}
:is(#smv,#zv) .sheet tr:nth-child(even) td{background:var(--cF6F7F9,#f6f7f9)}
:is(#smv,#zv) .sheet td.name{font-weight:700}
:is(#smv,#zv) .sheet td.name small{display:block;font-weight:400;color:var(--mute)}
:is(#smv,#zv) .sheet b{color:var(--cB3261E,#b3261e)}
:is(#smv,#zv) .sheet span.src{font-size:11px;color:var(--mute)}
:is(#smv,#zv) .sheet figure{margin:4px 0 0}
:is(#smv,#zv) .sheet figure img{border-radius:3px;max-height:none}
:is(#smv,#zv) .sheet table.wide{min-width:900px}
:is(#smv,#zv) .sheet td.loc{background:var(--cEEF2F8,#eef2f8);font-weight:700}
:is(#smv,#zv) .sheet td.loc small{display:block;font-weight:400;color:var(--mute)}
:is(#smv,#zv) .sheet td.muted{color:var(--mute);vertical-align:middle}
:is(#smv,#zv) .sheet figure.fr{float:right;width:30%;max-width:220px;margin:2px 0 4px 10px;display:block;padding:0;border-top:0;gap:0}
:is(#smv,#zv) .sheet figure.fr figcaption{font-size:11px;margin-top:2px}
:is(#smv,#zv) .sheet .note{padding:8px 10px;font-size:13.5px}
:is(#smv,#zv) .sheet .note b{color:var(--ink)}
:is(#smv,#zv) .sheet .note ul{margin:4px 0 0;padding-left:20px}
:is(#smv,#zv) .sheet table.w6{min-width:1200px}
:is(#smv,#zv) .sheet table.total b{color:inherit}
:is(#smv,#zv) .sheet .wang{color:var(--cC4161C,#c4161c);font-weight:800}
:is(#smv,#zv) .sheet .wtag{display:inline-block;margin-left:4px;font-size:10.5px;font-weight:700;color:#fff;background:var(--cC4161C,#c4161c);border-radius:4px;padding:0 5px;line-height:1.5;vertical-align:1px}
:is(#smv,#zv) .sheet .yg{display:inline-block;margin-right:3px;font-size:10.5px;font-weight:800;color:#fff;background:var(--cE8590C,#e8590c);border-radius:4px;padding:0 5px;line-height:1.5;vertical-align:1px;white-space:nowrap}
:is(#smv,#zv) .sheet table.total tr.grp td{background:var(--cE3E9F3,#e3e9f3);color:var(--c2F4A6D,#2f4a6d);font-weight:800;font-size:13.5px}
:is(#smv,#zv) .sheet table.total td.pt{background:var(--cFFF8EC,#fff8ec)}
:is(#smv,#zv) .sheet table.total td figure{margin:6px 0 0}
:is(#smv,#zv) .sheet table.total td figure img{max-height:var(--mh);width:auto;max-width:100%}
/* 그림을 불러오기 전에도 자리가 잡히게 너비를 비율(--ar)·원래 너비(--iw)로 미리 계산한다(build.py size_imgs) */
:is(#smv,#zv) .sheet table.total td figure img[width]{width:min(100%,calc(var(--iw)*1px + 2px),calc((var(--mh) - 2px)*var(--ar) + 2px))}
:is(#smv,#zv) .sheet table.total{--mh:110px}
:is(#smv,#zv) .sheet table.total tr{break-inside:avoid}
:is(#smv,#zv) .sheet table.flow{--mh:130px}
:is(#smv,#zv) .sheet table.total td figcaption{font-size:10.5px;font-weight:400;margin-top:2px}
/* 총정리표 중 table.flow: 좁은 화면에서 줄여 보여 주지 않고 한 줄을 카드처럼 세로로 편다(td data-l = 칸 이름) */
@media(max-width:700px){
:is(#smv,#zv) .sheet table.flow{min-width:1px;display:block;font-size:14.5px;line-height:1.5}
:is(#smv,#zv) .sheet table.flow :is(colgroup,thead){display:none}
:is(#smv,#zv) .sheet table.flow tbody{display:block}
:is(#smv,#zv) .sheet table.flow tr{display:block;border-bottom:1px solid var(--cC9CED8,#c9ced8);padding:8px 0}
:is(#smv,#zv) .sheet table.flow tr.grp{padding:0}
:is(#smv,#zv) .sheet table.flow tr td{display:block;border:0;padding:2px 10px;background:transparent}
:is(#smv,#zv) .sheet table.flow tr.grp td{background:var(--cE3E9F3,#e3e9f3);padding:8px 10px;font-size:15px}
:is(#smv,#zv) .sheet table.flow tr td.pt{background:var(--cFFF8EC,#fff8ec);margin:3px 0;padding:5px 10px}
:is(#smv,#zv) .sheet table.flow td.emp{display:none}
:is(#smv,#zv) .sheet table.flow{--mh:240px}
:is(#smv,#zv) .sheet table.flow td[data-l]::before{content:attr(data-l);display:inline-block;margin-right:6px;font-size:11.5px;font-weight:700;color:var(--mute)}
}
#smv .sm+.sm{margin-top:14px}
#smv figure img,#zv figure img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:var(--cFFFFFF,#fff)}
#smv figcaption,#zv figcaption{font-size:12px;color:var(--mute);margin-top:4px}
#smv .empty{color:var(--mute);font-size:13.5px}
/* 확대 보기·맞춤 표는 머리글 고정 없이 */
#zv .sheet th,#smv .sheet.fit th{position:static}`;
let zvBox = null;
function zvEl() {
  if (zvBox) return zvBox;
  zvBox = document.createElement('div'); zvBox.id = 'zv'; zvBox.setAttribute('role', 'dialog'); zvBox.setAttribute('aria-label', '표 크게 보기');
  zvBox.innerHTML = '<div class="bar"><span class="t"></span><button data-z="out" aria-label="축소">−</button><button data-z="in" aria-label="확대">+</button><button data-z="fit">맞춤</button><button data-z="close">닫기</button></div><div class="vp"><div class="pg"></div></div>';
  document.body.appendChild(zvBox);
  return zvBox;
}
// 표 크게 보기(전체 화면 확대) — 한 번만 만들고 탭을 다시 열어도 재사용
let openZ = null;
function initZ() {
  if (openZ) return openZ;
  const designW=t=>{const m=parseFloat(getComputedStyle(t).minWidth);return m>0?m:900};
/* ── 크게 보기 ── */
const zv=zvEl(),vp=zv.querySelector('.vp'),pg=zv.querySelector('.pg');
let z=1,zFit=1,W0=900,H0=0;
function setZ(nz,cx,cy){ // (cx,cy): 화면 안에서 고정할 점
 nz=Math.max(zFit*0.6,Math.min(4,nz));
 const r=vp.getBoundingClientRect();cx??=r.width/2;cy??=r.height/2;
 const px=(vp.scrollLeft+cx)/z,py=(vp.scrollTop+cy)/z;
 z=nz;pg.style.transform=`scale(${z})`;pg.style.width=W0+'px';
 pg.style.marginBottom=(H0*z-H0)+'px';pg.style.marginRight=(W0*z-W0)+'px';
 vp.scrollLeft=px*z-cx;vp.scrollTop=py*z-cy;}
openZ=function(sh,title){
 pg.innerHTML=`<div class="sheet">${sh.firstElementChild.innerHTML}</div>`;zv.querySelector('.t').textContent=title;
 zv.classList.add('on');document.body.classList.add('zv-open');
 W0=designW(pg.querySelector('table'));pg.style.transform='';pg.style.width=W0+'px';pg.style.margin='0';H0=pg.offsetHeight;
 zFit=Math.min(1,vp.clientWidth/W0);z=1;setZ(zFit,0,0);vp.scrollLeft=0;vp.scrollTop=0;
 pg.querySelectorAll('img').forEach(i=>{i.style.cursor='zoom-in';i.addEventListener('click',e=>{e.stopPropagation();window.open(i.src,'_blank','noopener')})});
 history.pushState({zv:1},'');}
function closeZ(back){if(!zv.classList.contains('on'))return;zv.classList.remove('on');document.body.classList.remove('zv-open');pg.innerHTML='';if(back!==false&&history.state&&history.state.zv)history.back()}
addEventListener('popstate',()=>closeZ(false));
addEventListener('keydown',e=>{if(e.key==='Escape')closeZ()});
zv.querySelector('.bar').addEventListener('click',e=>{const a=e.target.dataset.z;if(!a)return;
 if(a==='close')closeZ();else if(a==='in')setZ(z*1.4);else if(a==='out')setZ(z/1.4);else if(a==='fit'){setZ(zFit,0,0);vp.scrollLeft=0}});
/* 두 손가락 확대(직접 처리 — 페이지 전체가 커지지 않게) */
let p0=null;
const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
vp.addEventListener('touchstart',e=>{if(e.touches.length===2){const r=vp.getBoundingClientRect();p0={d:dist(e.touches),z,cx:(e.touches[0].clientX+e.touches[1].clientX)/2-r.left,cy:(e.touches[0].clientY+e.touches[1].clientY)/2-r.top}}},{passive:true});
vp.addEventListener('touchmove',e=>{if(p0&&e.touches.length===2){e.preventDefault();setZ(p0.z*dist(e.touches)/p0.d,p0.cx,p0.cy)}},{passive:false});
vp.addEventListener('touchend',e=>{if(e.touches.length<2)p0=null});
/* 트랙패드 확대(ctrl+휠) */
vp.addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();const r=vp.getBoundingClientRect();setZ(z*Math.exp(-e.deltaY/200),e.clientX-r.left,e.clientY-r.top)}},{passive:false});
/* 두 번 탭: 맞춤 ↔ 2배 */
let lastTap=0;vp.addEventListener('touchend',e=>{if(e.changedTouches.length!==1||e.touches.length)return;const n=Date.now();
 if(n-lastTap<300){const r=vp.getBoundingClientRect(),t=e.changedTouches[0];setZ(z>zFit*1.3?zFit:Math.max(1,zFit*2),t.clientX-r.left,t.clientY-r.top);lastTap=0}else lastTap=n});
  return openZ;
}
export function render(DD, root) {
  if (!document.getElementById('smv-css')) { const st = document.createElement('style'); st.id = 'smv-css'; st.textContent = CSS; document.head.appendChild(st); }
  root.id = 'smv';
const M=DD.meta,S=DD.summary||{};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* 교수님 순서는 퀴즈의 파트 순서를 따른다 */
const byP=Object.fromEntries((S.profs||[]).map(p=>[p.prof,p]));
const profs=[...new Set(M.ch.map(c=>c.prof))].filter(p=>byP[p]&&(byP[p].items||[]).length);
/* 표(body: 저장소 안 HTML 조각)가 있으면 글자 그대로 보여 주고, 없으면 사진. PDF·이미지는 받기 링크로 */
const fig=x=>{const dl=[x.pdf&&`<a href="${esc(x.pdf)}" download>PDF 받기</a>`,x.img&&x.body&&`<a href="${esc(x.img)}" download>이미지 받기</a>`].filter(Boolean).join('');
 const main=x.body?`<div class="sheet"><div class="inner">${x.body}</div></div><div class="fithint">표 전체를 화면에 맞춰 줄였습니다 · <b>눌러서 크게 보기</b>(두 손가락으로 확대)</div>`:`<a href="${esc(x.img)}" target="_blank" rel="noopener"><img src="${esc(x.img)}" alt="${esc(x.title)}" loading="lazy"></a>`;
 return `<figure><h3>${esc(x.title)}</h3>${dl?`<div class="dl">${dl}</div>`:''}${main}${x.src?`<figcaption>${esc(x.src)}</figcaption>`:''}</figure>`};
const lec=p=>M.ch.filter(c=>c.prof===p).map(c=>c.title).join(' · ');
/* 표 PDF 합본(build.py가 만듦): 과목 전체 한 파일 + 교수님별 한 파일 */
const MG=S.merged||{},nAll=profs.reduce((a,p)=>a+byP[p].items.filter(x=>x.pdf).length,0)+(S.total||[]).filter(x=>x.pdf).length;
const fn=s=>`${M.name} 요약자료${s?' - '+s:''}.pdf`;
/* 과목 공통 바깥 링크(summary.json links: [{label,url}]) — 「전체 표 PDF 한 번에 받기」 바로 오른쪽, 새 탭 */
const extA=ls=>(ls||[]).filter(l=>/^https:\/\//.test(l.url||'')).map(l=>`<a class="ext" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label||'열기')}</a>`).join('');
const topLk=extA(S.links);
const allDl=MG.all||topLk?`<div class="alldl">${MG.all?`<a href="${esc(MG.all)}" download="${esc(fn(''))}">전체 표 PDF 한 번에 받기</a>`:''}${topLk}${MG.all?`<small>교수님 순서대로 정리표 ${nAll}개를 한 파일로 · 책갈피로 교수님·표 이동</small>`:''}</div>`:'';
/* 총정리표 합본(총정리표 2개 이상일 때): 총정리 요약자료 위쪽 한 번에 받기 */
const nTot=(S.total||[]).filter(x=>x.pdf).length;
const totDl=MG.total?`<div class="alldl"><a href="${esc(MG.total)}" download="${esc(fn('총정리'))}">총정리표 PDF 한 번에 받기</a><small>총정리표 ${nTot}개를 한 파일로 · 책갈피로 표 이동</small></div>`:'';
/* 교수님별 바깥 링크(summary.json profs[].links: [{label,url}]) — PDF 받기 버튼 바로 오른쪽, 새 탭 */
const profLinks=p=>extA(byP[p].links);
const profDl=p=>{const f=(MG.profs||{})[p],n=byP[p].items.filter(x=>x.pdf).length,lk=profLinks(p);return f||lk?`<div class="pdl">${f?`<a href="${esc(f)}" download="${esc(fn(p+' 교수님'))}">${esc(p)} 교수님 전체 표 PDF 받기</a>`:''}${lk}${f?`<small>정리표 ${n}개${n>1?' · 한 파일':''}</small>`:''}</div>`:''};
root.innerHTML=`<div class="panel sm"><h2>교수님별 요약자료</h2><div class="src">${esc(S.note||'')}${S.updated?` (${esc(S.updated)} 정리)`:''}</div>${allDl}
${profs.length?profs.map(p=>{const it=byP[p].items;return `<details><summary>${esc(p)} 교수님 <small>${esc(lec(p))} · 정리표 ${it.length}개</small></summary>
${profDl(p)}${it.map(fig).join('')}</details>`}).join(''):'<div class="empty">아직 올라온 요약자료가 없습니다.</div>'}</div>`
+((S.total||[]).length?`<div class="panel sm"><h2>총정리 요약자료</h2><div class="src">${esc(S.total_note||'과목 전체를 한 표로 모은 시험 직전용 정리표입니다.')}</div>${totDl}
${S.total.map(x=>`<details><summary>${esc(x.title)}${x.sub?` <small>${esc(x.sub)}</small>`:''}</summary>${fig(x)}</details>`).join('')}</div>`:'');
/* ── 표 맞춤: 화면이 표의 원래 너비(표 min-width, 기본 900px)보다 좁으면 그 너비로 그린 뒤 비율대로 줄인다 ──
   이미 맞춰 둔 표를 원래 크기로 풀었다가 다시 재면 안 된다: 그 순간 문서 높이가 크게 바뀌어 읽던 위치가 튀거나 맨 아래로 간다(2026-12-23).
   inner의 높이는 transform·sheet 높이와 상관없이 잴 수 있으니, 바뀐 값만 덮어쓴다. */
const designW=t=>{const m=parseFloat(getComputedStyle(t).minWidth);return m>0?m:900};
const put=(el,k,v)=>{if(el.style[k]!==v)el.style[k]=v};
function fit(list){
 const on=[];
 for(const sh of list){const inner=sh.firstElementChild,t=inner&&inner.querySelector('table');if(!t)continue;
  const cw=sh.clientWidth;if(!cw)continue; /* 접혀 있어 너비가 없으면 그대로 둔다(펼칠 때 맞춘다) */
  const W=designW(t);
  if(cw>=W){if(sh.classList.contains('fit')){sh.classList.remove('fit');inner.style.width='';inner.style.transform='';sh.style.height=''}continue}
  on.push([sh,inner,W,cw/W])}
 for(const [sh,inner,W] of on){put(inner,'width',W+'px');sh.classList.add('fit')}
 const hs=on.map(([,inner,,k])=>Math.ceil(inner.offsetHeight*k)+'px');
 on.forEach(([sh,inner,,k],i)=>{put(inner,'transform',`scale(${k})`);put(sh,'height',hs[i]);sh.dataset.k=k});}
const sheets=el=>[...el.querySelectorAll('.sheet')];
/* 너비가 바뀔 때만 다시 맞춘다. 휴대폰은 스크롤로 주소창이 접히고 펴질 때마다 높이만 바뀌므로 무시한다 */
let lastW=root.clientWidth;
const onR=()=>{if(!root.isConnected){removeEventListener('resize',onR);return}const w=root.clientWidth;if(w&&w!==lastW){lastW=w;fit(sheets(root))}};
addEventListener('resize',onR);
root.querySelectorAll('details').forEach(d=>d.addEventListener('toggle',()=>{if(d.open)fit(sheets(d));onR()}));
/* 그림 자리는 build.py가 넣은 width·height로 미리 잡혀 있다. 크기를 모르는 그림만 불러온 뒤 그 표 하나를 다시 잰다 */
root.querySelectorAll('.sheet img').forEach(i=>{if(!i.complete)i.addEventListener('load',()=>fit([i.closest('.sheet')]),{once:true})});
fit(sheets(root));

/* 맞춤 상태의 표를 누르면 크게 보기 */
const openZ=initZ();root.addEventListener('click',e=>{const sh=e.target.closest('.sheet');if(!sh)return;
 const img=e.target.closest('img');
 if(sh.classList.contains('fit')){e.preventDefault();openZ(sh,sh.closest('figure')?.querySelector('h3')?.textContent||'정리표');return}
 if(img)window.open(img.src,'_blank','noopener');});
root.querySelectorAll('.sheet:not(.fit) img').forEach(i=>{i.style.cursor='zoom-in';i.title='눌러서 크게 보기'});

}
