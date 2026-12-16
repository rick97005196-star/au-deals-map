// 讀 tools/feeds.json 的 RSS（OzBargain、Eventfinda 各城市活動、Google 新聞），整理成研究員用的線索（零相依，Node 18 以上）。
// 用法：node tools/feeds.js [輸出檔，預設 /tmp/leads-rss.json] [天數，預設 3]
// 也可以被 tools/collect.js 呼叫：require('./feeds.js').readFeeds(天數, 已知標題)
//
// 線索只是線索：每一筆仍要照 tools/VERIFY.md 到官方頁面確認，RSS 的網址不能當官方來源。
// 讀不到的來源（被擋、逾時）會列在最後，不會讓整個流程停下來。
const fs = require('fs');
const path = require('path');

const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'feeds.json'), 'utf8'));
const UA = 'Mozilla/5.0 (compatible; au-deals-map feed reader; +https://au-deals-map.pages.dev)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 線索裡出現就跳過（網站不收的內容）
const SKIP = /\b(alcohol|beer|wine|whisky|vodka|gin|bet|betting|casino|pokies|sportsbet|ladbrokes|tab\.com|onlyfans|giveaway|competition|win a)\b|\[expired\]|\bexpired\b/i;

// Reddit 和新聞的內容很雜，只留看起來跟活動或優惠有關的
const RELEVANT = /\b(free|freebies?|festival|fest|events?|markets?|fair|expo|concert|gig|exhibition|parade|fireworks|deals?|sale|discount|cheap|bargain|half[- ]price|specials?|promo|offers?|voucher|coupon|fares?|tickets?|weekend|things to do|what'?s on|pop[- ]?up)\b|\d+\s?% off|\$\d/i;
const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
  .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const strip = (s) => decode(decode(s)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };
const norm = (s) => String(s || '').toLowerCase().replace(/20\d\d/g, '').replace(/[^a-z0-9]+/g, '');
// 去掉網址裡的追蹤參數（utm_…）：同一個活動才不會因為參數不同被當成兩筆
function cleanUrl(u) {
  if (!/[?&]utm_/i.test(String(u || ''))) return u;           // 沒有追蹤參數：原樣不動
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^utm_/i.test(k)) x.searchParams.delete(k);
    return x.toString();
  } catch { return u; }
}
// Eventfinda 的 pubDate 是活動「當地時間」、沒有時區（例 2026-12-17T19:00:00）：直接取日期。
// 2026-12-16 前把它當成 UTC 再加 10 小時，下午 2 點以後開始的活動日期都多算了一天。
const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2})?$/;
// Eventfinda 的說明最後一段是「城市 | 日期」，content:encoded 是「時間, 場地<br/>地區」：整理成 when／time／venue
function details(desc, encoded) {
  const out = {};
  const w = decode(decode(desc)).match(/<p>\s*([^<|]{2,60}?)\s*\|\s*([^<|]{6,90}?)\s*<\/p>\s*$/i);
  if (w) out.when = strip(w[2]);
  const first = strip(decode(encoded).split(/<br\s*\/?>/i)[0]);
  const v = first.match(/^(.*\d\s?(?:am|pm))\s*,\s*(.{2,120})$/i);
  if (v) { out.time = v[1]; out.venue = v[2]; }
  return out;
}
const knownTitles = (items) => items.map((i) => norm(i.title)).filter((t) => t.length >= 8);

function parse(xml) {
  const out = [];
  for (const m of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const b = m[0];
    const title = strip(tag(b, 'title'));
    let link = strip(tag(b, 'link'));
    if (!link) { const h = b.match(/<link\b[^>]*href="([^"]+)"/i); link = h ? decode(h[1]) : ''; }
    const raw = strip(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    const date = Date.parse(raw), local = raw.match(LOCAL_TIME);
    const desc = tag(b, 'description') || tag(b, 'content') || tag(b, 'summary');
    const snippet = strip(desc).slice(0, 220);
    if (title && link) out.push({ title, link: cleanUrl(link), date: isNaN(date) ? null : date, day: local ? local[1] : null, snippet,
      ...(/eventfinda\.com/.test(link) ? details(desc, tag(b, 'content:encoded')) : {}) });   // 只有 Eventfinda 有這種格式
  }
  return out;
}

async function get(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

// 讀所有來源，回傳 { leads, failed }；known 是網站上已有項目的標題（正規化後）
async function readFeeds(DAYS = 3, known = [], log = console.log) {
  const SINCE = Date.now() - DAYS * 86400e3;
  const sources = [
    ...CFG.feeds.map((f) => ({ ...f, kind: f.url.includes('reddit.com') ? 'reddit' : 'rss' })),
    ...CFG.news.map((n, i) => ({ id: 'news-' + (i + 1), kind: 'news', topic: '新聞：' + n.q, region: n.region, for: n.for,
      url: 'https://news.google.com/rss/search?q=' + encodeURIComponent(n.q + ' when:7d') + '&hl=en-AU&gl=AU&ceid=AU:en' })),
  ];
  const leads = [], failed = [], seen = new Set();
  for (const s of sources) {
    try {
      let xml;
      try { xml = await get(s.url); }
      catch (e) { if (s.kind !== 'reddit' || !/429/.test(e.message)) throw e; await sleep(30000); xml = await get(s.url); } // Reddit 限速：等一下再試一次
      let n = 0;
      for (const it of parse(xml)) {
        if (it.date && it.date < SINCE) continue;
        if (SKIP.test(it.title)) continue;
        if (s.kind !== 'rss' && !RELEVANT.test(it.title + ' ' + (s.kind === 'reddit' ? '' : it.snippet))) continue;
        const t0 = norm(it.title);
        // 同名活動在不同城市（巡迴演出、連鎖工作坊）是不同的活動：Eventfinda 用網址分辨，其他來源用標題
        const k = /eventfinda\.com/.test(s.url) ? 'url:' + it.link : t0;
        if (seen.has(k)) continue;
        if (known.some((t) => t0.includes(t) || t.includes(t0))) continue; // 網站上已經有
        seen.add(k); n++;
        leads.push({ for: s.for, feed: s.id, region: s.region, topic: s.topic, title: it.title, url: it.link,
          date: it.day || (it.date ? new Date(it.date + 10 * 3600e3).toISOString().slice(0, 10) : null), snippet: it.snippet,
          ...(it.when ? { when: it.when } : {}), ...(it.time ? { time: it.time } : {}), ...(it.venue ? { venue: it.venue } : {}) });
      }
      log(`  ${s.id.padEnd(14)} ${String(n).padStart(3)} 筆`);
    } catch (e) {
      failed.push(`${s.id}（${e.name === 'AbortError' ? '逾時' : e.message}）`);
      log(`  ${s.id.padEnd(14)} 讀不到：${e.message}`);
    }
    await sleep(s.kind === 'reddit' ? 12000 : 1200); // 放慢速度，避免被限速
  }
  return { leads, failed };
}

module.exports = { readFeeds, knownTitles, norm, parse, cleanUrl };

if (require.main === module) (async () => {
  const ITEMS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'items.json'), 'utf8')).items;
  const OUT = process.argv[2] || '/tmp/leads-rss.json';
  const DAYS = Number(process.argv[3]) || 3;
  const { leads, failed } = await readFeeds(DAYS, knownTitles(ITEMS));
  fs.writeFileSync(OUT, JSON.stringify(leads, null, 1));
  const by = leads.reduce((m, l) => ((m[l.for] = (m[l.for] || 0) + 1), m), {});
  console.log(`\n最近 ${DAYS} 天共 ${leads.length} 條線索 → ${OUT}`);
  console.log('依研究員：' + Object.entries(by).map(([k, v]) => `${k} ${v}`).join('、'));
  if (failed.length) console.log('讀不到：' + failed.join('、'));
})();
