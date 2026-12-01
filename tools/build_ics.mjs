// 從 data/holidays.json 產生 site/holidays.ics（國定假日與補假合併成多日事件，補班日另列）
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const D = JSON.parse(readFileSync(join(ROOT, "site", "data", "holidays.json"), "utf-8"));
const YEARS = Object.keys(D.years).sort();
const ALL = YEARS.flatMap(y => D.years[y]);
const pad2 = n => String(n).padStart(2, "0");

function dayName(d) {
  const wd = new Date(d.d.slice(0, 4), d.d.slice(4, 6) - 1, d.d.slice(6, 8)).getDay();
  if (d.off) return d.n || null;                    // 只收有名字的放假日
  if (wd === 0 || wd === 6) return "補班日（要上班）"; // 週末卻上班
  return null;
}

const evs = [];
let i = 0;
while (i < ALL.length) {
  const name = dayName(ALL[i]);
  if (!name) { i++; continue; }
  let j = i;
  while (j + 1 < ALL.length && dayName(ALL[j + 1]) === name) j++;
  const startD = ALL[i].d, endD = ALL[j].d;
  const end = new Date(endD.slice(0, 4), endD.slice(4, 6) - 1, Number(endD.slice(6, 8)) + 1);
  const endKey = end.getFullYear() + pad2(end.getMonth() + 1) + pad2(end.getDate());
  evs.push(["BEGIN:VEVENT", `UID:${startD}-tw-holiday@jing-da-xi-suan`,
    `DTSTAMP:${startD}T000000Z`, `DTSTART;VALUE=DATE:${startD}`, `DTEND;VALUE=DATE:${endKey}`,
    `SUMMARY:${name}`, "TRANSP:TRANSPARENT", "END:VEVENT"].join("\r\n"));
  i = j + 1;
}

const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//jing-da-xi-suan//tw-holidays//ZH",
  "CALSCALE:GREGORIAN", `X-WR-CALNAME:台灣國定假日 ${YEARS.join("-")}`,
  "X-WR-TIMEZONE:Asia/Taipei", evs.join("\r\n"), "END:VCALENDAR", ""].join("\r\n");
writeFileSync(join(ROOT, "site", "holidays.ics"), ics, "utf-8");
console.log("site/holidays.ics:", evs.length, "events");
