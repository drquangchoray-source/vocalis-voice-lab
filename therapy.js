'use strict';
/* Vocalis v2 — sàng lọc, phân độ 5 cấp, định hướng vùng tổn thương, tập âm ngữ trị liệu, dự báo phục hồi.
   TẤT CẢ ngưỡng dưới đây là quy tắc thử nghiệm dựa trên y văn, CHƯA được kiểm định trên dữ liệu lâm sàng.
   Dùng chung với app.js: $, records, pitch, avg, fmt. */

/* ---------- Hàm thuần (có test đơn vị) ---------- */
const st=(f,ref)=>12*Math.log2(f/ref);
const median=a=>{if(!a.length)return null;const b=[...a].sort((x,y)=>x-y),m=b.length>>1;return b.length%2?b[m]:(b[m-1]+b[m])/2};
const pct=(a,p)=>{if(!a.length)return null;const b=[...a].sort((x,y)=>x-y);return b[Math.min(b.length-1,Math.max(0,Math.round(p*(b.length-1))))]};
/* grade theo ngưỡng: cuts tăng dần; higherWorse=true nghĩa là giá trị lớn => nặng hơn */
function gradeBy(v,cuts,higherWorse=true){if(v===null||v===undefined||!Number.isFinite(v))return null;let g=0;for(const c of cuts)if(higherWorse?v>=c:v<c)g++;return Math.min(4,g)}
const DOMAIN={
  f0shift:{label:'Thay đổi F0 trung bình (|Δ| % so với trước mổ)',cuts:[5,10,15,25],hi:true},
  f0sd:{label:'Mất ổn định cao độ (tỷ số SD F0 sau/trước)',cuts:[1.3,1.6,2,3],hi:true},
  loud:{label:'Giảm cường độ (dB, cùng thiết bị)',cuts:[2,4,6,10],hi:true},
  mpt:{label:'Thời gian phát âm tối đa – MPT (giây)',cuts:[15,12,9,6],hi:false},
  range:{label:'Biên độ cao độ (bán cung)',cuts:[20,15,10,6],hi:false},
  vhi:{label:'VHI-10 (điểm)',cuts:[12,18,25,32],hi:true},
  f0i:{label:'Giảm F0 của /i/ (%) – nguyên âm cao',cuts:[5,10,15,25],hi:true},
  vsa:{label:'Thu hẹp diện tích nguyên âm F1–F2 (%)',cuts:[10,20,30,45],hi:true}};
const GRADES=['Độ 0 · Không thay đổi','Độ 1 · Nhẹ','Độ 2 · Trung bình','Độ 3 · Nặng','Độ 4 · Rất nặng'];
/* m: {f0shift,f0sd,loud,mpt,range,vhi,f0dir,sym:{...},days} */
function assessCore(m){
  const doms=[];for(const k in DOMAIN){const d=DOMAIN[k],g=gradeBy(m[k],d.cuts,d.hi);if(g!==null)doms.push({k,label:d.label,value:m[k],g})}
  if(doms.length<2)return{ok:false,doms,msg:'Cần ít nhất 2 nhóm dữ liệu (ví dụ: VHI-10 + MPT, hoặc bản thu trước & sau mổ).'};
  const gs=doms.map(d=>d.g),mean=avg(gs),mx=Math.max(...gs);
  let grade=Math.max(Math.round(mean),mx-1);const s=m.sym||{};
  if(s.aspiration||s.stridor)grade=Math.max(grade,2);if(s.stridor)grade=Math.max(grade,3);
  grade=Math.min(4,grade);
  const G=k=>doms.find(d=>d.k===k)?.g??0,has=k=>doms.some(d=>d.k===k);
  const rln=G('mpt')*2+G('loud')*1.5+G('f0sd')*1.5+(s.breathy?3:0)+(s.aspiration?4:0)+(s.weakCough?2:0)+(s.stridor?4:0);
  const rlnMax=(has('mpt')?8:0)+(has('loud')?6:0)+(has('f0sd')?6:0)+13;
  const eb=G('range')*2+G('f0i')*2+(m.f0dir<0?G('f0shift')*1.5:0)+(s.highPitch?4:0)+(s.fatigue?2:0)+(s.projection?2:0);
  const ebMax=(has('range')?8:0)+(has('f0i')?8:0)+(has('f0shift')?6:0)+8;
  const nn=G('vsa')*1.5+(m.days!=null&&m.days<=14?3:0)+(grade<=2?2:0)+(s.tight?3:0)+(s.improving?3:0)+(s.neckPain?1:0);
  const nnMax=12+(has('vsa')?6:0);
  const pattern=[{k:'RLN',name:'Thần kinh thanh quản quặt ngược (RLN) – liệt/yếu dây thanh',v:rln/rlnMax},
    {k:'EBSLN',name:'Nhánh ngoài thần kinh thanh quản trên (EBSLN) – cơ nhẫn giáp',v:eb/ebMax},
    {k:'NN',name:'Không do thần kinh (đặt nội khí quản, phù nề, dính/cơ trước khí quản, cơ năng)',v:nn/nnMax}].sort((a,b)=>b.v-a.v);
  return{ok:true,doms,mean,grade,changed:grade>=1,pattern,red:!!(s.stridor||s.aspiration)}}
/* Điểm lượt tập. frames: [{t,db,f0}]; p: {type,target,base,tol} */
function scoreTrial(frames,p){
  const voiced=frames.filter(f=>f.f0!==null&&f.db>-55),dur=frames.length?frames[frames.length-1].t:0,fb=[];let score=0,parts={};
  const span=a=>a.length?a[a.length-1].t-a[0].t:0;
  if(p.type==='duration'){const on=frames.filter(f=>f.db>-55);const d=longestRun(on);parts.dur=Math.min(1,d/p.target);score=100*parts.dur;fb.push(`Kéo dài ${d.toFixed(1)}/${p.target} s.`);if(parts.dur<.8)fb.push('Hít sâu bằng bụng trước, thở ra đều và chậm hơn.')}
  else if(p.type==='sustain'){const d=longestRun(voiced),sts=voiced.map(f=>st(f.f0,median(voiced.map(x=>x.f0)))),sd=sts.length>2?Math.sqrt(avg(sts.map(x=>x*x))):9,dbs=voiced.map(f=>f.db),dsd=dbs.length>2?Math.sqrt(avg(dbs.map(x=>(x-avg(dbs))**2))):9;
    parts.dur=Math.min(1,d/p.target);parts.stab=Math.max(0,Math.min(1,(1.2-sd)/0.9));parts.loud=Math.max(0,Math.min(1,(6-dsd)/4));score=50*parts.dur+35*parts.stab+15*parts.loud;
    fb.push(`Kéo dài ${d.toFixed(1)}/${p.target} s · dao động cao độ ${sd.toFixed(2)} bán cung · dao động cường độ ${dsd.toFixed(1)} dB.`);
    if(parts.dur<.8)fb.push('Chưa đủ thời gian: lấy hơi sâu hơn, giọng nhẹ hơn để tiết kiệm hơi.');if(parts.stab<.6)fb.push('Cao độ chưa đều: giữ một nốt ổn định, không ép giọng.');if(parts.loud<.6)fb.push('Cường độ dao động: giữ luồng hơi đều.')}
  else if(p.type==='hold'){const tgt=p.base*2**(p.target/12),inb=voiced.filter(f=>Math.abs(st(f.f0,tgt))<=p.tol).length,d=span(voiced);
    parts.acc=voiced.length?inb/voiced.length:0;parts.dur=Math.min(1,d/5);score=70*parts.acc+30*parts.dur;const off=voiced.length?median(voiced.map(f=>st(f.f0,tgt))):0;
    fb.push(`Mục tiêu ${tgt.toFixed(0)} Hz · ${Math.round(parts.acc*100)}% thời gian đúng nốt (±${p.tol} bán cung).`);if(parts.acc<.7)fb.push(off>0?`Đang cao hơn mục tiêu ~${off.toFixed(1)} bán cung: hạ giọng.`:`Đang thấp hơn mục tiêu ~${(-off).toFixed(1)} bán cung: nâng giọng nhẹ.`);if(parts.dur<.8)fb.push('Giữ nốt ít nhất 5 giây.')}
  else if(p.type==='glideUp'||p.type==='glideDown'){const f=voiced.map(x=>x.f0),up=p.type==='glideUp';
    const rng=f.length>4?st(pct(f,.95),pct(f,.05)):0;let good=0,n=0;const sm=[];for(let i=2;i<f.length-2;i++)sm.push(median(f.slice(i-2,i+3)));
    for(let i=1;i<sm.length;i++){const d=st(sm[i],sm[i-1]);if(Math.abs(d)<.05)continue;n++;if(up?d>0:d<0)good++}
    parts.range=Math.min(1,rng/p.target);parts.mono=n?good/n:0;parts.cont=frames.length?Math.min(1,voiced.length/Math.max(1,frames.filter(x=>x.db>-55).length)):0;
    score=50*parts.range+30*parts.mono+20*parts.cont;fb.push(`Biên độ lướt ${rng.toFixed(1)}/${p.target} bán cung · ${Math.round(parts.mono*100)}% đúng hướng ${up?'lên':'xuống'}.`);
    if(parts.range<.8)fb.push(up?'Lướt lên cao hơn, có thể sang giọng gió (falsetto) nhẹ nhàng.':'Bắt đầu cao hơn và lướt xuống sâu hơn.');if(parts.mono<.7)fb.push('Lướt liền mạch một chiều, không nhảy nốt.');if(parts.cont<.7)fb.push('Giọng bị đứt quãng: giữ hơi liên tục.')}
  else if(p.type==='loud'){const tgt=p.baseDb+p.target,in_=voiced.filter(f=>f.db>=tgt).length,clip=frames.some(f=>f.db>-3);
    parts.acc=voiced.length?in_/voiced.length:0;parts.dur=Math.min(1,span(voiced)/4);score=60*parts.acc+20*parts.dur+(clip?0:20);
    fb.push(`Đạt ngưỡng ${tgt.toFixed(0)} dBFS trong ${Math.round(parts.acc*100)}% thời gian.`);if(parts.acc<.7)fb.push('Tăng lực thở từ bụng, mở miệng rộng hơn — không siết cổ.');if(clip)fb.push('Quá to / sát mic: lùi mic, giảm lực, tránh gắng sức.')}
  score=Math.round(Math.max(0,Math.min(100,score)));
  const verdict=score>=80?'Đúng – đạt':score>=60?'Gần đạt':'Chưa đúng';return{score,verdict,fb,parts,dur}}
function longestRun(fr,gap=.25){let best=0,s=null,prev=null;for(const f of fr){if(prev===null||f.t-prev>gap)s=f.t;prev=f.t;best=Math.max(best,f.t-s)}return best}
/* Hồi quy tuyến tính chỉ số mức độ theo ngày → ngày dự kiến đạt < 0.5 */
function projectRecovery(hist){const h=hist.filter(x=>x.days!=null&&Number.isFinite(x.index));if(h.length<2)return null;
  const xs=h.map(x=>x.days),ys=h.map(x=>x.index),mx=avg(xs),my=avg(ys),sxx=avg(xs.map(x=>(x-mx)**2));if(sxx<1)return null;
  const b=avg(xs.map((x,i)=>(x-mx)*(ys[i]-my)))/sxx,a=my-b*mx;return{slope:b,intercept:a,day:b<0?(0.5-a)/b:null}}

/* ---------- Thu âm dùng chung cho đo lường & tập ---------- */
const Cap={on:false};
async function capture({maxSec=10,onFrame,silenceStop=0}){
  if(Cap.on||active)throw new Error('busy');if(!navigator.mediaDevices?.getUserMedia)throw new Error('nomic');
  const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  const c=new AudioContext();await c.resume();const src=c.createMediaStreamSource(s),pr=c.createScriptProcessor(2048,1,1),g=c.createGain();g.gain.value=0;src.connect(pr);pr.connect(g);g.connect(c.destination);
  Cap.on=true;const frames=[];let n=0,lastVoice=null,begun=false;
  return new Promise(res=>{const end=()=>{if(!Cap.on)return;Cap.on=false;pr.onaudioprocess=null;pr.disconnect();src.disconnect();s.getTracks().forEach(t=>t.stop());c.close().catch(()=>{});clearTimeout(to);res(frames)};
    Cap.stop=end;const to=setTimeout(end,maxSec*1000);
    pr.onaudioprocess=e=>{const x=e.inputBuffer.getChannelData(0);let sum=0;for(const v of x)sum+=v*v;n+=x.length;const t=n/c.sampleRate,db=Math.max(-100,20*Math.log10(Math.sqrt(sum/x.length)||1e-5)),f0=db>-55?pitch(new Float32Array(x),c.sampleRate):null;
      const f={t,db,f0};frames.push(f);onFrame&&onFrame(f,frames);if(db>-50){lastVoice=t;begun=true}if(silenceStop&&begun&&t-lastVoice>silenceStop)end()}})}

/* ---------- Đo MPT & biên độ ---------- */
const extra={pre:{},post:{}};const ph=()=>$('phase').value;
async function measure(kind){const out=$(kind+'Out');try{out.textContent='Đang thu… nhấn lại để dừng';$(kind+'Btn').textContent='■ Dừng';
  const fr=await capture(kind==='mpt'?{maxSec:45,silenceStop:1.5,onFrame:(f)=>{out.textContent=`Đang thu · ${f.t.toFixed(1)} s`}}:{maxSec:12,onFrame:(f)=>{if(f.f0)out.textContent=`${f.f0.toFixed(0)} Hz`}});
  if(kind==='mpt'){const v=longestRun(fr.filter(f=>f.db>-50&&f.f0!==null),.3);extra[ph()].mpt=Math.max(extra[ph()].mpt||0,v);out.textContent=`Lần này ${v.toFixed(1)} s · tốt nhất (${ph()==='pre'?'trước':'sau'} mổ) ${extra[ph()].mpt.toFixed(1)} s`}
  else{const f=fr.filter(x=>x.f0).map(x=>x.f0);if(f.length<10){out.textContent='Không đủ khung hữu thanh, thử lại.'}else{const lo=pct(f,.05),hi=pct(f,.95),r=st(hi,lo);extra[ph()].range=Math.max(extra[ph()].range||0,r);extra[ph()].lo=lo;extra[ph()].hi=hi;out.textContent=`${lo.toFixed(0)}–${hi.toFixed(0)} Hz = ${r.toFixed(1)} bán cung · tốt nhất ${extra[ph()].range.toFixed(1)}`}}
 }catch(e){out.textContent=e.message==='busy'?'Đang có một phiên thu khác.':'Không truy cập được mic.'}finally{$(kind+'Btn').textContent=kind==='mpt'?'● Đo MPT':'● Đo biên độ'}}
['mpt','range'].forEach(k=>$(k+'Btn').onclick=()=>Cap.on?Cap.stop():measure(k));

/* ---------- VHI-10 & triệu chứng ---------- */
const VHI=['Người khác khó nghe tôi nói vì giọng','Tôi hết hơi khi nói','Ở nơi ồn người khác khó hiểu tôi','Giọng tôi thay đổi trong ngày','Gia đình khó nghe tôi gọi trong nhà','Tôi ít dùng điện thoại hơn mong muốn','Tôi căng thẳng khi nói chuyện vì giọng','Tôi ngại giao tiếp vì giọng','Tôi thấy bất lợi vì giọng nói','Vấn đề giọng làm tôi buồn bực'];
$('vhi').innerHTML=VHI.map((q,i)=>`<div class="vhi-row"><span>${i+1}. ${q}</span><select data-q="${i}">${[0,1,2,3,4].map(v=>`<option>${v}</option>`).join('')}</select></div>`).join('');
const vhiSum=()=>[...document.querySelectorAll('#vhi select')].reduce((s,x)=>s+Number(x.value),0);let vhiTouched=false;
$('vhi').onchange=()=>{vhiTouched=true;$('vhiSum').textContent=vhiSum()};
const SYM=[['breathy','Giọng thở hơi, yếu, nói hụt hơi'],['aspiration','Sặc / ho khi uống nước lỏng'],['weakCough','Ho yếu, khó khạc'],['highPitch','Khó lên giọng cao / không hát được nốt cao'],['fatigue','Mỏi giọng nhanh khi nói lâu'],['projection','Khó nói to / gọi xa'],['tight','Cảm giác căng, vướng vùng cổ khi nuốt/nói'],['neckPain','Đau vết mổ khi nói'],['improving','Giọng đang cải thiện dần từng ngày'],['stridor','Khó thở, thở rít (dấu hiệu cảnh báo)']];
$('sym').innerHTML=SYM.map(([k,t])=>`<label><input type="checkbox" data-s="${k}"> ${t}</label>`).join('');
const symState=()=>Object.fromEntries([...document.querySelectorAll('#sym input')].map(x=>[x.dataset.s,x.checked]));
$('sym').onchange=()=>{const s=symState();$('redflag').innerHTML=s.stridor?'<div class="alert">⚠ Khó thở/thở rít sau mổ tuyến giáp có thể do liệt dây thanh hai bên hoặc máu tụ cổ — cần khám cấp cứu ngay, không tự tập.</div>':s.aspiration?'<div class="alert">⚠ Sặc khi uống: cần đánh giá nuốt; dùng tư thế cúi cằm, uống chất đặc hơn theo hướng dẫn bác sĩ.</div>':''};

/* ---------- Tổng hợp đo lường ---------- */
const daysPost=()=>{const d=$('surgeryDate').value;return d?Math.floor((Date.now()-new Date(d).getTime())/864e5):null};
function collect(){const m={sym:symState(),days:daysPost()},sh=[],sd=[],ld=[],dirs=[];
  for(const v of vowels){const a=records['pre_'+v],b=records['post_'+v];if(!a||!b)continue;
    if(a.meanF0&&b.meanF0){sh.push(Math.abs(b.meanF0-a.meanF0)/a.meanF0*100);dirs.push(b.meanF0-a.meanF0)}
    if(a.sdF0&&b.sdF0)sd.push(b.sdF0/a.sdF0);if(a.meanDb!=null&&b.meanDb!=null)ld.push(a.meanDb-b.meanDb)}
  if(sh.length){m.f0shift=avg(sh);m.f0dir=Math.sign(avg(dirs))}if(sd.length)m.f0sd=avg(sd);if(ld.length)m.loud=Math.max(0,avg(ld));
  const p=extra.post.mpt!=null?extra.post:extra[ph()];if(p.mpt!=null)m.mpt=p.mpt;if(p.range!=null)m.range=p.range;
  if(vhiTouched)m.vhi=vhiSum();if(typeof formantMetrics==='function'){const fm=formantMetrics();if(fm.f0iDrop!=null)m.f0i=fm.f0iDrop;if(fm.vsa!=null)m.vsa=fm.vsa}return m}
let lastAssess=null;
$('assessBtn').onclick=()=>{const m=collect(),r=assessCore(m),o=$('assessOut');lastAssess={m,r};
  if(!r.ok){o.innerHTML=`<div class="alert">${r.msg}</div>`;return}
  const pr=r.pattern[0];
  o.innerHTML=`<div class="verdict ${r.changed?'bad':'ok'}">${r.changed?'CÓ thay đổi giọng nói sau phẫu thuật':'KHÔNG ghi nhận thay đổi giọng có ý nghĩa'}</div>
  <div class="grade">${GRADES.map((g,i)=>`<div class="g${i} ${i===r.grade?'on':''}">${g}</div>`).join('')}</div>
  <small class="muted">Chỉ số mức độ liên tục: ${r.mean.toFixed(2)} / 4 · ${r.doms.length} nhóm dữ liệu${m.days!=null?` · ngày ${m.days} sau mổ`:''}</small>
  <table class="dom"><thead><tr><th>Nhóm đo</th><th>Giá trị</th><th>Cấp</th></tr></thead><tbody>${r.doms.map(d=>`<tr><td>${d.label}</td><td>${fmt(d.value)}</td><td>${d.g}</td></tr>`).join('')}</tbody></table>
  <p><b>Định hướng vùng tổn thương</b> (mức độ phù hợp của mẫu hình, không phải xác suất):</p>
  ${r.pattern.map(p=>`<div class="hbar"><span>${p.name}</span><span class="track"><i style="width:${Math.round(p.v*100)}%"></i></span><span>${Math.round(p.v*100)}%</span></div>`).join('')}
  <p>${r.changed?(pr.v<.25?'Mẫu hình chưa đặc hiệu.':`Mẫu hình nghiêng về <b>${pr.name}</b>.`)+' Đề nghị <b>nội soi thanh quản</b> để đánh giá vận động dây thanh'+(pr.k==='EBSLN'?' (chú ý nghiêng thanh môn, dây thanh chùng khi phát âm cao; cân nhắc EMG cơ nhẫn giáp)':pr.k==='RLN'?' (bất động/giảm vận động dây thanh một bên, khe hở thanh môn khi phát âm)':'')+'.':'Tiếp tục theo dõi định kỳ (1 tuần, 1, 3, 6 tháng).'}</p>
  ${r.red?'<div class="alert">⚠ Có triệu chứng cảnh báo — ưu tiên khám chuyên khoa trước khi tập.</div>':''}
  <small class="muted">Thuật toán quy tắc thử nghiệm: mỗi nhóm đo được chia 0–4 theo ngưỡng tham khảo (MPT, VHI-10, biên độ cao độ, ΔF0, F0 /i/, SD F0, cường độ, diện tích nguyên âm F1–F2); cấp chung = max(làm tròn trung bình, cấp cao nhất − 1). Chưa kiểm định độ nhạy/độ đặc hiệu.</small>`;
  buildPlan()};

/* ---------- Lưu trữ cục bộ theo mã ---------- */
const subj=()=>($('subject').value.trim()||'chua-co-ma');const KEY=()=>'vocalis_v2_'+subj();
const store={get(){try{return JSON.parse(localStorage.getItem(KEY()))||{hist:[],log:[]}}catch{return{hist:[],log:[]}}},set(v){try{localStorage.setItem(KEY(),JSON.stringify(v))}catch{}}};
$('saveAssess').onclick=()=>{if(!lastAssess?.r.ok){$('assessOut').insertAdjacentHTML('afterbegin','<div class="alert">Hãy phân tích trước khi lưu.</div>');return}if(!$('subject').value.trim()){alert('Nhập mã nghiên cứu ẩn danh trước khi lưu.');return}
  const d=store.get();d.hist.push({date:new Date().toISOString(),days:lastAssess.m.days,index:lastAssess.r.mean,grade:lastAssess.r.grade,pattern:lastAssess.r.pattern[0].k,m:lastAssess.m});store.set(d);renderProg();alert('Đã lưu lần khám vào trình duyệt của máy này.')};
$('wipe').onclick=()=>{if(confirm('Xóa toàn bộ lần khám và nhật ký tập đã lưu của mã '+subj()+'?')){localStorage.removeItem(KEY());renderProg();renderLog()}};
$('subject').addEventListener('change',()=>{renderProg();renderLog()});

/* ---------- Bài tập (tổng hợp từ y văn: Vocal Function Exercises – Stemple; Resonant Voice Therapy; SOVT/ống hút; liệu pháp tăng cường độ; tập cao độ cho EBSLN) ---------- */
const EX=[
 {id:'breath',name:'Thở bụng & kéo dài âm /s/',type:'duration',target:15,tags:['RLN','NN','ALL'],how:'1. Ngồi thẳng, một tay đặt lên bụng.\n2. Hít vào bằng mũi 3 giây, bụng phồng lên, vai không nhô.\n3. Thở ra chậm qua âm “sss” đều, dài nhất có thể.\n4. Nghỉ 2 nhịp thở rồi lặp lại.',why:'Tăng kiểm soát luồng hơi, nền tảng của mọi bài tập; an toàn ngay tuần đầu sau mổ.'},
 {id:'hum',name:'Ngân “mmm” cộng hưởng (Resonant voice)',type:'hold',target:0,tol:1.5,tags:['EBSLN','NN','ALL'],how:'1. Môi khép nhẹ, răng hở, lưỡi thả lỏng.\n2. Ngân “mmm” ở cao độ thoải mái, cảm nhận rung ở môi và mũi.\n3. Giữ 5 giây, không ép cổ họng.',why:'Tạo rung dây thanh hiệu quả với ít lực va chạm; giảm căng cơ sau mổ.'},
 {id:'straw',name:'Phát âm qua ống hút (SOVT)',type:'sustain',target:8,tags:['RLN','EBSLN','NN','ALL'],how:'1. Ngậm ống hút nhỏ (ống hút uống nước).\n2. Phát âm “u” qua ống hút, giọng nhẹ, đều.\n3. Giữ 8 giây; có thể lướt cao độ lên xuống nhẹ nhàng.',why:'Đường dẫn khí bán bít tạo áp lực ngược, giúp dây thanh khép hiệu quả mà không gắng sức.'},
 {id:'vfe1',name:'VFE 1 – Kéo dài /i/ nhẹ nhàng',type:'sustain',target:12,tags:['RLN','NN','ALL'],how:'1. Hít sâu bằng bụng.\n2. Phát âm “i” ở nốt thoải mái, nhỏ nhẹ nhưng rõ, kéo dài nhất có thể.\n3. Mục tiêu tăng dần tới bằng MPT trước mổ.',why:'Bài khởi động của chuỗi Vocal Function Exercises (Stemple): 2 lần mỗi bài, 2 lần/ngày.'},
 {id:'vfe2',name:'VFE 2 – Lướt lên với “ô”',type:'glideUp',target:12,tags:['EBSLN','RLN','ALL'],how:'1. Môi tròn như nói “ô”.\n2. Lướt liền mạch từ nốt thấp nhất lên nốt cao nhất, không đứt quãng.\n3. Cho phép chuyển sang giọng gió ở đoạn cao.',why:'Kéo giãn và tăng hoạt động cơ nhẫn giáp — trọng tâm khi tổn thương EBSLN.'},
 {id:'vfe3',name:'VFE 3 – Lướt xuống với “ô”',type:'glideDown',target:12,tags:['EBSLN','RLN','ALL'],how:'1. Bắt đầu ở nốt cao thoải mái.\n2. Lướt liền mạch xuống nốt thấp nhất, không bóp cổ.',why:'Tăng kiểm soát cơ giáp phễu và chuyển giọng mượt.'},
 {id:'vfe4',name:'VFE 4 – Giữ nốt (5 nốt C-D-E-F-G)',type:'hold',target:2,tol:1,tags:['RLN','EBSLN','ALL'],how:'1. Nghe cao độ mục tiêu.\n2. Phát âm “ô” đúng nốt đó, nhỏ nhẹ, giữ ổn định 5–10 giây.\n3. Lần lượt 0, 2, 4, 5, 7 bán cung trên F0 thoải mái.',why:'Tăng sức bền, độ ổn định cao độ; phần “power exercise” của VFE.'},
 {id:'high',name:'Lướt cao /i/ vào giọng gió (cho EBSLN)',type:'glideUp',target:18,tags:['EBSLN'],how:'1. Bắt đầu “i” ở giọng nói.\n2. Lướt lên thật cao vào giọng gió (như tiếng kêu “uii”).\n3. Nhẹ nhàng, không la hét; nghỉ 20 giây giữa các lượt.',why:'Tập chuyên biệt căng dây thanh qua cơ nhẫn giáp, giúp phục hồi giọng cao.'},
 {id:'loud',name:'Tăng cường độ có kiểm soát “a”',type:'loud',target:6,tags:['RLN'],how:'1. Hít sâu bằng bụng, mở miệng rộng.\n2. Nói “a” to hơn bình thường như gọi người ở phòng bên, nhưng KHÔNG siết cổ.\n3. Giữ 4–5 giây. Chỉ tập khi bác sĩ đã cho phép.',why:'Tăng khép thanh môn cho liệt dây thanh một bên (nguyên lý liệu pháp tăng cường độ). Tránh khi có đau, sặc nhiều, khó thở.'}];
const DOSE=['Duy trì: 1 lần/ngày, mỗi bài 1–2 lượt; vệ sinh giọng (uống đủ nước, tránh la hét, nghỉ giọng).',
 'Độ 1: 2 lần/ngày, mỗi bài 2 lượt, tổng ~10 phút/lần, 5–7 ngày/tuần, trong 4–6 tuần.',
 'Độ 2: 2–3 lần/ngày, mỗi bài 2–3 lượt, ~10–15 phút/lần; tái đánh giá sau 2–4 tuần.',
 'Độ 3: 3 lần/ngày, buổi ngắn 5–10 phút, nghỉ giọng giữa các bài; nên có chuyên gia âm ngữ trị liệu giám sát.',
 'Độ 4: chỉ thở bụng, ngân nhẹ, ống hút; cần khám chuyên khoa và giám sát trực tiếp trước khi tập thêm.'];
let plan=EX.map(e=>e.id),planGrade=null,planReps=3;
function buildPlan(){const r=lastAssess?.r;if(r?.ok){const k=r.pattern[0].v>=.25&&r.changed?r.pattern[0].k:'ALL';planGrade=r.grade;
  plan=EX.filter(e=>r.grade>=4?['breath','hum','straw'].includes(e.id):e.tags.includes(k)||(k!=='ALL'&&e.tags.includes('ALL')&&['breath','straw','vfe1','vfe4'].includes(e.id))).map(e=>e.id);
  if(r.red)plan=plan.filter(id=>id!=='loud');planReps=[2,4,6,6,4][r.grade]}
  $('exSel').innerHTML=EX.map(e=>`<option value="${e.id}">${plan.includes(e.id)?'★ ':''}${e.name}</option>`).join('');
  $('dose').innerHTML=`<b>Cường độ tập đề xuất</b><br><small>${planGrade==null?'Chưa phân độ — mặc định mức độ 1. ':''}${DOSE[planGrade??1]}<br>★ = bài trong kế hoạch.</small>`;loadEx()}
const curEx=()=>EX.find(e=>e.id===$('exSel').value);
function baseF0(){const v=Number($('baseF0').value);if(v>=60&&v<=400)return v;const r=records['post_a']||records['pre_a'];return r?.meanF0||null}
function loadEx(){const e=curEx();$('exName').textContent=e.name;$('exHow').textContent=e.how;$('exWhy').textContent='Mục đích: '+e.why;$('exTarget').value=e.target;
  $('tone').disabled=e.type!=='hold';$('exChartTitle').textContent=e.type==='duration'||e.type==='loud'?'Cường độ trực tiếp (dBFS)':'Cao độ trực tiếp (bán cung so với F0 thoải mái)';exFrames=[];drawEx()}
$('exSel').onchange=loadEx;
$('speak').onclick=()=>{const e=curEx();if(!('speechSynthesis' in window))return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(e.name+'. '+e.how.replace(/\d\. /g,''));u.lang='vi-VN';u.rate=.95;speechSynthesis.speak(u)};
$('tone').onclick=()=>{const b=baseF0();if(!b){$('exResult').textContent='Cần F0 thoải mái: nhập tay hoặc thu nguyên âm /a/ ở mục 01.';return}const c=new AudioContext(),o=c.createOscillator(),g=c.createGain();o.type='triangle';o.frequency.value=b*2**(Number($('exTarget').value)/12);g.gain.setValueAtTime(0,c.currentTime);g.gain.linearRampToValueAtTime(.2,c.currentTime+.05);g.gain.linearRampToValueAtTime(0,c.currentTime+1.6);o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+1.7);o.onended=()=>c.close()};
let exFrames=[],exParams=null;
function drawEx(){const c=$('exChart'),dpr=devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight;if(!w)return;c.width=w*dpr;c.height=h*dpr;const g=c.getContext('2d');g.scale(dpr,dpr);
  const e=curEx(),isDb=e.type==='duration'||e.type==='loud',lo=isDb?-80:-12,hi=isDb?0:24,p={l:34,r:10,t:10,b:22},W=w-p.l-p.r,H=h-p.t-p.b,T=Math.max(isDb&&e.type==='duration'?Number($('exTarget').value)+3:12,exFrames.at(-1)?.t||0);
  const Y=v=>p.t+H*(1-(Math.max(lo,Math.min(hi,v))-lo)/(hi-lo)),X=t=>p.l+W*t/T;g.font='9px sans-serif';g.fillStyle='#93a58f';
  for(let i=0;i<=4;i++){const v=hi-(hi-lo)*i/4,y=Y(v);g.strokeStyle='#eaf0e9';g.beginPath();g.moveTo(p.l,y);g.lineTo(w-p.r,y);g.stroke();g.fillText(Math.round(v),2,y+3)}
  for(let i=0;i<=4;i++)g.fillText((T*i/4).toFixed(0)+' s',X(T*i/4)-6,h-5);
  const b=exParams?.base||baseF0(),tg=Number($('exTarget').value);
  if(e.type==='hold'){g.fillStyle='#55a17e22';g.fillRect(p.l,Y(tg+(e.tol||1)),W,Y(tg-(e.tol||1))-Y(tg+(e.tol||1)))}
  if(e.type==='loud'&&exParams){g.fillStyle='#55a17e22';g.fillRect(p.l,Y(0),W,Y(exParams.baseDb+tg)-Y(0))}
  if(e.type==='duration'||e.type==='sustain'){g.strokeStyle='#e0a93a';g.setLineDash([4,4]);g.beginPath();g.moveTo(X(tg),p.t);g.lineTo(X(tg),p.t+H);g.stroke();g.setLineDash([])}
  g.strokeStyle='#227554';g.lineWidth=2;g.beginPath();let pen=false;
  for(const f of exFrames){const v=isDb?f.db:(f.f0&&b?st(f.f0,b):null);if(v===null){pen=false;continue}const x=X(f.t),y=Y(v);pen?g.lineTo(x,y):g.moveTo(x,y);pen=true}g.stroke()}
$('exStart').onclick=async()=>{const e=curEx(),b=baseF0();if(e.type==='hold'&&!b){$('exResult').textContent='Cần F0 thoải mái: nhập tay hoặc thu nguyên âm /a/ ở mục 01.';return}
  const a=records['post_a']||records['pre_a'];exParams={type:e.type,target:Number($('exTarget').value)||e.target,base:b||150,tol:e.tol||1,baseDb:a?.meanDb??-30};exFrames=[];
  $('exStart').disabled=true;$('exStop').disabled=false;$('exResult').textContent='Đang tập… làm theo hướng dẫn.';
  try{const fr=await capture({maxSec:e.type==='duration'||e.type==='sustain'?exParams.target+8:15,silenceStop:e.type==='duration'||e.type==='sustain'?1.5:0,onFrame:(f,all)=>{exFrames=all;
      $('exLive').textContent=e.type==='duration'||e.type==='loud'?`${f.db.toFixed(0)} dBFS · ${f.t.toFixed(1)} s`:f.f0?`${f.f0.toFixed(0)} Hz · ${b?st(f.f0,b).toFixed(1)+' bán cung':''}`:'…';drawEx()}});
    const r=scoreTrial(fr,exParams),cls=r.score>=80?'ok':r.score>=60?'mid':'bad';
    $('exResult').innerHTML=`<span class="big ${cls}">${r.score}/100 · ${r.verdict}</span><br>${r.fb.join('<br>')}`;
    if('speechSynthesis' in window&&$('exResult')){const u=new SpeechSynthesisUtterance(`${r.verdict}. ${r.score} điểm.`);u.lang='vi-VN';speechSynthesis.speak(u)}
    const d=store.get();d.log.push({date:new Date().toISOString(),ex:e.id,score:r.score,verdict:r.verdict,fb:r.fb[0],sec:r.dur});if($('subject').value.trim())store.set(d);renderLog(d)}
  catch(err){$('exResult').textContent=err.message==='busy'?'Đang có một phiên thu khác.':'Không truy cập được mic.'}
  finally{$('exStart').disabled=false;$('exStop').disabled=true}};
$('exStop').onclick=()=>Cap.on&&Cap.stop();
let sessionLog=[];
function renderLog(d){d=d||store.get();const today=new Date().toDateString(),t=d.log.filter(x=>new Date(x.date).toDateString()===today),mins=t.reduce((s,x)=>s+(x.sec||0),0)/60;
  const target=plan.length*planReps;$('todayLoad').textContent=`Hôm nay: ${t.length}/${target} lượt · ${mins.toFixed(1)} phút phát âm`+(mins>20?' · ⚠ nên nghỉ giọng':'');
  $('exLog').innerHTML=d.log.slice(-12).reverse().map(x=>`<tr><td>${new Date(x.date).toLocaleString('vi-VN')}</td><td>${EX.find(e=>e.id===x.ex)?.name||x.ex}</td><td>${x.score}</td><td class="${x.score>=80?'ok':x.score>=60?'mid':'bad'}">${x.verdict}</td><td>${x.fb||''}</td></tr>`).join('')||'<tr><td colspan="5" style="text-align:center">Chưa có lượt tập. Nhập mã nghiên cứu để lưu nhật ký.</td></tr>';renderProg()}

/* ---------- Dự báo phục hồi ---------- */
const PRIOR={RLN:'Liệt/yếu RLN tạm thời: phần lớn hồi phục trong 6 tháng (thường 1–3 tháng nếu chỉ do giãn/căng dây thần kinh). Chưa hồi phục sau 6 tháng → cân nhắc EMG, tiêm/phẫu thuật nội khí quản; sau 12 tháng được xem là vĩnh viễn.',
 EBSLN:'Tổn thương EBSLN: thường cải thiện trong 1–3 tháng; một phần kéo dài, ảnh hưởng chủ yếu giọng cao và sức bền.',
 NN:'Thay đổi không do thần kinh (đặt ống, phù nề, căng cơ): thường cải thiện trong 2–4 tuần, đa số trước 3 tháng.'};
function renderProg(){const d=store.get(),h=d.hist,c=$('progChart'),dpr=devicePixelRatio||1,w=c.clientWidth,hh=c.clientHeight;if(!w)return;c.width=w*dpr;c.height=hh*dpr;const g=c.getContext('2d');g.scale(dpr,dpr);
  const pr=projectRecovery(h),maxD=Math.max(60,...h.map(x=>x.days||0),pr?.day&&pr.day<400?pr.day+14:0),p={l:30,r:10,t:10,b:22},W=w-p.l-p.r,H=hh-p.t-p.b,X=x=>p.l+W*x/maxD,Y=v=>p.t+H*(1-v/4);
  g.font='9px sans-serif';for(let i=0;i<=4;i++){g.strokeStyle='#eaf0e9';g.beginPath();g.moveTo(p.l,Y(i));g.lineTo(w-p.r,Y(i));g.stroke();g.fillStyle='#93a58f';g.fillText(i,12,Y(i)+3)}
  for(let i=0;i<=4;i++)g.fillText(Math.round(maxD*i/4)+' ngày',X(maxD*i/4)-10,hh-5);
  const ok=h.filter(x=>x.days!=null);g.fillStyle='#227554';ok.forEach(x=>{g.beginPath();g.arc(X(x.days),Y(x.index),4,0,7);g.fill()});
  if(pr){g.strokeStyle='#e0a93a';g.setLineDash([5,4]);g.beginPath();g.moveTo(X(0),Y(Math.min(4,Math.max(0,pr.intercept))));const xe=maxD;g.lineTo(X(xe),Y(Math.min(4,Math.max(0,pr.intercept+pr.slope*xe))));g.stroke();g.setLineDash([])}
  if(!ok.length){g.fillStyle='#9aab96';g.textAlign='center';g.fillText('Lưu ≥2 lần khám (có ngày phẫu thuật) để xem xu hướng',p.l+W/2,p.t+H/2);g.textAlign='left'}
  const last=h.at(-1),logs=d.log.filter(x=>Date.now()-new Date(x.date)<14*864e5),days=new Set(logs.map(x=>new Date(x.date).toDateString())).size,
    sc=logs.length?avg(logs.map(x=>x.score)):null,first=logs.slice(0,5),lastL=logs.slice(-5);
  let txt=`<b>Tuân thủ 14 ngày:</b> ${days}/14 ngày có tập (${Math.round(days/14*100)}%) · ${logs.length} lượt${sc!=null?` · điểm TB ${sc.toFixed(0)}`:''}${first.length>=3&&lastL.length>=3?` · xu hướng điểm ${avg(lastL.map(x=>x.score))-avg(first.map(x=>x.score))>=0?'tăng':'giảm'}`:''}<br>`;
  if(pr&&pr.slope<0&&pr.day!=null)txt+=`<b>Dự báo theo xu hướng:</b> chỉ số mức độ giảm ${(-pr.slope*30).toFixed(2)} điểm/tháng; ước đạt mức “không thay đổi” (&lt;0,5) quanh <b>ngày ${Math.max(0,Math.round(pr.day))} sau mổ</b> (~${(Math.max(0,pr.day)/30).toFixed(1)} tháng).<br>`;
  else if(pr)txt+=`<b>Xu hướng:</b> chưa cải thiện (độ dốc ${pr.slope>=0?'+':''}${(pr.slope*30).toFixed(2)}/tháng) — cần tái khám chuyên khoa, đặc biệt nếu > 4–6 tuần sau mổ.<br>`;
  if(last)txt+=`<b>Khung y văn theo mẫu hình gần nhất:</b> ${PRIOR[last.pattern]||''}`;
  txt+='<br><small class="muted">Dự báo dựa trên ít điểm dữ liệu, tuyến tính, chưa kiểm định; tập âm ngữ trị liệu sớm được báo cáo giúp cải thiện chỉ số VHI sau mổ tuyến giáp, nhưng không thay đổi việc dây thần kinh có hồi phục hay không.</small>';
  $('progOut').innerHTML=txt}
addEventListener('resize',()=>{drawEx();renderProg()});
buildPlan();renderLog();
