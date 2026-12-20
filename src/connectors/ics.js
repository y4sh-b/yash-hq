// Calendar parsing shared by iCloud (CalDAV), Outlook and any published .ics link.
const ical = require('node-ical');

function clean(s) { return typeof s === 'object' && s ? (s.val || '') : (s || ''); }

// Expands one ICS document into plain events between from and to (ms).
function eventsFromIcs(text, src, from, to) {
  const out = [];
  let parsed;
  try { parsed = ical.sync.parseICS(text); } catch (e) { return out; }
  for (const key of Object.keys(parsed)) {
    const ev = parsed[key];
    if (!ev || ev.type !== 'VEVENT' || !ev.start) continue;
    const start = new Date(ev.start).getTime();
    const end = ev.end ? new Date(ev.end).getTime() : start + 3600000;
    const dur = Math.max(0, end - start);
    const allDay = ev.datetype === 'date';
    const base = {
      title: clean(ev.summary) || '(No title)', loc: clean(ev.location), notes: clean(ev.description).slice(0, 400),
      src, allDay, important: /\b(priority|important|interview|deadline|exam)\b/i.test(clean(ev.summary))
    };
    if (ev.rrule) {
      const exdates = new Set(Object.keys(ev.exdate || {}).map((k) => new Date(ev.exdate[k]).toDateString()));
      let dates = [];
      try { dates = ev.rrule.between(new Date(from - dur), new Date(to), true); } catch (e) { dates = []; }
      for (const d of dates.slice(0, 200)) {
        if (exdates.has(d.toDateString())) continue;
        const s = d.getTime();
        out.push({ ...base, id: `${src}:${ev.uid}:${s}`, start: s, end: s + dur });
      }
      // Moved single instances of a recurring event
      for (const rk of Object.keys(ev.recurrences || {})) {
        const r = ev.recurrences[rk];
        const s = new Date(r.start).getTime();
        if (s >= from && s <= to) out.push({ ...base, title: clean(r.summary) || base.title, id: `${src}:${ev.uid}:r${s}`, start: s, end: r.end ? new Date(r.end).getTime() : s + dur });
      }
    } else if (end >= from && start <= to) {
      out.push({ ...base, id: `${src}:${ev.uid || key}`, start, end });
    }
  }
  return out;
}

async function fetchIcsUrl(url, src, from, to) {
  const u = url.trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https:\/\//i.test(u)) throw new Error('Calendar link must start with https:// or webcal://');
  const res = await fetch(u, { headers: { 'User-Agent': 'YASH-HQ/1.0' } });
  if (!res.ok) throw new Error(`Calendar link returned HTTP ${res.status}`);
  return eventsFromIcs(await res.text(), src, from, to);
}

module.exports = { eventsFromIcs, fetchIcsUrl };
