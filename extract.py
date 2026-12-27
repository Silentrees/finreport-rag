"""Download and extract full reports. Page numbers are 1-based PDF positions."""
import json, re, hashlib, sys, time
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from urllib.request import Request, urlopen
import pdfplumber

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)
SOURCES = json.loads((ROOT / "sources.json").read_text("utf-8"))
SEC = re.compile(r"^第[一二三四五六七八九十]+节.{2,28}$")
HEADING = re.compile(r"^(?:[一二三四五六七八九十]+、|\d{1,3}[、.．]|[（(]\d+[）)]|(?:合并|母公司)(?:利润表|资产负债表|现金流量表|所有者权益变动表))")
HEADER = re.compile("本报告期|上年同期|期末余额|期初余额|上期发生额|本期金额|2024年[16]月|2024年1[-—至]6月|本期发生额|上期金额|上年度末")
def compact(s):
    return re.sub(r"\s+", "", s or "")

def fetch(src):
    dest = DATA / (src["code"]+".pdf")
    if not dest.exists():
        for attempt in range(3):
            try:
                with urlopen(Request(src["url"], headers={"User-Agent":"Mozilla/5.0"}),timeout=60) as res:
                    buf=res.read()
                if not buf.startswith(b"%PDF-"): raise ValueError("响应不是 PDF")
                dest.write_bytes(buf)
                break
            except Exception:
                if attempt == 2: raise
                time.sleep(2**attempt)
    return dest

def elements(page, open_sides=False):
    # Shaded cell backgrounds create false vertical edges. Keep only narrow rules.
    plain=page.filter(lambda o:o["object_type"]!="rect" or min(o["width"],o["height"])<2)
    extra=[]
    if open_sides:
        for t in page.find_tables():
            a,y,b,z=t.bbox
            if b-a<page.width*.55: continue
            for x in (a,b):
                extra.append(dict(object_type="line",x0=x,x1=x,top=y,bottom=z,height=z-y,width=0))
    tabs=[t for t in plain.find_tables(dict(explicit_vertical_lines=extra)) if len(t.cells)>=2 and t.bbox[2]-t.bbox[0]>80]
    def outside(o):
        if o["object_type"]!="char": return False
        x,y=(o["x0"]+o["x1"])/2,(o["top"]+o["bottom"])/2
        return not any(a<=x<b and c<=y<d for a,c,b,d in boxes)
    boxes=[t.bbox for t in tabs]
    items=[(t.bbox[1],[[compact(c) for c in row] for row in t.extract()]) for t in tabs]
    for line in page.filter(outside).extract_text_lines(return_chars=False):
        text=compact(line["text"])
        if line["top"]<66 and "半年度报告" in text and page.page_number>1: continue
        if line["top"]>page.height-60 and re.fullmatch(r"\d+(/\d+)?",text): continue
        if text: items.append((line["top"],text))
    return sorted(items,key=lambda pair:pair[0])

def parse(src):
    dest=fetch(src)
    code=src["code"]
    blocks=[]; tables=0; section="封面与重要提示"; title=""; unit=""
    prev=None
    with pdfplumber.open(dest) as doc:
        pages=len(doc.pages)
        front=compact("".join(p.extract_text() for p in doc.pages[:10]))
        if pages<50 or "2024年半年度报告" not in front or code not in front or "半年度报告摘要" in front[:80]:
            raise ValueError(f"{src['name']} 请核实公司与报告版本 {pages} {front[:120]}")
        for p,page in enumerate(doc.pages,1):
            serial=0; buf=[]; recent=[]; last=None
            def emit(text,kind="正文",**fields):
                nonlocal serial
                if not text.strip(): return
                serial+=1
                blocks.append(dict(id=f"{code}-P{p:03d}-{serial:02d}",page=p,section=section,
                                   title=title,kind=kind,text=text,**fields))
            def flush():
                emit("".join(buf));buf.clear()
            for y,e in elements(page,code=="603919"):
                if isinstance(e,str):
                    if SEC.match(e) and not re.search(r"[.…]{2}|\d$",e):
                        flush();section=e;title="";unit=""
                    if HEADING.match(e) and len(e)<48 and "。" not in e:
                        flush();title=e;unit=""
                    um=re.search(r"单位[:：]?(?:人民币)?(百万元|万元|千元|亿元|元|吨|股)",e)
                    if um: unit=um[1]
                    if sum(map(len,buf))+len(e)>480: flush()
                    buf.append(e);recent.append(e)
                    continue
                flush()
                rows=[row for row in e if any(row)]
                if not rows: continue
                tables+=1; width=len(rows[0])
                header=[]; carry=None
                if rows[0][0]=="合同分类" and len(rows)>1 and "营业收入" in rows[1]:
                    header=[a or b for a,b in zip(rows[1],rows[0])]
                    rows=rows[2:]
                elif HEADER.search("".join(rows[0])) or rows[0][0] in ("项目","科目","主要会计数据","主要财务指标","类别","产品分类","产品名称","公司名称","股东名称"):
                    header=rows.pop(0)
                    if rows and HEADER.search("".join(rows[0])) and not re.search(r"\d,\d{3}", "".join(rows[0])):
                        header=[a+"/"+b if a and b else a or b for a,b in zip(header,rows.pop(0))]
                elif prev and y<130 and len(prev[0])==width and section==prev[3] and not recent:
                    header,title,unit,_,carry=prev
                elif rows and not re.search(r"\d[,.]\d", "".join(rows[0])) and len(rows)>1 and rows[0][0] in ("","名称","分类","业务类别"):
                    header=rows.pop(0)
                if not header: header=["项目"]+[f"列{i+1}" for i in range(1,width)]
                header=[v or ("项目" if i==0 else f"列{i+1}") for i,v in enumerate(header)]
                group=[]
                def table_chunk():
                    if not group: return
                    emit("\n".join(" | ".join(r) for r in [header]+group),"表格",unit=unit,
                         header=header,rows=group.copy(),table=tables,header_page=carry or p)
                    group.clear()
                for row in rows:
                    if HEADER.search("".join(row[1:])) and not re.search(r"\d,\d{3}", "".join(row)) and row[0] in ("","项目","主要会计数据","主要财务指标"):
                        table_chunk();header=[a or b for a,b in zip(row,header)];carry=None;continue
                    if len(group)>=6 or sum(len("".join(r)) for r in group+[row])>480: table_chunk()
                    group.append(row)
                table_chunk()
                if not rows: emit(" | ".join(header))
                last=(header,title,unit,section,carry or p)
                recent=[]
            flush()
            prev=last if len("".join(recent))<20 else None
            page.close()
    result=dict(**src,pages=pages,tables=tables,sha256=hashlib.sha256(dest.read_bytes()).hexdigest(),blocks=blocks)
    (DATA/(code+".json")).write_text(json.dumps(result,ensure_ascii=False),"utf-8")
    print(src["name"],pages,tables,len(blocks),flush=True)

if __name__=="__main__":
    selected=[s for s in SOURCES if not sys.argv[1:] or s["code"] in sys.argv[1:]]
    with ProcessPoolExecutor(max_workers=4) as pool:
        list(pool.map(parse,selected))

