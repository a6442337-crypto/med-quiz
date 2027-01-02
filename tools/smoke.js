// 빌드 결과를 브라우저로 열어 오류가 없는지 확인한다.
//   node tools/smoke.js            (저장소 루트에서; 임시 웹서버를 직접 띄움)
// 홈 → 과목마다: (학습부 색인이 있으면 '홍렌AI' 구절 검색) 시작 → 첫 문항 선지 고르기 → 정답 확인 → 해설(·관련 개념)·북마크 → 마이노트 (주관식이 있으면 주관식도 한 문항) → 셀프 시험 제출 → (모의시험이 있으면 시험보기 탭에서 구성 검사·제출). 그림 누락 문항이 있으면 맨 아래 안내 확인. 콘솔 오류가 있으면 exit 1.
const {chromium}=require('playwright');const http=require('http');const fs=require('fs');const path=require('path');
const root=path.resolve(__dirname,'..');
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';
 fs.readFile(path.join(root,p),(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.js')?'text/javascript; charset=utf-8':p.endsWith('.json')?'application/json':'application/octet-stream'});r.end(d)})}).listen(0);
/* 클래스 이름 충돌 검사: 한 요소의 클래스 둘 이상이 각각 단독 규칙(.x{…})을 가지면 의도치 않은 스타일이 섞인 것(예: 배지 w ↔ 레이아웃 .w) */
const CLS_OK=new Set(['w subline','box today']);
const clsClash=pg=>pg.evaluate(ok=>{const solo=new Set();for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch(e){continue}
 const walk=a=>{for(const r of a){if(r.cssRules&&!r.selectorText)walk(r.cssRules);if(r.selectorText)for(const x of r.selectorText.split(',')){const m=x.trim().match(/^\.([\w-]+)$/);if(m)solo.add(m[1])}}};walk(rs)}
 const bad=new Set();for(const el of document.querySelectorAll('[class]')){const c=[...el.classList].filter(x=>solo.has(x));if(c.length>1&&!ok.includes(c.join(' ')))bad.add(el.tagName.toLowerCase()+'.'+[...el.classList].join('.'))}return [...bad]},[...CLS_OK]);
(async()=>{const port=srv.address().port;const b=await chromium.launch();const pg=await b.newPage();const errs=[];
 /* 주소로 새로 열 때는 이 탭에서 풀던 문제 표시(sessionStorage)를 지워 설정 화면부터 시작한다. 새로고침(pg.reload)은 풀던 문제로 돌아가는 것이 정상 */
 {const g=pg.goto.bind(pg);pg.goto=async(u,o)=>{await pg.evaluate(()=>{try{sessionStorage.clear()}catch(e){}}).catch(()=>{});return g(u,o)}}
 /* 방문 통계(GoatCounter)는 외부 스크립트라 검사에서는 빈 응답으로 대신한다 */
 await pg.route(/gc\.zgo\.at|goatcounter\.com/,r=>r.fulfill({status:200,contentType:'text/javascript',body:''}));
 pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error'&&!/fonts|favicon|404/.test(m.text()))errs.push(m.text())});
 await pg.goto(`http://localhost:${port}/`);await pg.waitForSelector('a.subj');const slugs=await pg.$$eval('a.subj',a=>a.map(x=>x.getAttribute('href')));
 if(!(await pg.$('#loginbtn:not([hidden])')))errs.push('홈 로그인 버튼 없음');
 {const c=await clsClash(pg);if(c.length)errs.push('홈 클래스 충돌 '+c)}
 /* 다크 모드: 머리글 맨 오른쪽(로그인 오른쪽) 버튼 → html[data-theme=dark], 새로고침·과목 페이지에서도 유지, 다시 누르면 라이트 */
 {const r=await pg.evaluate(()=>{const t=document.getElementById('themebtn'),l=document.getElementById('loginbtn');return t&&l&&t.getBoundingClientRect().left>l.getBoundingClientRect().right&&document.documentElement.dataset.theme==='light'});
  await pg.click('#themebtn');const d1=await pg.evaluate(()=>document.documentElement.dataset.theme);const bg=await pg.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  await pg.goto(`http://localhost:${port}/${slugs[0]}`);const d2=await pg.evaluate(()=>document.documentElement.dataset.theme);
  const r2=await pg.evaluate(()=>{const t=document.getElementById('themebtn'),h=document.querySelector('.gh .home');return t&&h&&t.getBoundingClientRect().left>h.getBoundingClientRect().right});
  await pg.click('#themebtn');const d3=await pg.evaluate(()=>document.documentElement.dataset.theme);await pg.goto(`http://localhost:${port}/`);await pg.waitForSelector('a.subj');
  const ok=r&&r2&&d1==='dark'&&bg!=='rgb(255, 255, 255)'&&d2==='dark'&&d3==='light';console.log('다크 모드',ok?'OK':'실패',d1,bg,d2,d3);if(!ok)errs.push('다크 모드 전환 실패')}
 /* 마이노트 모아 보기·사이트 안내 페이지 */
 {const q=JSON.parse(fs.readFileSync(path.join(root,slugs[0],'qbank.json')));await pg.evaluate(([s,id])=>{localStorage.setItem(s+'_bm',JSON.stringify([id]))},[slugs[0].replace(/\/$/,''),q[0].id]);
  await pg.goto(`http://localhost:${port}/note.html`);const nq=await pg.waitForSelector('.nq',{timeout:8000}).catch(()=>null);console.log('마이노트 모아 보기',nq?'OK':'실패');if(!nq)errs.push('마이노트 모아 보기 실패');{const c=await clsClash(pg);if(c.length)errs.push('note.html 클래스 충돌 '+c)}
  await pg.goto(`http://localhost:${port}/timetable.html`);{const c=await pg.waitForSelector('#tt .grid',{timeout:8000}).catch(()=>null);console.log('시간표',c?'OK':'실패');if(!c)errs.push('시간표 탭 실패');const cc=await clsClash(pg);if(cc.length)errs.push('timetable.html 클래스 충돌 '+cc)}
  await pg.goto(`http://localhost:${port}/guide.html`);if(!(await pg.$('article.how h3')))errs.push('사이트 안내 페이지 없음');
 /* 제작자 통계 페이지: 가짜 Worker 응답으로 그려지는지(키는 주소 #k=로 받아 저장 후 주소에서 지움) */
  {const fake={at:Date.now(),today:new Date(Date.now()+9*36e5).toISOString().slice(0,10),signups:[1,Date.now()],active:{d1:1,d7:2,d30:2},daily:[],subjects:[{slug:slugs[0].replace(/\/$/,''),users:1,solved:4,uniq:2,correct:2,wrong:1,bm:1,memo:1,self:1,mock:0,u_solved:1,u_wrong:1,u_bm:1,u_memo:1,u_self:1,u_mock:0}],
    features:{users:1,u_solved:1,u_wrong:1,u_bm:1,u_memo:1,u_self:1,u_mock:0},perUser:[{s:4,subj:1}],events:[{kind:'ask',slug:slugs[0].replace(/\/$/,''),total:3,d7:3}],eventsDaily:[],pending:0,accounts:[{no:1,h:'0'.repeat(64),reset:false,created:1,last:Date.now(),d30:3,slugs:[slugs[0].replace(/\/$/,'')],solved:4,uniq:2,correct:2,wrong:1,bm:1,memo:1,self:1,mock:0}],visits:{total:9,days:[],paths:[{path:'/med-quiz/',n:9}],sizes:[]}};
   let auth=null;await pg.route(/\/stats$/,r=>{auth=r.request().headers().authorization;r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(fake)})});
   await pg.goto(`http://localhost:${port}/stats.html#k=smoke`);const ok=await pg.waitForSelector('.kpi',{timeout:8000}).catch(()=>null);
   const clean=!(await pg.evaluate(()=>location.hash));{await pg.waitForSelector('#acct tbody tr');const n=await pg.$$eval('#acct tbody tr',r=>r.length);if(n!==1)errs.push('통계 계정 리스트 실패 '+n)}console.log('통계 페이지',ok&&auth==='Bearer smoke'&&clean?'OK':'실패');if(!(ok&&auth==='Bearer smoke'&&clean))errs.push('통계 페이지 실패');
   await pg.unroute(/\/stats$/);await pg.evaluate(()=>localStorage.clear())}

  await pg.evaluate(()=>localStorage.clear());await pg.goto(`http://localhost:${port}/`);await pg.waitForSelector('a.subj')}
 for(const s of slugs){await pg.goto(`http://localhost:${port}/${s}`);await pg.click('[data-k="all"]');const hasS=await pg.$('[data-f="s"]');if(hasS)await pg.click('[data-f="mc"]');await pg.click('#start');
  await pg.click('.opt >> nth=0');if(await pg.$('.ex'))errs.push(s+' 정답 확인 전 해설 노출');await pg.click('#chk');const ok=await pg.$('.ex');console.log(s,ok?'OK':'해설 없음');if(!ok)errs.push(s+' 해설 표시 실패');
  /* 관련 개념(해설 아래 요약표 발췌): concepts.json이 있는 과목만 */
  if(await pg.evaluate(()=>{const x=run.q[run.i];return !!D.concepts&&x.dyn&&x.base==='개념'})){const b=await pg.$('#cpt');console.log(s,'관련 개념 칸 없음(개념 조합 문항)',b?'실패':'OK');if(b)errs.push(s+' 개념 조합 문항에 관련 개념 칸이 남음')}
  else if(await pg.evaluate(()=>!!D.concepts)){const c=await pg.waitForSelector('#cpt .cr',{timeout:8000}).catch(()=>null);const n=c?await pg.$$eval('#cpt dl dd',d=>d.length):0;console.log(s,'관련 개념',c&&n?'OK':'실패',n);if(!(c&&n))errs.push(s+' 관련 개념 표시 실패')
   /* 같은 개념 문제로 갔다가 원래 문제로 돌아오기(문제 화면 링크 → 다시 들어가 결과 화면 버튼) */
   if(await pg.$('#cpgo')){const q0=await pg.$eval('#cpt',e=>e.dataset.id);await pg.click('#cpgo');const bk=await pg.waitForSelector('#backo',{timeout:5000}).catch(()=>null);
    if(bk)await bk.click();const q1=await pg.waitForSelector('#cpt',{timeout:5000}).then(e=>e.getAttribute('data-id')).catch(()=>null);
    await pg.click('#cpgo');await pg.evaluate(()=>{for(const x of run.q)run.ans[x.id]=-1;run.i=run.q.length-1;result()});const br=await pg.$('#backr');if(br)await br.click();
    const q2=await pg.waitForSelector('#cpt',{timeout:5000}).then(e=>e.getAttribute('data-id')).catch(()=>null);
    const ok=bk&&q1===q0&&br&&q2===q0;console.log(s,'같은 개념 → 원래 문제',ok?'OK':'실패');if(!ok)errs.push(s+' 같은 개념 문제에서 원래 문제로 돌아가기 실패')}}
  /* 북마크 → 마이노트에 카드가 생기는지 */
  /* 다른 탭에 다녀와도 풀던 문제 유지 */
  {const before=await pg.$eval('.sbar .pg b',e=>e.textContent);await pg.click('[data-v="trend"]').catch(()=>{});await pg.click('[data-v="note"]');const bar=await pg.$('.backq');await pg.click('[data-v="study"]');const after=await pg.$eval('.sbar .pg b',e=>e.textContent).catch(()=>null);
   console.log(s,'탭 이동 후 이어 풀기',bar&&after===before?'OK':'실패');if(!(bar&&after===before))errs.push(s+' 탭 이동 후 문제 유지 실패')}
  /* 새로고침해도 풀던 문제로, 중단하고 나가면 설정 화면의 이어 풀기로, 안 푼 문제만·학습부 번호 */
  {const S=()=>pg.evaluate(()=>run?JSON.stringify([run.i,run.q.map(x=>x.id),run.ans]):'');const a=await S();await pg.reload();await pg.waitForSelector('#home');const b=await S();
   await pg.click('#home');const row=await pg.$('#rsm [data-rs]');const f=await pg.evaluate(()=>pool(true).every(x=>!H(x)[0])&&pool(false).length-pool(true).length===pool(false).filter(x=>H(x)[0]).length&&LECS.every(l=>D.q.some(x=>lecOf(x).includes(l.n))));
   if(row)await row.click();const c=await S();const ok=a&&b===a&&c===a&&f;console.log(s,'새로고침·중단 뒤 이어 풀기',ok?'OK':'실패');if(!ok)errs.push(s+' 새로고침·중단 뒤 이어 풀기 실패')}
  if(await pg.$('#smgo')){const before=await pg.$eval('.sbar .pg b',e=>e.textContent);
   const ord=await pg.$eval('#smgo',e=>e.nextElementSibling&&e.nextElementSibling.id);if(ord!=='aiexp'&&await pg.$('#aiexp'))errs.push(s+' 요약자료 버튼이 AI 해설 바로 왼쪽이 아님');
   const pf=await pg.evaluate(()=>PROF[run.q[run.i].ch]);await pg.click('#smgo');await pg.waitForSelector('#smv details');const op=await pg.$$eval('#smv details[open]',x=>x.length);
   /* 정리표가 없는 교수님 문항이면 펼칠 표가 없는 것이 정상 */const hasT=await pg.$$eval('#smv details summary',(x,p)=>x.some(e=>e.textContent.trim().startsWith(p)),pf);
   await pg.click('.backq');await pg.waitForSelector('.sbar .pg b');const after=await pg.$eval('.sbar .pg b',e=>e.textContent).catch(()=>null);
   const ok=after===before&&(op>0||!hasT);console.log(s,'요약자료 버튼 → 돌아가기',ok?'OK':'실패',before,after,'펼친 교수',op);if(!ok)errs.push(s+' 요약자료 버튼 후 문제 복귀 실패')}
  await pg.click('#bmk');await pg.click('[data-v="note"]');await pg.click('[data-nk="bm"]');const nc=await pg.$('.ncard');{const c=await clsClash(pg);if(c.length)errs.push(s+' 클래스 충돌 '+c)}console.log(s,'마이노트',nc?'OK':'실패');if(!nc)errs.push(s+' 마이노트 북마크 없음');
  /* 자동 생성 문항(gen.js가 있는 과목): 원본 기출의 관련 개념이 나오고, 맞힌 뒤 북마크·메모해도 새로고침한 마이노트에 남는지 */
  if(await pg.evaluate(()=>typeof dynamicQs==='function')){
   const all=await pg.evaluate(()=>[...new Set(dynamicQs(varyChs(),800).map(x=>x.base))].filter(b=>b!=='개념'));
   const miss=await pg.evaluate(async b=>{const C=await cptLoad();return C?b.filter(i=>!cptBody(C,{dyn:true,base:i,id:'G'})):b},all);
   await pg.evaluate(()=>{const x=dynamicQs(varyChs(),800).find(x=>x.base!=='개념');startRun([x],{title:'자동 생성'})});
   await pg.click('.opt >> nth=0');await pg.click('#chk');const c=await pg.waitForSelector('#cpt .cr',{timeout:8000}).catch(()=>null);
   const id=await pg.evaluate(()=>{mark(run.q[0],true);return run.q[0].id});await pg.click('#bmk');
   await pg.reload();await pg.click('[data-v="note"]');await pg.click('[data-nk="bm"]');const kept=await pg.evaluate(i=>!!dkeep[i]&&bm.has(i)&&[...document.querySelectorAll('.ncard')].length===[...bm].filter(b=>byId[b]||wdyn[b]||dkeep[b]).length,id);
   await pg.evaluate(i=>startRun([dkeep[i]],{title:'자동 생성'}),id);await pg.click('#bmk');const gone=await pg.evaluate(i=>!dkeep[i]&&!bm.has(i),id);
   const ok=all.length&&!miss.length&&c&&kept&&gone;console.log(s,'자동 생성 문항 관련 개념·북마크',ok?'OK':'실패',all.length,miss.join(','));if(!ok)errs.push(s+' 자동 생성 문항 관련 개념·북마크 실패')}
  await pg.click('[data-v="study"]');if(await pg.$('.sbar #home'))await pg.click('#home');await pg.click('[data-k="all"]');
  if(hasS){/* 주관식: 답 입력 → 답 확인 → 정답·채점 버튼 → '맞음'으로 바꾸기 */
   await pg.click('[data-f="s"]');await pg.click('#start');await pg.fill('#sa','테스트 답');await pg.click('#chk');
   const sx=await pg.$('.ex .ans');await pg.click('[data-g="1"]');const on=await pg.$('[data-g="1"].on');
   console.log(s,'주관식',sx&&on?'OK':'실패');if(!(sx&&on))errs.push(s+' 주관식 채점 실패');await pg.click('#home');await pg.click('[data-f="all"]')}
  /* 복수 정답(t:'m'): 정답 선지를 모두 골라 확인 → 정답, 하나만 고르면 오답. 시험 모드에서도 배열 답으로 채점 */
  if(await pg.evaluate(()=>D.q.some(x=>x.t==='m'))){
   const id=await pg.evaluate(()=>{const x=D.q.find(q=>q.t==='m');st.mix=false;startRun([x],{title:'smoke'});return x.id});
   const ans=await pg.evaluate(id=>D.q.find(q=>q.id===id).a,id);
   for(const i of ans)await pg.click(`.opt[data-i="${i}"]`);await pg.click('#chk');const vd1=await pg.$eval('.ex .vd',e=>e.textContent).catch(()=>'');
   const r2=await pg.evaluate(id=>{const x=D.q.find(q=>q.id===id);startRun([x],{title:'smoke'});return true},id);
   await pg.click(`.opt[data-i="${ans[0]}"]`);await pg.click('#chk');const vd2=await pg.$eval('.ex .vd',e=>e.textContent).catch(()=>'');
   const ex=await pg.evaluate(id=>{const x=D.q.find(q=>q.id===id);startRun([x],{exam:true,self:true,title:'smoke'});return true},id);
   for(const i of ans)await pg.click(`.opt[data-i="${i}"]`);await pg.evaluate(()=>submitMock());const sc=await pg.$eval('.score',e=>e.textContent).catch(()=>'');
   const ok=vd1.startsWith('정답입니다')&&vd2.startsWith('오답')&&/^1 \/ 1/.test(sc.trim());console.log(s,'복수 정답',ok?'OK':'실패',vd1.slice(0,8),vd2.slice(0,6),sc.trim().slice(0,6));if(!ok)errs.push(s+' 복수 정답 채점 실패');
   await pg.evaluate(()=>{run=null;render()})}
  /* 셀프 시험: 시험 모드 켜기 → 시작 → 제출 → 결과 */
  await pg.click('#exsw');await pg.click('[data-n="10"]');await pg.click('#start');const et=await pg.$('.etop');if(await pg.$('.ex'))errs.push(s+' 셀프 시험 중 해설 노출');if(await pg.$('#cpt'))errs.push(s+' 셀프 시험 중 관련 개념 노출');
  if(await pg.$('.opt')){await pg.click('.opt >> nth=0');const S=()=>pg.evaluate(()=>run&&run.exam?JSON.stringify([run.q.map(x=>x.id),run.ans]):'');const a=await S();await pg.reload();await pg.waitForSelector('.etop');const b=await S();await pg.click('#home');const row=await pg.$('#rsm [data-rs]');if(row)await row.click();const c=await S();
   const ok=a&&b===a&&c===a;console.log(s,'셀프 시험 이어 풀기',ok?'OK':'실패');if(!ok)errs.push(s+' 셀프 시험 이어 풀기 실패')}
  await pg.click('#sub');await pg.click('#cfok');const ssc=await pg.$('.mock .score');console.log(s,'셀프 시험',et&&ssc?'OK':'실패');if(!(et&&ssc))errs.push(s+' 셀프 시험 실패');
  await pg.click('#home');await pg.click('[data-v="exam"]');
  if(await pg.$('#mock')){/* 모의시험: 계획대로 뽑히는지(20회) → 시작 → 답 고르기 → 마지막 문항에서 제출 → 결과·해설 */
   const bad=await pg.evaluate(()=>{const e=[];for(let t=0;t<20;t++){const q=mockBuild();if(q.length!==D.mock.total)e.push('총 '+q.length);if(new Set(q.map(x=>x.id)).size!==q.length)e.push('중복');
     for(const r of D.mock.profs){const n=q.filter(x=>r.ch.includes(x.ch)).length;if(n!==r.n)e.push(r.prof+' '+n+'/'+r.n)}}return [...new Set(e)]});
   if(bad.length)errs.push(s+' 모의시험 구성 '+bad.join(', '));
   await pg.click('#mock');const sel=await pg.$('.opt');if(sel){await sel.click();if(!(await pg.$('.opt.sel')))errs.push(s+' 모의시험 선택 표시 없음');if(await pg.$('.ex'))errs.push(s+' 모의시험 중 해설 노출')}
   await pg.click('#gd .grid button >> nth=-1');await pg.click('#sub');await pg.click('#cfok');
   const sc=await pg.$('.mock .score');await pg.click('#rv');const ex=await pg.$('.ex');
   console.log(s,'모의시험',bad.length?'구성 오류':'구성 OK',sc&&ex?'제출·해설 OK':'실패');if(!(sc&&ex))errs.push(s+' 모의시험 제출 실패');
   await pg.click('#home');if(await pg.$('#mockre'))errs.push(s+' 제출 후 진행 기록이 남음')}
  await pg.click('[data-v="study"]');
  const mf=JSON.parse(fs.readFileSync(path.join(root,s,'card.json'))).missing_figs||{};
  if(Object.keys(mf).length&&!(await pg.$('footer.miss')))errs.push(s+' 그림 누락 안내 없음');
  const sm=await pg.$('.tabs [data-v="summary"]');if(sm){await sm.click();await pg.waitForSelector('#app details');
   const n=await pg.$$eval('#app details',d=>d.length);await pg.$$eval('#app details',d=>d.forEach(x=>x.open=true));await pg.$$eval('#app img',a=>a.forEach(i=>i.loading='eager'));
   await pg.waitForFunction(()=>[...document.querySelectorAll('#app details[open] img')].every(i=>i.complete),null,{timeout:15000});
   const bad=await pg.$$eval('#app details[open] img',a=>a.filter(i=>!i.naturalWidth).map(i=>i.getAttribute('src')));
   const tb=await pg.$$eval('#app .sheet table',t=>t.length);console.log(s,'요약자료',n,'명 · 표',tb,'개',bad.length?'그림 깨짐':'OK');if(!n)errs.push(s+' 요약자료 비어 있음');if(bad.length)errs.push(s+' 요약자료 그림 깨짐 '+bad);
   /* 표 안 사진(figure.fr)이 퀴즈 페이지의 .fr(가로 줄) 스타일을 받아 안쪽 여백 때문에 작아지지 않았는지 */
   {const fr=await pg.$$eval('#app .sheet figure.fr',a=>a.filter(f=>{const i=f.querySelector('img');return i&&i.getBoundingClientRect().width<f.getBoundingClientRect().width-4}).length);if(fr)errs.push(s+' 요약자료 표 안 사진이 칸보다 작게 그려짐('+fr+'개)')}
   const zvd=await pg.evaluate(()=>{const z=document.getElementById('zv');return z?getComputedStyle(z).display:'none'});if(zvd!=='none')errs.push(s+' 요약자료 확대 보기 막대가 닫힌 상태에서 보임');
   {const vs=pg.viewportSize();await pg.setViewportSize({width:390,height:800});await pg.evaluate(()=>{const d=document.querySelector('#app .sheet')?.closest('details');if(d)d.open=true});await pg.waitForTimeout(300);const sh=await pg.$('#app .sheet.fit');if(!sh)errs.push(s+' 요약자료 좁은 화면 맞춤 표 없음');if(sh){await sh.click();await pg.waitForTimeout(300);
    const zs=await pg.evaluate(()=>{const z=document.getElementById('zv');const t=z&&z.querySelector('table');return z&&z.classList.contains('on')&&t?getComputedStyle(t).borderCollapse:'닫힘'});
    if(zs!=='collapse')errs.push(s+' 요약자료 확대 보기 표 서식 깨짐('+zs+')');else console.log(s,'요약자료 확대 보기 표 OK');
    await pg.evaluate(()=>{const b=document.querySelector('#zv [data-z=close]');if(b)b.click()});await pg.waitForTimeout(200)}await pg.setViewportSize(vs)}
   await pg.goto(`http://localhost:${port}/${s}`);await pg.click('[data-k="all"]');}
  if(JSON.parse(fs.readFileSync(path.join(root,s,'card.json'))).ask){/* 홍렌AI: Worker 없이도 구절 검색 결과가 나오는지 */
   await pg.goto(`http://localhost:${port}/${s}`);await pg.evaluate(()=>{if(D.ask)D.ask.worker=''});await pg.click('#askbtn');await pg.fill('#askp textarea','교수님이 강조한 내용');await pg.click('#askp form button');
   const ok=await pg.waitForSelector('#askp .askp',{timeout:10000,state:'attached'}).catch(()=>null);console.log(s,'홍렌AI 패널',ok?'OK':'실패');if(!ok)errs.push(s+' 학습부에 묻기 검색 실패');
   /* 크게 보기: 페이지를 떠나지 않고 큰 창으로 펼쳤다가 배경을 누르면 작아짐 */
   await pg.click('#askp .full');const bigOk=await pg.$eval('#askp',e=>e.classList.contains('big'));await pg.click('#askbd',{position:{x:5,y:300}});const smallOk=!(await pg.$eval('#askp',e=>e.classList.contains('big')));
   console.log(s,'홍렌AI 크게 보기',bigOk&&smallOk?'OK':'실패');if(!(bigOk&&smallOk))errs.push(s+' 크게 보기 실패');
   /* 글씨 크기: 가+ 두 번 → 배율·대화 글씨가 커지고 새로고침 뒤에도 유지, 좁은 화면에서 머리줄이 넘치지 않음 */
   {const f0=await pg.$eval('#askp .log',e=>parseFloat(getComputedStyle(e).fontSize));await pg.click('#askp .zm[data-d="1"]');await pg.click('#askp .zm[data-d="1"]');
    const z=await pg.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--hrz').trim());const f1=await pg.$eval('#askp .log',e=>parseFloat(getComputedStyle(e).fontSize));
    await pg.reload();await pg.click('#askbtn');await pg.waitForSelector('#askp .log');const f2=await pg.$eval('#askp .log',e=>parseFloat(getComputedStyle(e).fontSize));
    const vs=pg.viewportSize();await pg.setViewportSize({width:360,height:740});await pg.waitForTimeout(150);
    const fit=await pg.$eval('#askp header',h=>h.scrollWidth<=h.clientWidth+1&&[...h.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect(),q=h.getBoundingClientRect();return r.right<=q.right+1&&r.height>=28}));
    await pg.setViewportSize(vs);await pg.click('#askp .zm[data-d="-1"]');await pg.click('#askp .zm[data-d="-1"]');
    const back=await pg.$eval('#askp .log',e=>parseFloat(getComputedStyle(e).fontSize));
    const zok=z==='1.3'&&f1>f0*1.25&&Math.abs(f2-f1)<.1&&fit&&Math.abs(back-f0)<.1;console.log(s,'홍렌AI 글씨 크기',zok?'OK':'실패',f0,f1,f2,back,fit);if(!zok)errs.push(s+' 홍렌AI 글씨 크기 실패')}
   await pg.click('#askp .askx');const shut=await pg.$eval('#askp',e=>getComputedStyle(e).display==='none');console.log(s,'홍렌AI 닫기',shut?'OK':'실패');if(!shut)errs.push(s+' 학습부에 묻기 닫기 실패');
   /* 드래그 선택 → 'AI에게 묻기' → 선택 구절·문항 맥락이 Worker 요청에 실리는지(가짜 Worker) */
   let sent=null;await pg.route('https://w.test/ask',r=>{sent=JSON.parse(r.request().postData());r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({answer:'**핵심**\n- 항목 [1]\n| a | b |\n|---|---|\n| 1<br>줄 | 2 【1†L3】 |',provider:'test',hits:[{lec:1,h:'',text:'구절',title:'t',prof:'p',ver:'검안'}]})})});
   await pg.goto(`http://localhost:${port}/${s}`);await pg.evaluate(()=>{D.ask.worker='https://w.test'});await pg.click('[data-k="all"]');await pg.click('#start');
   await pg.evaluate(()=>{const e=document.querySelector('#app .qv .stem');const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r)});
   const sb=await pg.waitForSelector('#asksel:not([hidden])',{timeout:5000}).catch(()=>null);
   if(sb){await sb.click();await pg.click('#askp .quick button >> nth=0');await pg.waitForSelector('#askp .ai sup',{timeout:10000}).catch(()=>null)}
   const mdok=await pg.$('#askp .ai td br')&&!(await pg.$eval('#askp .ai',e=>e.textContent.includes('<br>')||e.textContent.includes('†')))&&await pg.$('#askp .ai b')&&await pg.$('#askp .ai li sup')&&await pg.$('#askp .ai table');if(!mdok)errs.push(s+' AI 답 마크다운 표시 실패');
   const good=sent&&sent.sel&&sent.ctx.includes('문항')&&!sent.ctx.includes('정답 ')&&Array.isArray(sent.hist);console.log(s,'드래그 선택 질문',good?'OK':'실패');if(!good)errs.push(s+' 드래그 선택 질문 실패 '+JSON.stringify(sent).slice(0,200));
   const closed=await pg.$$eval('#askp .log details',d=>d.every(x=>!x.open));if(!closed)errs.push(s+' 학습부 구절이 펼쳐져 있음');
   /* 홍렌AI 탭(큰 화면): 질문 → 답, 떠 있는 버튼은 숨김 */
   await pg.click('[data-v="ai"]');await pg.waitForSelector('#aipage textarea');await pg.fill('#aipage textarea','큰 화면 질문');await pg.click('#aipage form button');
   const big=await pg.waitForSelector('#aipage .ai sup',{timeout:10000}).catch(()=>null);const fb=await pg.$eval('#askbtn',e=>getComputedStyle(e).display==='none');
   console.log(s,'홍렌AI 탭',big&&fb?'OK':'실패');if(!(big&&fb))errs.push(s+' 홍렌AI 탭 실패');
   /* 선지 글자 드래그 → 'AI에게 묻기' 버튼, 선지는 골라지지 않음 */
   await pg.goto(`http://localhost:${port}/${s}`);await pg.evaluate(()=>{D.ask.worker='https://w.test'});await pg.click('[data-k="all"]');if(await pg.$('[data-f="mc"]'))await pg.click('[data-f="mc"]');await pg.click('#start');
   {/* 선지 글자를 선택(범위 지정) → 버튼 표시, 그 상태의 클릭은 선지 고르기로 치지 않음 */
    /* 선지가 한 글자뿐인 문항(예: '가·나·다' 조합 문항)은 두 글자 이상만 질문 대상이라 다음 문항으로 넘긴다 */
    for(let k=0;k<20&&!(await pg.evaluate(()=>[...document.querySelectorAll('.opt > span:not(.orig)')].some(e=>e.textContent.trim().length>=2)));k++){if(!(await pg.$('#nx:not([disabled])')))break;await pg.click('#nx')}
    await pg.evaluate(()=>{const e=[...document.querySelectorAll('.opt > span:not(.orig)')].sort((x,y)=>y.textContent.length-x.textContent.length)[0];
     const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);window.__optSel=e.closest('.opt')});
    const ob=await pg.waitForSelector('#asksel:not([hidden])',{timeout:5000}).catch(()=>null);
    await pg.evaluate(()=>window.__optSel.click());const picked=await pg.$('.opt.sel');
    console.log(s,'선지 드래그 질문',ob&&!picked?'OK':'실패');if(!ob||picked)errs.push(s+' 선지 드래그 실패')}
   /* 문항 머리 'AI 해설' 버튼 → 바로 해설 요청 */
   sent=null;await pg.click('#aiexp');await pg.waitForFunction(()=>document.querySelectorAll('#askp .ai').length&&!document.querySelector('#askp .dots'),null,{timeout:10000}).catch(()=>null);
   const ex=sent&&/해설/.test(sent.q)&&sent.ctx.includes('문항')&&sent.sq&&sent.sq.length>10;console.log(s,'AI 해설 버튼',ex?'OK':'실패');if(!ex)errs.push(s+' AI 해설 버튼 실패');
   await pg.unroute('https://w.test/ask');
   await pg.goto(`http://localhost:${port}/${s}`);await pg.click('[data-k="all"]')}
  const pdf=await pg.$('a.pdf[download]');if(pdf){const h=await pdf.getAttribute('href');if(!fs.existsSync(path.join(root,s,decodeURIComponent(h))))errs.push(s+' PDF 링크 깨짐')}}
 /* 로그인·마이노트 동기화: 가짜 Worker로 첫 로그인(계정 만들기) → 서버 기록 합치기 → 북마크 변경이 서버로 감 */
 {const W=JSON.parse(fs.readFileSync(path.join(root,'config/ask.json'))).worker.replace(/\/$/,'');let puts=[],made=false;
  if(W){await pg.route(W+'/**',r=>{const u=new URL(r.request().url()),m=r.request().method();const J=(o,s=200)=>r.fulfill({status:s,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type, authorization','access-control-allow-methods':'GET, POST, PUT, OPTIONS'},body:JSON.stringify(o)});
    if(u.pathname==='/auth'){const b=JSON.parse(r.request().postData());if(!b.create&&!made)return J({need_create:true},404);made=true;return J({token:'a'.repeat(64),created:true})}
    if(u.pathname==='/notes'&&m==='GET')return J({data:{bm:['SERVER-ONLY']},updated:5});
    if(u.pathname==='/notes'&&m==='PUT'){puts.push(JSON.parse(r.request().postData()));return J({updated:6})}
    return J({ok:true})});
   const s0=slugs[0];await pg.goto(`http://localhost:${port}/${s0}`);await pg.evaluate(()=>{localStorage.clear()});await pg.reload();
   await pg.click('#loginbtn');await pg.fill('#ac-sid','2024123456');await pg.fill('#ac-pin','1234');await pg.click('#acct .acgo');
   await pg.waitForSelector('#acct .new:not([hidden])');await pg.fill('#ac-pin2','1234');
   await pg.click('#acct .acgo');const key=s0.replace(/\/$/,'')+'_bm';await pg.waitForFunction(k=>(localStorage.getItem(k)||'').includes('SERVER-ONLY'),key,{timeout:10000}).catch(()=>null);await pg.waitForLoadState('load');await pg.waitForTimeout(800);
   const st=await pg.evaluate(s=>({bm:localStorage.getItem(s+'_bm'),lab:document.getElementById('loginbtn').getAttribute('aria-label')}),s0.replace(/\/$/,''));
   const ok1=(st.bm||'').includes('SERVER-ONLY')&&st.lab.includes('2024123456');
   await pg.click('[data-k="all"]');await pg.click('#start');await pg.click('#bmk');await pg.waitForTimeout(2500);
   const ok2=puts.some(p=>(p.data.bm||[]).length>=2);
   console.log('로그인·동기화',ok1&&ok2?'OK':'실패',JSON.stringify(st),puts.length);if(!(ok1&&ok2))errs.push('로그인·동기화 실패');
   await pg.evaluate(()=>localStorage.clear())}}
 await b.close();srv.close();if(errs.length){console.log('오류',errs);process.exit(1)}console.log('smoke OK',slugs.length,'과목')})();
