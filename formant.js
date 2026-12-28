'use strict';
/* Vocalis v3 — phân tích formant F1–F3 (LPC), biểu đồ tổng hợp F0–F3, sơ đồ nguyên âm F1–F2 và điều hướng nhiều trang.
   Ước tính LPC trên trình duyệt; chưa đối chiếu với Praat. Formant phản ánh ống thanh âm (họng–miệng), không trực tiếp phản ánh dây thần kinh. */

/* ---------- LPC ---------- */
function lowpassDecimate(x,sr,target=11025){const q=Math.max(1,Math.round(sr/target));if(q===1)return{y:x,fs:sr};
  const N=31,h=new Float32Array(N),fc=.45/q;let s=0;for(let i=0;i<N;i++){const n=i-(N-1)/2,w=.54-.46*Math.cos(2*Math.PI*i/(N-1));h[i]=(n===0?2*fc:Math.sin(2*Math.PI*fc*n)/(Math.PI*n))*w;s+=h[i]}
  for(let i=0;i<N;i++)h[i]/=s;const m=Math.floor((x.length-N)/q),y=new Float32Array(Math.max(0,m));
  for(let k=0;k<m;k++){let a=0;const o=k*q;for(let i=0;i<N;i++)a+=h[i]*x[o+i];y[k]=a}return{y,fs:sr/q}}
function levinson(r,p){const a=new Float64Array(p+1);a[0]=1;let e=r[0];if(e<=0)return null;
  for(let i=1;i<=p;i++){let k=-r[i];for(let j=1;j<i;j++)k-=a[j]*r[i-j];k/=e;const t=a.slice();for(let j=1;j<i;j++)a[j]=t[j]+k*t[i-j];a[i]=k;e*=1-k*k;if(e<=0)return null}return a}
/* nghiệm đa thức z^p + a1 z^(p-1) + ... + ap bằng Durand–Kerner */
function polyRoots(a){const p=a.length-1,re=new Float64Array(p),im=new Float64Array(p);
  for(let i=0;i<p;i++){const ang=2*Math.PI*i/p+.4;re[i]=.9*Math.cos(ang);im[i]=.9*Math.sin(ang)}
  for(let it=0;it<200;it++){let moved=0;for(let i=0;i<p;i++){let vr=1,vi=0;for(let k=1;k<=p;k++){const nr=vr*re[i]-vi*im[i]+a[k],ni=vr*im[i]+vi*re[i];vr=nr;vi=ni}
      let dr=1,di=0;for(let j=0;j<p;j++){if(j===i)continue;const xr=re[i]-re[j],xi=im[i]-im[j],nr=dr*xr-di*xi,ni=dr*xi+di*xr;dr=nr;di=ni}
      const den=dr*dr+di*di||1e-30,qr=(vr*dr+vi*di)/den,qi=(vi*dr-vr*di)/den;re[i]-=qr;im[i]-=qi;moved=Math.max(moved,Math.abs(qr)+Math.abs(qi))}if(moved<1e-10)break}
  return[...re].map((r,i)=>[r,im[i]])}
function frameFormants(x,fs,order=12){const n=x.length,w=new Float64Array(n);let prev=0;
  for(let i=0;i<n;i++){const v=x[i]-.97*prev;prev=x[i];w[i]=v*(.54-.46*Math.cos(2*Math.PI*i/(n-1)))}
  const r=new Float64Array(order+1);for(let l=0;l<=order;l++){let s=0;for(let i=0;i<n-l;i++)s+=w[i]*w[i+l];r[l]=s}r[0]*=1.0001;
  const a=levinson(r,order);if(!a)return null;
  const f=polyRoots(a).filter(([re,im])=>im>0).map(([re,im])=>{const mag=Math.hypot(re,im);return{f:Math.atan2(im,re)*fs/(2*Math.PI),bw:-Math.log(mag)*fs/Math.PI}})
    .filter(p=>p.f>150&&p.f<fs/2-200&&p.bw>0&&p.bw<500).sort((x,y)=>x.f-y.f);
  return f.length>=3?f.slice(0,3).map(p=>p.f):null}
function formantTrack(x,sr,t0=0,t1=Infinity){const{y,fs}=lowpassDecimate(x,sr),win=Math.round(.03*fs),hop=Math.round(.01*fs),out=[];
  for(let s=0;s+win<=y.length;s+=hop){const t=(s+win/2)/fs;if(t<t0||t>t1)continue;const fr=y.subarray(s,s+win);let e=0;for(const v of fr)e+=v*v;
    if(20*Math.log10(Math.sqrt(e/win)||1e-9)<-48)continue;const F=frameFormants(fr,fs);if(F)out.push({t,f1:F[0],f2:F[1],f3:F[2]})}return out}
function analyzeFormants(r){const x=new Float32Array(r.samples);let o=0;for(const c of r.chunks){x.set(c,o);o+=c.length}
  r.formants=formantTrack(x,r.sr,.5,r.samples/r.sr-.3);const med=k=>median(r.formants.map(f=>f[k]));
  r.F1=med('f1');r.F2=med('f2');r.F3=med('f3')}
/* diện tích tứ giác nguyên âm (Hz²) theo thứ tự i–e–a–o–u trên mặt phẳng F2–F1 */
function vowelArea(pts){const order=['i','e','a','o','u'].map(v=>pts[v]).filter(p=>p&&p.F1&&p.F2);if(order.length<3)return null;
  let s=0;for(let i=0;i<order.length;i++){const p=order[i],q=order[(i+1)%order.length];s+=p.F2*q.F1-q.F2*p.F1}return Math.abs(s)/2}
function vowelPts(phase){const o={};for(const v of vowels){const r=records[phase+'_'+v];if(r?.F1)o[v]=r}return o}

/* ---------- Trang biểu đồ F0–F3 ---------- */
const COL={f0:'#227554',f1:'#d9733d',f2:'#2f6fb5',f3:'#7a4fb8'};
function fSel(){const s=$('fRec'),keys=Object.keys(records),cur=s.value;s.innerHTML=keys.length?keys.map(k=>{const[p,v]=k.split('_');return`<option value="${k}">/${v}/ · ${p==='pre'?'trước mổ':'sau mổ'}</option>`}).join(''):'<option value="">Chưa có bản thu</option>';if(keys.includes(cur))s.value=cur}
function drawTracks(){const c=$('fChart'),dpr=devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight;if(!w)return;c.width=w*dpr;c.height=h*dpr;const g=c.getContext('2d');g.scale(dpr,dpr);
  const r=records[$('fRec').value],p={l:44,r:12,t:12,b:24},W=w-p.l-p.r,H=h-p.t-p.b,lo=Math.log(50),hi=Math.log(4000),Y=f=>p.t+H*(1-(Math.log(Math.max(50,Math.min(4000,f)))-lo)/(hi-lo)),T=r?.duration||6,X=t=>p.l+W*Math.min(1,t/T);
  g.font='10px sans-serif';for(const f of[50,100,200,500,1000,2000,4000]){const y=Y(f);g.strokeStyle='#eaf0e9';g.beginPath();g.moveTo(p.l,y);g.lineTo(w-p.r,y);g.stroke();g.fillStyle='#93a58f';g.fillText(f>=1000?f/1000+'k':f,6,y+3)}
  for(let i=0;i<=4;i++)g.fillText((T*i/4).toFixed(1)+' s',X(T*i/4)-10,h-6);
  if(!r){g.fillStyle='#9aab96';g.textAlign='center';g.fillText('Thu nguyên âm ở trang Phân tích để xem F0, F1, F2, F3',p.l+W/2,p.t+H/2);g.textAlign='left';return}
  g.fillStyle=COL.f0;for(const f of r.frames)if(f.f0)g.fillRect(X(f.t)-1,Y(f.f0)-1,2.4,2.4);
  for(const k of['f1','f2','f3']){g.fillStyle=COL[k];for(const f of r.formants||[])g.fillRect(X(f.t)-1,Y(f[k])-1,2.4,2.4)}}
function drawVowelChart(){const c=$('vChart'),dpr=devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight;if(!w)return;c.width=w*dpr;c.height=h*dpr;const g=c.getContext('2d');g.scale(dpr,dpr);
  const p={l:44,r:14,t:14,b:30},W=w-p.l-p.r,H=h-p.t-p.b,X=f2=>p.l+W*(3000-Math.max(500,Math.min(3000,f2)))/2500,Y=f1=>p.t+H*(Math.max(200,Math.min(1100,f1))-200)/900;
  g.font='10px sans-serif';g.fillStyle='#93a58f';for(const f of[200,400,600,800,1000]){g.strokeStyle='#eaf0e9';g.beginPath();g.moveTo(p.l,Y(f));g.lineTo(w-p.r,Y(f));g.stroke();g.fillText(f,8,Y(f)+3)}
  for(const f of[3000,2500,2000,1500,1000,500]){g.fillText(f,X(f)-10,h-14)}g.fillText('F2 (Hz) →  trước … sau lưỡi',p.l+W/2-60,h-2);g.save();g.translate(10,p.t+H/2+20);g.rotate(-Math.PI/2);g.restore();
  for(const[ph,col]of[['pre','#2f6fb5'],['post','#d9733d']]){const pts=vowelPts(ph),ord=['i','e','a','o','u'].filter(v=>pts[v]);if(!ord.length)continue;
    g.strokeStyle=col;g.fillStyle=col+'22';g.lineWidth=2;g.beginPath();ord.forEach((v,i)=>{const x=X(pts[v].F2),y=Y(pts[v].F1);i?g.lineTo(x,y):g.moveTo(x,y)});if(ord.length>2){g.closePath();g.fill()}g.stroke();
    g.fillStyle=col;g.font='600 13px sans-serif';for(const v of ord){const x=X(pts[v].F2),y=Y(pts[v].F1);g.beginPath();g.arc(x,y,4,0,7);g.fill();g.fillText(v,x+6,y-6)}}
  if(!Object.keys(vowelPts('pre')).length&&!Object.keys(vowelPts('post')).length){g.fillStyle='#9aab96';g.textAlign='center';g.fillText('Sơ đồ nguyên âm F1–F2 sẽ hiện khi có bản thu',p.l+W/2,p.t+H/2);g.textAlign='left'}}
function formantMetrics(){const pre=vowelPts('pre'),post=vowelPts('post'),a0=vowelArea(pre),a1=vowelArea(post),m={vsaPre:a0,vsaPost:a1};
  if(a0&&a1)m.vsa=Math.max(0,(a0-a1)/a0*100);const i0=records.pre_i,i1=records.post_i;if(i0?.meanF0&&i1?.meanF0)m.f0iDrop=Math.max(0,(i0.meanF0-i1.meanF0)/i0.meanF0*100);
  const sh=[];for(const v of vowels)if(pre[v]&&post[v])sh.push((Math.abs(post[v].F1-pre[v].F1)/pre[v].F1+Math.abs(post[v].F2-pre[v].F2)/pre[v].F2)/2*100);if(sh.length)m.fshift=avg(sh);return m}
function renderFormant(){fSel();drawTracks();drawVowelChart();
  const rows=[];for(const v of vowels)for(const ph of['pre','post']){const r=records[ph+'_'+v];if(r)rows.push(`<tr><td>${v}</td><td>${ph==='pre'?'Trước mổ':'Sau mổ'}</td><td>${fmt(r.meanF0)}</td><td>${fmt(r.F1,0)}</td><td>${fmt(r.F2,0)}</td><td>${fmt(r.F3,0)}</td><td>${r.F1&&r.F2?fmt(r.F2/r.F1,2):'—'}</td><td>${r.formants?.length??0}</td></tr>`)}
  $('fTable').innerHTML=rows.join('')||'<tr><td colspan="8" style="text-align:center">Chưa có bản thu.</td></tr>';
  const m=formantMetrics();$('fSummary').innerHTML=`<b>Diện tích nguyên âm (VSA)</b>: trước ${m.vsaPre?Math.round(m.vsaPre/1000)+' k Hz²':'—'} · sau ${m.vsaPost?Math.round(m.vsaPost/1000)+' k Hz²':'—'}${m.vsa!=null?` · giảm ${m.vsa.toFixed(0)}%`:''}<br>
  <b>F0 của /i/</b> (nguyên âm cao, nhạy với cơ nhẫn giáp): ${m.f0iDrop!=null?`giảm ${m.f0iDrop.toFixed(1)}%`:'cần bản thu /i/ trước & sau'}<br>
  <b>Dịch chuyển F1/F2 trung bình</b>: ${m.fshift!=null?m.fshift.toFixed(1)+'%':'—'}<br>
  <small class="muted">Cách đọc: F0 (dây thanh) liên quan trực tiếp tổn thương thần kinh — F0 /i/ thấp, biên độ hẹp gợi ý EBSLN; F0 dao động, MPT ngắn gợi ý RLN. F1–F3 phản ánh hình dạng họng–miệng: VSA co lại hay F1/F2 dịch chuyển gợi ý thay đổi cấu âm, đau, phù nề hoặc căng cơ vùng cổ (nhóm không do thần kinh), không xác định được dây thần kinh. Kết quả này được đưa vào trang Sàng lọc &amp; phân độ.</small>`}
$('fRec').onchange=()=>drawTracks();
$('fToAssess').onclick=()=>{location.hash='assess'};
/* bản thu mới → cập nhật trang formant */
const _table=table;table=function(){_table();if(currentPage()==='formant')renderFormant();else fSel()};

/* ---------- Điều hướng nhiều trang ---------- */
const PAGES={analyze:['.heading','#wsMain'],comparison:['#comparison'],formant:['#formant'],assess:['#assess'],therapy:['#therapy'],prognosis:['#prognosis'],protocol:['.protocol']};
const currentPage=()=>{const h=location.hash.slice(1);return PAGES[h]?h:'analyze'};
function route(){const cur=currentPage();for(const[k,sels]of Object.entries(PAGES))for(const s of sels)document.querySelectorAll(s).forEach(el=>el.classList.toggle('page-off',k!==cur));
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.getAttribute('href')==='#'+cur));
  $('session').classList.toggle('page-off',cur==='protocol');
  requestAnimationFrame(()=>{try{draw()}catch{}try{drawEx()}catch{}try{renderProg()}catch{}if(cur==='formant')renderFormant()});scrollTo(0,0)}
addEventListener('hashchange',route);addEventListener('resize',()=>{if(currentPage()==='formant'){drawTracks();drawVowelChart()}});route();
