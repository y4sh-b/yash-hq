// Headlines from public RSS feeds (FT, BBC and any you add). Titles and links only.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) YASH-HQ/1.3';
const ent = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim();
const tag = (block, name) => { const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block); return m ? ent(m[1]) : ''; };

function parse(xml, source) {
  const out = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const it of items.slice(0, 60)) {
    let link = tag(it, 'link');
    if (!link) { const m = /<link[^>]*href="([^"]+)"/i.exec(it); link = m ? m[1] : ''; }
    const date = tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated') || tag(it, 'dc:date');
    let title = tag(it, 'title');
    const publisher = tag(it, 'source');   // Google News names the original outlet here
    if (publisher && title.endsWith(' - ' + publisher)) title = title.slice(0, -(publisher.length + 3)).trim();
    if (!title || !/^https:\/\//i.test(link)) continue;
    out.push({ title, link, source, publisher: publisher || '', at: date ? new Date(date).getTime() || 0 : 0 });
  }
  return out;
}

async function fetchFeed(url, source) {
  const u = String(url).trim().replace(/^http:\/\//i, 'https://');
  if (!/^https:\/\//i.test(u)) throw new Error('Feed links must start with https://');
  const res = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, text/xml, */*' } });
  if (!res.ok) throw new Error(`${source}: HTTP ${res.status}`);
  return parse(await res.text(), source);
}

module.exports = { fetchFeed, parse };
