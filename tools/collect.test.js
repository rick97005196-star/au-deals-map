// collect.js 的自我檢查（不連網）：node tools/collect.test.js
const assert = require('assert');
const { mergeLeads, classify, updateLink, pageLines, diffPage } = require('./collect.js');

// 線索：同一個網址只留一筆、保留第一次看到的日期；太舊的、網站已經有的丟掉
const old = [
  { url: 'https://a', title: 'Free Ice Cream Day Brisbane', first_seen: '2026-11-20' },
  { url: 'https://old', title: 'Something Old Here', first_seen: '2026-11-01' },
];
const fresh = [
  { url: 'https://a', title: 'Free Ice Cream Day Brisbane' },
  { url: 'https://b', title: 'Night Noodle Markets Sydney' },
  { url: 'https://c', title: 'Already On The Site Festival' },
];
const m = mergeLeads(old, fresh, ['alreadyonthesitefestival'], '2026-11-21');
assert.deepStrictEqual(m.map((l) => l.url).sort(), ['https://a', 'https://b']);
assert.strictEqual(m.find((l) => l.url === 'https://a').first_seen, '2026-11-20');
assert.strictEqual(m.find((l) => l.url === 'https://b').first_seen, '2026-11-21');

// 網址狀態：只有 404／410 算不見；被擋不算
assert.strictEqual(classify({ status: 200 }), 'ok');
assert.strictEqual(classify({ status: 404 }), 'gone');
assert.strictEqual(classify({ status: 403 }), 'blocked');
assert.strictEqual(classify({ status: 0 }), 'blocked');
const g1 = updateLink(undefined, { status: 404 }, '2026-11-20');
const g2 = updateLink(g1, { status: 410 }, '2026-11-21');
assert.deepStrictEqual([g1.fails, g2.fails, g2.since], [1, 2, '2026-11-20']);
assert.strictEqual(updateLink(g2, { status: 200 }, '2026-11-22').fails, 0);   // 恢復就歸零
assert.strictEqual(updateLink(g2, { status: 403 }, '2026-11-22').fails, 0);   // 被擋不算連續

// 官方頁面比對：第一次只記錄；之後列出新出現的行；整頁換掉不算
const page = (rows) => '<html><script>var x=1</script><body>' + rows.map((r) => `<p>${r}</p>`).join('') + '</body></html>';
const base = ['Twilight Markets every Friday night', 'Free outdoor cinema in the park', 'Lunar New Year festival returns', 'Christmas lights trail opens soon'];
const L1 = pageLines(page(base));
assert.ok(!L1.some((l) => l.includes('var x')));
const d1 = diffPage(undefined, L1);
assert.strictEqual(d1.added.length, 0);
const d2 = diffPage(d1.keys, pageLines(page([...base, 'New Year Eve fireworks free event 2026'])));
assert.deepStrictEqual(d2.added, ['New Year Eve fireworks free event 2026']);
const d3 = diffPage(d1.keys, pageLines(page(['Access denied please verify you are human', 'Cloudflare Ray ID blocked request here', 'Enable cookies to continue browsing'])));
assert.ok(d3.redesigned && d3.added.length === 0);

// ---------- 2026-12-16：Eventfinda 活動 RSS、追蹤參數、JSON-LD 活動資料 ----------
const { parse, cleanUrl } = require('./feeds.js');
const { ldEvents } = require('./collect.js');

// 追蹤參數拿掉；沒有追蹤參數的網址原樣不動
assert.strictEqual(cleanUrl('https://www.eventfinda.com.au/2026/x/brisbane?utm_medium=rss'), 'https://www.eventfinda.com.au/2026/x/brisbane');
assert.strictEqual(cleanUrl('https://a/b?id=3&utm_source=z'), 'https://a/b?id=3');
assert.strictEqual(cleanUrl('https://a'), 'https://a');

// Eventfinda 的 pubDate 是當地時間、沒有時區：日期不能被多加一天；說明裡的日期範圍、時間、場地要整理出來
const efItem = (title, link, pub, city, range, enc) => `<item><title>${title}</title><link>${link}</link>`
  + `<description>&lt;p&gt;Some words about it ...&lt;/p&gt;&lt;p&gt;${city} | ${range}&lt;/p&gt;</description>`
  + `<content:encoded><![CDATA[${enc}]]></content:encoded><pubDate>${pub}</pubDate></item>`;
const xml = '<rss><channel>'
  + efItem('Faulty Towers The Dining Experience', 'https://www.eventfinda.com.au/2026/faulty-towers/brisbane/bowen-hills?utm_medium=rss',
    '2026-12-17T19:00:00', 'Brisbane', 'Friday, 8 May 2026 - Saturday, 19 December 2026',
    'Friday 8th May, 7.00pm &ndash; Saturday 19th Dec, 9.00pm, Rydges Fortitude Valley<br/>Brisbane')
  + efItem('Ocean Film Festival World Tour 2027', 'https://www.eventfinda.com.au/2027/ocean-film/gold-coast/surfers-paradise?utm_medium=rss',
    '2027-03-18T19:00:00', 'Gold Coast', 'Thursday, 18 March 2027',
    'Thursday 18th Mar, 7.00pm &ndash; 10.00pm, HOTA, Home of the Arts<br/>Gold Coast')
  + efItem('16 Antlers White Party', 'https://www.eventfinda.com.au/2026/16-antlers/brisbane?utm_medium=rss',
    '2026-12-31T14:00:00', 'Brisbane', 'Thursday, 31 December 2026', 'Thursday 31st Dec, 2.00pm, Sixteen Antlers<br/>Brisbane')
  + '<item><title>OzBargain deal</title><link>https://www.ozbargain.com.au/node/1</link><description>50% off</description>'
  + '<pubDate>Wed, 16 Dec 2026 21:30:00 +1100</pubDate></item>'
  + '</channel></rss>';
const P = parse(xml);
assert.strictEqual(P.length, 4);
assert.deepStrictEqual([P[0].day, P[1].day, P[2].day], ['2026-12-17', '2027-03-18', '2026-12-31']);
assert.strictEqual(P[0].link, 'https://www.eventfinda.com.au/2026/faulty-towers/brisbane/bowen-hills');
assert.strictEqual(P[0].when, 'Friday, 8 May 2026 - Saturday, 19 December 2026');
assert.strictEqual(P[0].time, 'Friday 8th May, 7.00pm – Saturday 19th Dec, 9.00pm');
assert.strictEqual(P[0].venue, 'Rydges Fortitude Valley');
assert.strictEqual(P[1].venue, 'HOTA, Home of the Arts');                 // 場地名稱裡有逗號
assert.deepStrictEqual([P[2].time, P[2].venue], ['Thursday 31st Dec, 2.00pm', 'Sixteen Antlers']);
assert.strictEqual(P[3].day, null);                                      // 有時區的日期照舊換算
assert.ok(P[3].date && !P[3].when && !P[3].venue);

// 舊線索網址帶追蹤參數、新線索沒有：合併成同一筆，保留第一次看到的日期
const m2 = mergeLeads([{ url: 'https://www.eventfinda.com.au/2026/x/perth?utm_medium=rss', title: 'Coastal Drift Band Night', first_seen: '2026-12-15' }],
  [{ url: 'https://www.eventfinda.com.au/2026/x/perth', title: 'Coastal Drift Band Night' }], [], '2026-12-16');
assert.deepStrictEqual(m2.map((l) => [l.url, l.first_seen]), [['https://www.eventfinda.com.au/2026/x/perth', '2026-12-15']]);

// JSON-LD 活動：@graph、清單裡的 item、免費（價格 0 或 isAccessibleForFree）、地點；壞掉的 JSON 略過
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const jsPage = '<html><head>'
  + ld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', name: 'Whats on' },
    { '@type': 'Festival', name: 'Brisbane Festival &amp; Friends', startDate: '2027-09-03T10:00:00+10:00', endDate: '2027-09-26',
      location: { '@type': 'Place', name: 'South Bank Parklands', address: { addressLocality: 'South Brisbane' } },
      offers: [{ price: '0', priceCurrency: 'AUD' }] }] })
  + ld({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', item: { '@type': 'MusicEvent', name: 'Riverstage Summer Concert',
      startDate: '2027-01-09', location: 'Riverstage', isAccessibleForFree: true } },
    { '@type': 'ListItem', item: { '@type': 'TheaterEvent', name: 'Paid Theatre Night', startDate: '2027-01-10', offers: { price: 45 } } }] })
  + '<script type="application/ld+json">{ not json </script>'
  + '</head><body><div id="app"></div></body></html>';
assert.deepStrictEqual(ldEvents(jsPage), [
  '活動：Brisbane Festival & Friends｜2027-09-03～2027-09-26｜South Bank Parklands, South Brisbane｜免費',
  '活動：Riverstage Summer Concert｜2027-01-09｜Riverstage｜免費',
  '活動：Paid Theatre Night｜2027-01-10',
]);
const JL = pageLines(jsPage);                       // 文字讀不到的頁面，靠 JSON-LD 也有 3 行可以比對
assert.strictEqual(JL.length, 3);
const dj = diffPage(diffPage(undefined, JL).keys, pageLines(jsPage.replace('</head>',
  ld({ '@type': 'Event', name: 'New Year Fireworks', startDate: '2026-12-31', location: { name: 'South Bank' } }) + '</head>')));
assert.deepStrictEqual(dj.added, ['活動：New Year Fireworks｜2026-12-31｜South Bank']);

console.log('collect 自我檢查全部通過');
