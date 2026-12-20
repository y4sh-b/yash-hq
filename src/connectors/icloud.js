// Apple iCloud Calendar over CalDAV, using an app-specific password from appleid.apple.com.
const { eventsFromIcs } = require('./ics');

async function fetchEvents({ user, appPassword, from, to }) {
  if (!user || !appPassword) throw new Error('Add your Apple ID email and an app-specific password');
  const { createDAVClient } = await import('tsdav');
  const client = await createDAVClient({
    serverUrl: 'https://caldav.icloud.com',
    credentials: { username: user, password: appPassword },
    authMethod: 'Basic',
    defaultAccountType: 'caldav'
  });
  const calendars = await client.fetchCalendars();
  const out = [];
  for (const cal of calendars) {
    const comps = cal.components || [];
    if (comps.length && !comps.includes('VEVENT')) continue; // skip reminder-only lists
    const objects = await client.fetchCalendarObjects({
      calendar: cal,
      timeRange: { start: new Date(from).toISOString(), end: new Date(to).toISOString() }
    });
    for (const o of objects) if (o.data) out.push(...eventsFromIcs(o.data, 'icloud', from, to).map((e) => ({ ...e, cal: cal.displayName || '' })));
  }
  return out;
}

module.exports = { fetchEvents };
