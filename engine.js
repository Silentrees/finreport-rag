'use strict';
// Pure JS: the web UI and the evaluator use the very same retrieval pipeline.
const terms=s=>(s.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z]+|\d{4,}/g)||[])
  .flatMap(x=>/^[\u4e00-\u9fff]/.test(x)?Array.from({length:x.length-1},(_,i)=>x.slice(i,i+2)):[x]);
const aliases={
 '营业收入':['营收','营业收入'], '归属于上市公司股东的净利润':['归母净利','归属于上市公司股东的净利润'],
 '经营活动产生的现金流量净额':['经营现金流','经营性现金流','经营活动现金流','经营活动产生的现金流量净额','经营净现金流'],
 '归属于上市公司股东的扣除非经常性损益的净利润':['扣非','扣除非经常性损益的净利润'],
 '总资产':['资产总额','总资产'],'基本每股收益':['基本每股收益','每股收益','EPS'],
 '归属于上市公司股东的净资产':['归母净资产','股东的净资产'],
 '销售费用':['销售费用'],'管理费用':['管理费用'],'研发费用':['研发费用'],'营业成本':['营业成本'],
 '投资活动产生的现金流量净额':['投资现金流','投资活动产生的现金流量净额'],
 '筹资活动产生的现金流量净额':['筹资现金流','筹资活动产生的现金流量净额']
};
const labels=['营业收入','归母净利润','经营现金流净额','扣非归母净利润','总资产','基本每股收益','归母净资产','销售费用','管理费用','研发费用','营业成本','投资现金流净额','筹资现金流净额'];
const label=m=>labels[Object.keys(aliases).indexOf(m)];
const floatArr=s=>new Float32Array(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);
const num=x=>Number((x||'').replace(/[,，%％]/g,'').replace(/−/g,'-')||NaN);
const money=x=>Math.abs(x)>=1e8?(x/1e8).toFixed(2)+' 亿元':(x/1e4).toFixed(2)+' 万元';
const textOf=b=>b.text||[b.header,...b.rows].map(r=>r.join(' | ')).join('\n');
const sum=a=>a.reduce((x,y)=>x+y,0);
function createEngine(db){
 const {docs,blocks,lengths,post,dim,words}=db, N=blocks.length, avg=sum(lengths)/N;
 const basis=floatArr(db.basis), vectors=floatArr(db.vectors);
 const lookup=new Map(words.map((w,i)=>[w,i]));
 const alias={贵州茅台:'茅台',泸州老窖:'泸州',洋河股份:'洋河',古井贡酒:'古井',天佑德酒:'天佑德',皇台酒业:'皇台'};
 const groups=Object.fromEntries(docs.map(d=>[d.name,[]]));
 blocks.forEach((b,i)=>groups[b.company].push(i));
 function scores(query){
   const bm=new Float32Array(N),v=new Float32Array(dim),freq=new Map();
   for(const w of terms(query))freq.set(w,1+(freq.get(w)||0));
   for(const [w,count] of freq){
     let l=post[w]||[],idf=Math.log(1+(N-l.length+.5)/(l.length+.5));
     for(const [i,f] of l)bm[i]+=idf*f*2.5/(f+1.5*(.25+.75*lengths[i]/avg));
     let pos=lookup.get(w);
     if(pos!==undefined)for(let j=0;j<dim;j++)v[j]+=Math.log1p(count)*basis[pos*dim+j];
   }
   const norm=Math.hypot(...v)||1,cos=new Float32Array(N);
   for(let j=0;j<dim;j++)v[j]/=norm;
   for(let i=0;i<N;i++){
     let s=0;
     for(let j=0;j<dim;j++)s+=v[j]*vectors[i*dim+j];
     cos[i]=s;
   }
   return {bm,cos,v};
 }
 function ask(q){
   q=q.trim().slice(0,220);
   let names=docs.filter(d=>[d.name,d.code,alias[d.name]].some(x=>x&&q.includes(x))).map(d=>d.name);
   let clean=q;
   for(const d of docs)if(names.includes(d.name))for(const key of [d.name,d.code,alias[d.name]])if(key)clean=clean.replaceAll(key,' ');
   const all=!names.length,scope=all?Object.keys(groups):names;
   let metrics=Object.keys(aliases).filter(m=>aliases[m].some(x=>q.includes(x)));
   if(q.includes('扣非')&&!/和归母|与归母|归母净利润和/.test(q))metrics=metrics.filter(m=>label(m)!=='归母净利润');
   const m=metrics[0],why=/原因|为何|为什么|解释|归因|由于/.test(q),parent=q.includes('母公司')&&!q.includes('归属于母公司');
   const channel=/直销|批发代理|自营/.test(q),ratio=/占比|占.*多少|比重/.test(q);
   const query=clean.replace(/2024年?|上半年|半年报|分别|多少|哪些|公司|同比|几家|全部|样本|请问/g,' ')+' '+metrics.join(' ')+(why?' 变动原因':'')+(channel?' 直销':'')+(parent?' 母公司现金流量表':'');
   const {bm,cos,v}=scores(query);
   const empty={q,hits:[],values:[],refs:[],baseline:[],scope,answer:'未找到可靠依据，请指定库内公司、报告期或指标。',vector:[...v.slice(0,6)]};
   if(!q||!terms(query).some(t=>post[t])||/(?:20[12]\d年|20[12]\d上|20[12]\d下)/.test(q.replaceAll('2024',''))||/全年|下半年|一季度|三季度|第四季度|2024年度|年报全文/.test(q)||(/\d{6}/.test(q)&&!names.length))return empty;
   function rank(ids){
     const pool=new Map();
     for(const [key,arr] of [['bmRank',bm],['vecRank',cos]]){
       ids.filter(i=>arr[i]>0).sort((a,b)=>arr[b]-arr[a]).slice(0,60).forEach((i,r)=>{
         let h=pool.get(i)||{i,b:blocks[i],bm:bm[i],cos:cos[i],score:0};
         h[key]=r+1;h.score+=1/(61+r);pool.set(i,h);
       });
     }
     return [...pool.values()].sort((a,b)=>b.score-a.score);
   }
   const base=rank(scope.flatMap(n=>groups[n])).slice(0,6);
   let res={...empty,baseline:base.map(h=>h.b.id)};
   let refs=[],values=[],hits=[],notes=[];
   const cite=h=>{if(!refs.includes(h))refs.push(h);return '['+(refs.indexOf(h)+1)+']'};
   const structured=m&&!channel;
   const direct=channel&&/收入|金额|多少|占比/.test(q);
   const grouped=structured||direct||names.length>0||/各家|每家|所有|全部|哪些/.test(q);
   for(const name of grouped?scope:[null]){
     let candidates=name?rank(groups[name]):base.map(h=>({...h}));
     for(const h of candidates){
       const b=h.b,t=textOf(b),main=b.section.startsWith('第二节'),row=b.rows||[];
       h.rrf=h.score;
       if(structured){
         for(const metric of metrics){
           if(row.some(r=>r[0]?.split(/[（(]/)[0]===metric)){
             h.score+=.04;
             if(parent?b.title.includes('母公司'):main)h.score+=.08;
             if(why&&b.header.some(x=>/原因/.test(x)))h.score+=.15;
           }
         }
       }else if(direct&&row.some(r=>r[0]==='直销')&&b.header.includes('营业收入'))h.score+=.08;
       else if(!structured&&b.kind==='正文'&&b.section.includes('管理层')&&terms(clean).some(w=>t.includes(w)))h.score+=.01;
     }
     const selected=candidates.sort((a,b)=>b.score-a.score).slice(0,scope.length>3&&grouped?3:6);
     hits.push(...selected);
     if(structured){
       for(const metric of metrics){
         for(const h of selected){
           const b=h.b;
           if(!b.rows||parent!==b.title.includes('母公司'))continue;
           if(!parent&&!b.section.startsWith('第二节')&&!b.section.includes('管理层')&&!b.title.includes('合并'))continue;
           let row=b.rows.find(r=>r[0]?.split(/[（(]/)[0]===metric);
           if(!row||!Number.isFinite(num(row[1]))||!/(本期|本报告期|2024|期末)/.test(b.header[1]))continue;
           const factor=({'万元':1e4,'亿元':1e8,'千元':1e3,'百万元':1e6})[b.unit]||1;
           let value=num(row[1])*factor, j=b.header.findIndex(x=>/变动比例|增减/.test(x)), pct=j>0?num(row[j]):NaN;
           let c=b.header.findIndex(x=>x.includes('原因'));
           values.push({name,metric:label(metric),value,display:metric==='基本每股收益'?row[1]+' 元/股':money(value),pct:Number.isFinite(pct)?pct:null,reason:c>0?row[c]:'',ref:cite(h)});
           break;
         }
       }
     }else if(direct){
       const key=q.includes('批发代理')?'批发代理':'直销';
       const h=selected.find(h=>h.b.header?.includes('营业收入')&&h.b.rows.some(r=>r[0]===key)&&h.b.rows.some(r=>r[0]==='合计'));
       if(h){
         const b=h.b,col=b.header.indexOf('营业收入'),read=k=>num(b.rows.find(r=>r[0]===k)[col]),x=read(key);
         notes.push(name+'按销售渠道披露的'+key+'收入为 '+money(x)+(ratio?'，占营业收入的 '+(100*x/read('合计')).toFixed(2)+'%':'')+'。'+cite(h));
       }
     }else{
       const keys=[...new Set(terms(clean))];
       let phrases=selected.flatMap(h=>textOf(h.b).split(/[。！；\n]/).map(s=>({s,h,w:keys.filter(k=>s.includes(k)).length}))).filter(a=>a.w>0).sort((a,b)=>b.w-a.w);
       if(phrases.length)notes.push((name||phrases[0].h.b.company)+' · '+phrases.slice(0,2).map(a=>a.s.slice(0,210)+cite(a.h)).join('。'));
     }
   }
   let answer=notes.join('\n')||empty.answer;
   if(values.length){
     const growth=/增速|增长率|同比.*最高|同比.*最低|增幅|降幅/.test(q);
     const key=growth?'pct':'value',filtered=values.filter(o=>o[key]!=null);
     const desc=!/最低|最少|降幅最大/.test(q);
     if(metrics.length===1)values.sort((a,b)=>(desc?1:-1)*(b[key]-a[key]));
     const line=o=>o.name+(parent?'母公司':'')+'的'+o.metric+'为 '+o.display+(o.pct!=null?'，同比'+(o.pct<0?'下降 ':o.pct>0?'增长 ':'持平')+(o.pct?Math.abs(o.pct).toFixed(2)+'%':''):'')+'。'+(why?(o.reason||'当前证据未说明原因。'):'')+o.ref;
     if(scope.length===1)answer=values.map(line).join('\n');
     else if(metrics.length>1){
       const rules=metrics.map(metric=>{
         const a=aliases[metric].find(x=>q.includes(x));
         const op=q.slice(q.indexOf(a)+a.length).split(/[但而且，、和与？]/)[0];
         return {metric:label(metric),sign:/为正|大于零/.test(op)?1:/为负|小于零/.test(op)?-1:0};
       });
       if(rules.every(r=>r.sign)){
         const ok=scope.filter(n=>rules.every(r=>values.some(o=>o.name===n&&o.metric===r.metric&&o.value*r.sign>0)));
         answer='符合条件的有 '+ok.length+' 家。'+ok.map(n=>n+[...new Set(values.filter(o=>o.name===n).map(o=>o.ref))].join('')).join('、')+'。';
         if(why)answer+=' 当前证据只能核实正负方向，未核实背离原因。';
       }else answer='下表按公司列示各指标，请核对期间与单位。';
     }
     else if(/为负|小于零|负数|净流出|亏损|下降|下滑/.test(q)){
       const neg=values.filter(o=>/下降|下滑/.test(q)?o.pct!=null&&o.pct<0:o.value<0);
       answer=neg.length+' 家'+label(m)+(/下降|下滑/.test(q)?'同比下降':'为负')+'，'+(neg.map(o=>o.name+o.ref).join('、')||'本次未发现符合条件的公司')+'。';
       if(why)answer+=' '+neg.map(o=>o.name+' '+(o.reason||'未检出明确原因')+o.ref).join('。');
     }else if(filtered.length){
       const k=/前三|前3/.test(q)?3:1;
       answer=label(m)+(growth?'同比增速':'')+(k===3?'前三名':desc?'最高':'最低')+'的是'+values.filter(o=>o[key]!=null).slice(0,k).map(o=>o.name+'（'+(growth?o.pct.toFixed(2)+'%':o.display)+'）'+o.ref).join('、')+'。';
     }
     if(values.length<scope.length*metrics.length)answer+=' 仅核实 '+values.length+'/'+scope.length*metrics.length+' 个数值，结果不完整。';
   }
   return {...res,answer,values,hits,refs};
 }
 return {ask,docs,blocks,dim};
}
if(typeof module!=='undefined')module.exports={createEngine,textOf};

