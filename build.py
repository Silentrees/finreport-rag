"""Build the offline BM25 inverted file and dense latent semantic index."""
from collections import Counter, defaultdict
from pathlib import Path
import os
os.environ.setdefault("OPENBLAS_NUM_THREADS","4")
import numpy as np
import json, re, gzip, base64, time
from extract import ROOT, DATA, SOURCES

def terms(s):
    for word in re.findall(r"[\u4e00-\u9fff]+|[a-zA-Z]+|\d{4,}",s.lower()):
        if "\u4e00"<=word[0]<="\u9fff":
            for i in range(len(word)-1): yield word[i:i+2]
        else: yield word

def lsa(counts,post,k=96):
    # Fit the right singular subspace of a TF-IDF matrix with randomized SVD.
    words=sorted((w for w,v in post.items() if len(v)>=16 and not w.isdigit()),
                 key=lambda w:(-len(post[w]),w))[:3500]
    lookup={w:i for i,w in enumerate(words)}
    n=len(counts)
    idf=np.log((1+n)/(1+np.array([len(post[w]) for w in words])))+1
    X=np.zeros((n,len(words)),dtype="f")
    for i,row in enumerate(counts):
        for term,f in row.items():
            if term in lookup: X[i,lookup[term]]=f
    X=np.log1p(X)
    X*=idf
    X/=np.maximum(np.linalg.norm(X,axis=1,keepdims=True),1e-8)
    rng=np.random.default_rng(24)
    P=rng.standard_normal((len(words),k+20),dtype="f")
    for _ in range(3):
        Q=np.linalg.qr(X@P)[0]
        P=X.T@Q
    _,_,V=np.linalg.svd(P.T,full_matrices=False)
    basis=V[:k].T
    D=X@basis
    D/=np.maximum(np.linalg.norm(D,axis=1,keepdims=True),1e-8)
    enc=lambda x:base64.b64encode(x.astype("<f4").tobytes()).decode()
    return dict(dim=k,words=words,basis=enc(basis*idf[:,None]),vectors=enc(D))

def build():
    start=time.time()
    docs=[]; blocks=[]; post=defaultdict(list);counts=[];lens=[]
    for s in SOURCES:
        d=json.loads((DATA/(s["code"]+".json")).read_text("utf-8"))
        group=d.pop("blocks")
        docs.append(dict(**d,count=len(group)))
        for b in group:
            b["company"]=s["name"]
            tf=Counter(terms(b["title"]+" "+b["text"]))
            for w,f in tf.items(): post[w].append([len(blocks),f])
            counts.append(tf); lens.append(sum(tf.values()))
            if b.get("rows"): del b["text"]
            blocks.append(b)
    model=lsa(counts,post)
    index=dict(docs=docs,blocks=blocks,lengths=lens,post=post,**model)
    raw=json.dumps(index,ensure_ascii=False,separators=(",",":")).encode()
    z=gzip.compress(raw,compresslevel=6,mtime=0)
    (ROOT/"index-data.js").write_text('const PACK="'+base64.b64encode(z).decode()+'";\n',"utf-8")
    print(len(docs),"份",sum(d["pages"] for d in docs),"页",sum(d["tables"] for d in docs),
          "个表格区域",len(blocks),"块",len(post),"项",len(z),"bytes",round(time.time()-start,2),"秒")

if __name__=="__main__": build()

