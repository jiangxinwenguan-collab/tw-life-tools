# -*- coding: utf-8 -*-
"""把 dl2/dl 裡的原始官方資料整理成網站用 JSON。只讀下載檔，輸出到專案 site/data/。"""
import json, csv, re, sys, io
from pathlib import Path

SCRATCH = Path(r"C:/Users/User/AppData/Local/Temp/claude/6e2f1a9847821f35/5ee22abc-f296-40d2-8d9a-95504298526e/scratchpad")
DL2 = SCRATCH / "dl2"
DL1 = SCRATCH / "dl"
OUT = Path(r"C:/Users/User/Documents/tw-life-tools/site/data")
OUT.mkdir(parents=True, exist_ok=True)

def dump(name, obj):
    p = OUT / name
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(name, p.stat().st_size, "bytes")

# ---------- 1. 電價 ----------
tp = json.load(open(DL2 / "taipower.json", encoding="utf-8-sig"))
meta = tp["metadata"]
data = tp["data"]
elec = {
    "effective": meta.get("實施日期"),
    "source": "台灣電力公司「各類電價表」開放資料 001.json，抓取日 2026-12-01",
    "tiered": data["表燈非時間電價"],          # 住宅用/非營業用/營業用
    "tou2": data["簡易型時間電價(二段式)"],
    "tou3": data["簡易型時間電價(三段式)"],
}
# offDays（台電時間電價日曆表的離峰日）是另外從 PDF 整理的，不在 001.json 裡；重跑時沿用現有檔的
_old = OUT / "electricity.json"
if _old.exists():
    _od = json.loads(_old.read_text(encoding="utf-8")).get("offDays")
    if _od:
        elec["offDays"] = _od
dump("electricity.json", elec)

# ---------- 2. 行事曆 ----------
def load_cal(fname):
    days = []
    with open(DL2 / fname, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            date = row["西元日期"].strip()
            if not re.fullmatch(r"\d{8}", date):
                continue
            days.append({
                "d": date,
                "w": row["星期"].strip(),
                "off": row["是否放假"].strip() == "2",
                "n": (row.get("備註") or "").strip(),
            })
    return days

cal = {
    "source": "行政院人事行政總處「政府行政機關辦公日曆表」115/116年 CSV，抓取日 2026-12-01",
    "years": {"2026": load_cal("cal115.csv"), "2027": load_cal("cal116.csv")},
}
# 檢核：每年 365 天、放假日數
for y, days in cal["years"].items():
    off = sum(1 for d in days if d["off"])
    print(f"  {y}: {len(days)} days, {off} off")
    assert len(days) == 365
dump("holidays.json", cal)

# ---------- 3. 家電 ----------
def load_appliance(fname, fields):
    rows = []
    with open(DL1 / fname, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            try:
                rows.append([row[k].strip() if isinstance(row[k], str) else row[k] for k in fields])
            except KeyError as e:
                print("  missing field", e, "in", fname); sys.exit(1)
    return rows

ac_fields = ["公司中文全名","型號","冷氣季節性能因數CSPF標示值","能源效率等級","額定冷氣能力標示值(kW)","額定冷氣能力消耗電功率標示值(kW)","冷氣機機組構成方式","核准日期"]
rf_fields = ["公司中文全名","型號","能源因數值 EF (公升/(度/月))","能源效率等級","有效內容積(公升)","核准日期"]
dh_fields = ["公司中文全名","型號","能源因數值 EF (公升/千瓦小時)","能源效率等級","額定除濕能力(公升/日)","核准日期"]
app = {
    "source": "經濟部能源署「能源效率分級標示」開放資料 CSV，抓取日 2026-12-01",
    "ac":  {"cols": ["company","model","cspf","grade","kw","power_kw","type","approved"], "rows": load_appliance("ac.csv", ac_fields)},
    "fridge": {"cols": ["company","model","ef","grade","liters","approved"], "rows": load_appliance("rf.csv", rf_fields)},
    "dehumidifier": {"cols": ["company","model","ef","grade","liters_per_day","approved"], "rows": load_appliance("dh.csv", dh_fields)},
}
for k in ("ac","fridge","dehumidifier"):
    print(" ", k, len(app[k]["rows"]), "rows")
dump("appliances.json", app)

# ---------- 4. 油價 ----------
import xml.etree.ElementTree as ET
PROD = {1: "92", 2: "95", 3: "98", 4: "diesel"}
hist = {}
for pid, key in PROD.items():
    tree = ET.parse(DL2 / f"hist{pid}.xml")
    rows = []
    for t in tree.iter():
        tag = t.tag.split("}")[-1]
        if tag == "tbTable":
            rec = {c.tag.split("}")[-1]: (c.text or "").strip() for c in t}
            rows.append(rec)
    # 欄位名可能是中文：牌價生效時間 / 參考牌價
    out = []
    for r in rows:
        dt = r.get("牌價生效時間") or r.get("牌價生效日期") or ""
        price = r.get("參考牌價") or r.get("參考牌價_金額") or ""
        if not dt or not price:
            continue
        day = dt[:10]
        if day >= "2024-01-01":
            out.append([day, float(price)])
    out.sort()
    hist[key] = out
    print(f"  oil {key}: {len(out)} rows since 2024, last={out[-1] if out else None}")

cur = json.load(open(DL2 / "cpc_now.json", encoding="utf-8-sig"))
wanted = {"92無鉛汽油": "92", "95無鉛汽油": "95", "98無鉛汽油": "98", "超級柴油": "diesel", "超級/高級柴油": "diesel"}
current = {}
eff = None
for item in cur:
    name = item.get("產品名稱", "").strip()
    if name in wanted and item.get("交貨地點", "").strip() == "中油自營站":
        current[wanted[name]] = item["參考牌價_金額"]
        eff = item.get("牌價生效日期")
oil = {
    "source": "台灣中油「主產品牌價」開放資料 JSON 與歷史牌價 Web Service，抓取日 2026-12-01",
    "effective_roc": eff,
    "current": current,
    "history": hist,
}
print("  current:", current, "eff:", eff)
assert set(current) == {"92","95","98","diesel"}, current
dump("oil.json", oil)
print("DONE")
