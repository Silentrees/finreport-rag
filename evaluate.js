const fs=require('fs'),z=require('zlib'),{createEngine,textOf}=require('./engine');
const data=JSON.parse(z.gunzipSync(Buffer.from(fs.readFileSync('index-data.js','utf8').split('"')[1],'base64')));
const engine=createEngine(data),qs=require('./questions.json');
const gold=[
 ['819.31','17.76%'],['134.28','18.52%'],['1.17','71.98%'],['53.24'],['670.97%','销售商品收到的现金','其他与经营活动有关的现金增加'],['自营','i茅台','数字营销平台'],['337.56','41.20%'],['贵州茅台','819.31','五粮液','506.48','洋河股份','228.76'],['3 家','酒鬼酒','皇台酒业','伊力特'],['2 家','酒鬼酒','伊力特','经营性应付','经营性应收']
];
const review=[
 '茅台第 5 页，营业收入 819.31 亿元，同比增长 17.76%。取主要会计数据中的营业收入，未混入利息收入。',
 '五粮液第 7 页，134.28 亿元，同比增长 18.52%。续表沿用第 6 页的本期、上期和增减列。',
 '酒鬼酒第 7 页，扣非归母为 116,717,794.93 元，下降 71.98%。相邻的归母净利润为 121,019,636.34 元，不能混用。',
 '泸州老窖第 58 页母公司为 53.24 亿元，第 57 页合并为 82.25 亿元。表名消除了同名行的歧义。',
 '洋河第 13 页，同比增加 670.97%。变动原因栏同时提及销售商品收现和收到其他经营相关现金增加，两个要点均命中。',
 '茅台第 6 页，自营和“i茅台”等数字营销平台。两个要点齐全，同时带出了批发代理的说明。',
 '茅台第 73 页，直销 337.56 亿元除以同表营业收入 819.31 亿元为 41.20%。第 8 页主营业务口径不同，第 103 页是母公司附注。',
 '按 12 份主要会计数据表比对，贵州茅台、五粮液、洋河股份依次为 819.31、506.48、228.76 亿元。第 4 名为泸州老窖 169.05 亿元。',
 '负值只有皇台酒业、伊力特、酒鬼酒，依次约为负 748.39 万、负 1454.33 万、负 2.09 亿元。口子窖虽同比下降 86.87%，仍为正值。',
 '筛对酒鬼酒、伊力特，漏答原因。酒鬼酒第 106 页经营性应付减少约 1.78 亿元，伊力特第 121 页经营性应收增加约 2.57 亿元。两项均拖累经营现金流。应追加检索现金流量表补充资料，从合并净利润开始调节，单独处理少数股东损益。'
];
const describe=h=>({id:h.b.id,company:h.b.company,section:h.b.section,page:h.b.page,title:h.b.title,excerpt:textOf(h.b),cosine:h.cos,bm25:h.bm,rrf:h.rrf,rerank:h.score,vectorRank:h.vecRank,bmRank:h.bmRank});
const results=qs.map((q,i)=>{
 let r=engine.ask(q);
 let matched=gold[i].filter(k=>r.answer.includes(k)).length;
 let pass=matched===gold[i].length&&r.refs.length>0;
 if(i>=7)pass=pass&&new Set(r.values.map(v=>v.name)).size===12;
 if(i===7)pass=pass&&r.values.slice(0,3).map(o=>o.name).join()==='贵州茅台,五粮液,洋河股份';
 if(i===3)pass=pass&&r.refs[0].b.title.includes('母公司');
 if(i===6)pass=pass&&r.refs[0].b.page===73;
 return {question:q,answer:r.answer,grade:pass?'正确':matched?'部分正确':'错误',key:gold[i],review:review[i],values:r.values,baseline:r.baseline,covered:new Set(r.baseline.map(id=>id.slice(0,6))).size,refs:r.refs.map(h=>h.b.id),hits:r.hits.map(describe)};
});
fs.writeFileSync('results.json',JSON.stringify(results,null,2));
let md='# 逐题评测记录 · 2024 年半年报\n\n每题按完整作答计分。先核对原始披露，再用关键词、数值与口径检查复跑结果。复核说明是本次运行的人工标注，修改检索规则后应重新审阅。单家公司取 6 块，全景题每家公司取 3 块。[详细分数与原文](results.json)保留全部召回顺序、原文及两路分数。\n';
for(const [i,r] of results.entries()){
 md+='\n## '+(i+1)+' · '+r.question+'　'+r.grade+'\n\n**实际回答**　'+r.answer+'\n\n**核对与误差**　'+r.review+'\n\n**答案引用顺序**　'+r.refs.join('、')+'\n\n**未分组前六块**　'+r.baseline.join('、')+'（覆盖 '+r.covered+' 家）\n\n公司 | 返回块（按组内顺序）\n---|---\n';
 for(const name of new Set(r.hits.map(h=>h.company)))md+=name+' | '+r.hits.filter(h=>h.company===name).map(h=>{let d=engine.docs.find(d=>d.name===name);return '['+h.id+']('+d.url+'#page='+h.page+')'}).join('　')+'\n';
 console.log(i+1,r.grade,r.hits.length);
}
fs.writeFileSync('EVALUATION.md',md);
if(process.argv.includes('--test')){
 const assert=require('node:assert/strict');
 assert.equal(new Set(engine.blocks.map(b=>b.id)).size,engine.blocks.length);
 assert(engine.blocks.every(b=>b.section&&b.page&&b.company&&(!b.rows||b.rows.every(r=>r.length===b.header.length))));
 assert.equal(results.filter(r=>r.grade==='正确').length,9);
 assert.equal(results[9].grade,'部分正确');
 assert.equal(engine.ask('五粮液2025年营业收入是多少').refs.length,0);
 assert.equal(engine.ask('000568母公司经营现金流净额').values[0].value,5323635772.06);
 for(const r of results)assert(r.refs.every(id=>r.hits.some(h=>h.id===id)));
 console.log('All regression checks passed.');
}

