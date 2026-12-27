'use strict';
const questions=["贵州茅台上半年营业收入是多少，同比增长多少？","五粮液经营现金流净额及同比变化是多少？","酒鬼酒的扣非归母净利润是多少？","泸州老窖母公司经营现金流净额是多少？","洋河股份的经营现金流净额为何大幅增长？","贵州茅台的销售模式中，直销渠道指什么？","贵州茅台直销收入是多少，占营业收入多少？","12 家公司中，营业收入最高的三家是哪些？请列出前三名。","哪些公司的经营现金流净额为负？","哪些公司归母净利润为正但经营现金流净额为负？请解释背离原因。"];
const el=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let engine,out;
function dialog(title,html){
 el('caption').textContent=title;el('detail').innerHTML=html;
 el('modal').showModal();
}
function refLinks(x){
 return esc(x).replace(/\[(\d+)\]/g,(_,i)=>'<button class="ref" onclick="openHit('+out.refs[i-1].i+')">['+i+']</button>');
}
function table(headers,body){
 return '<div class="tablewrap"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function source(b){
 const d=engine.docs.find(d=>d.name===b.company);
 const link='<a target="_blank" rel="noopener" href="'+d.url+'#page='+b.page+'">原文第 '+b.page+' 页 ↗</a>';
 const subtitle='<div class="sub">'+esc(b.company)+'　·　'+esc(b.section)+'　·　'+link+'</div>';
 if(!b.rows)return subtitle+'<div class="source">'+esc(b.text)+'</div>';
 return subtitle+table(b.header,b.rows.map(r=>{
    let marked=out.values.some(v=>v.name===b.company&&r.some(c=>num(c)===v.value))||r[0]==='直销'&&out.q.includes('直销');
    return '<tr class="'+(marked?'key':'')+'">'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>';
 }).join(''))+'<div class="tiny" style="margin-top:11px">'+esc(b.id)+(b.unit?'　单位 '+esc(b.unit):'')+(b.header_page!==b.page?'　表头来自第 '+b.header_page+' 页':'')+'</div>';
}
function openHit(i){
 const b=engine.blocks[i];dialog(b.title||b.id,source(b));
}
function catalog(){
 dialog('样本与原文',table(['证券简称','代码','页数','表格区域','文本块','巨潮资讯'],engine.docs.map(d=>'<tr><td>'+d.name+'</td><td>'+d.code+'</td><td>'+d.pages+'</td><td>'+d.tables+'</td><td>'+d.count+'</td><td><a href="'+d.url+'" target="_blank" rel="noopener">半年报 ↗</a></td></tr>').join('')));
}
function showQuestions(){
 dialog('10 道评测题',questions.map((q,i)=>'<p style="padding:10px 0"><button onclick="el(\'modal\').close();query('+i+')">'+String(i+1).padStart(2,'0')+'　'+esc(q)+'</button></p>').join(''));
}
function answerTable(){
 let vals=out.values, multi=new Set(vals.map(v=>v.metric)).size>1;
 const max=Math.max(...vals.map(o=>Math.abs(o.value)));
 return table(['公司',multi?'指标':'相对规模','本期','同比','出处'],vals.map(o=>'<tr><td>'+o.name+'</td><td class="chartcol">'+(multi?o.metric:'<i class="bar" style="width:'+Math.abs(100*o.value/max)+'%;background:'+(o.value<0?'#bf7542':'#2a8474')+'"></i>')+'</td><td><b>'+o.display+'</b></td><td class="'+(o.pct<0?'neg':'accent')+'">'+(o.pct===null?'—':(o.pct>0?'+':'')+o.pct.toFixed(2)+'%')+'</td><td>'+refLinks(o.ref)+'</td></tr>').join(''));
}
function showHits(){
 let name=el('company')?.value;
 let hits=out.hits.filter(h=>!name||name===h.b.company);
 el('hits').innerHTML=hits.map(h=>{
  let b=h.b,idx=out.refs.indexOf(h),snippet=textOf(b).split('\n');
  const line=snippet.find(l=>/直销|批发代理/.test(out.q)&&l.startsWith('直销'))||snippet.find(l=>out.values.some(v=>v.name===b.company&&l.split(' | ').some(c=>num(c)===v.value)))||snippet[1]||snippet[0];
  return '<div class="hit"><button onclick="openHit('+h.i+')"><div class="row"><b>'+(idx>=0?'<span class="ref">['+(idx+1)+']</span> ':'')+b.company+' · 第 '+b.page+' 页</b><span class="tiny">'+b.kind+'　'+esc(b.id)+'</span></div><p>'+esc(b.title||b.section)+'</p><p>'+esc(line)+'</p><div class="scores"><span>余弦 '+h.cos.toFixed(3)+'</span><span>BM25 '+h.bm.toFixed(2)+'</span><span>RRF '+h.rrf.toFixed(4)+'</span></div></button></div>';
 }).join('')||'没有匹配的文本块';
}
function query(i){
 if(i>=0)el('question').value=questions[i];
 const q=el('question').value.trim();
 if(!q)return;
 out=engine.ask(q);
 document.querySelectorAll('[data-q]').forEach(b=>b.classList.toggle('picked',questions[b.dataset.q]===q));
 const multi=out.scope.length>1,base=new Set(out.baseline.map(id=>id.slice(0,6))).size;
 const ordered=[...new Set([...out.values.map(o=>o.name),...out.scope])];
 const first=out.refs[0]?.b;
 const body=multi&&out.values.length?'<div class="row"><h3>'+esc(out.values[0].metric)+(new Set(out.values.map(o=>o.metric)).size>1?'等指标':'')+'</h3><small>已核实 '+new Set(out.values.map(o=>o.name)).size+' / '+out.scope.length+' 家</small></div><div style="height:12px"></div>'+answerTable():first?'<div class="row"><h3>'+esc(first.title||first.section)+'</h3><button class="pill" onclick="openHit('+out.refs[0].i+')">查看完整块 ↗</button></div>'+source(first):'';
 const flag=multi?'跨公司比较':'单家公司';
 el('result').innerHTML='<div class="grid"><div><section><div class="row"><h2>查询结果</h2><span class="pill">'+flag+'</span></div><p class="lead">'+refLinks(out.answer)+'</p><div class="tiny">2024 年 1–6 月　 /　 '+out.refs.length+' 个引用块　 /　 点击编号核对原文</div></section>'+(body?'<section>'+body+'</section>':'')+'</div><section><div class="row"><h2>召回证据 <small>　'+out.hits.length+' 块</small></h2><span class="kicker">LSA + BM25</span></div><div class="sub">96 维向量与关键词分别检索，合并后按报表口径排序</div>'+(multi?'<div class="row"><small>全库前 6 块覆盖 '+base+' 家　·　分组后 '+new Set(out.hits.map(h=>h.b.company)).size+' 家</small><select aria-label="筛选证据" id="company" onchange="showHits()"><option value="">全部公司</option>'+ordered.map(n=>'<option>'+n+'</option>').join('')+'</select></div>':'')+'<div id="hits" class="evidence"></div><details class="measure"><summary>查看问题向量与融合方法</summary>问题向量前六维　'+out.vector.map(n=>n.toFixed(3)).join('，')+'。两路各取前 60 名，按 1 / (60 + 名次) 求和。表格题优先使用科目、表名及口径匹配的行。</details></section></div>';
 if(multi&&out.values.length)el('company').value=ordered[0];
 showHits();
}
async function start(bytes){
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
 engine=createEngine(await new Response(stream).json());
 el('stats').textContent=engine.docs.length+' 家公司　 /　 '+sum(engine.docs.map(d=>d.pages)).toLocaleString('en-US')+' 页　 /　 '+engine.blocks.length.toLocaleString('en-US')+' 个文本块';
 el('tabs').innerHTML='<span class="tiny">试试这些</span>'+[[0,'营收与同比'],[3,'母公司口径'],[6,'直销占比'],[7,'营收排名'],[8,'经营净流出']].map(([i,s])=>'<button data-q="'+i+'" onclick="query('+i+')">'+s+'</button>').join('')+'<button class="right" onclick="showQuestions()">评测题库　10</button><button onclick="catalog()">报告清单 ↗</button>';
 el('form').onsubmit=e=>{e.preventDefault();query(-1)};
 document.querySelector('.submit').disabled=false;
 query(typeof INITIAL==='number'?INITIAL:7);
}
if(typeof PACK==='string')start(Uint8Array.from(atob(PACK),c=>c.charCodeAt(0))).catch(e=>el('stats').textContent=e.message);

