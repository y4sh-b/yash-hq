// Google Calendar + Gmail (read-only) using your own Google Cloud "Desktop app" OAuth client.
const { pkce, waitForCode, postForm, randomState } = require('../oauth');

const PORT = 43118;
const REDIRECT = `http://127.0.0.1:${PORT}`;
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/gmail.readonly'
].join(' ');

let access = { token: '', exp: 0 };

async function connect({ clientId, clientSecret }) {
  if (!clientId || !clientSecret) throw new Error('Add your Google client ID and client secret first');
  const { verifier, challenge } = pkce();
  const state = randomState();
  const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES,
    code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent', state
  });
  const code = await waitForCode({ port: PORT, authUrl, state });
  const tok = await postForm('https://oauth2.googleapis.com/token', {
    client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier,
    grant_type: 'authorization_code', redirect_uri: REDIRECT
  });
  if (!tok.refresh_token) throw new Error('Google did not return a refresh token — remove YASH HQ at myaccount.google.com/permissions and connect again');
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  return tok.refresh_token;
}

async function token({ clientId, clientSecret, refresh }) {
  if (access.token && Date.now() < access.exp) return access.token;
  if (!refresh) throw new Error('Not connected');
  const tok = await postForm('https://oauth2.googleapis.com/token', {
    client_id: clientId, client_secret: clientSecret, refresh_token: refresh, grant_type: 'refresh_token'
  });
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  return access.token;
}

async function get(url, creds) {
  const t = await token(creds);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${t}` } });
  if (res.status === 401) { access = { token: '', exp: 0 }; throw new Error('Google sign-in expired — reconnect in Settings'); }
  if (!res.ok) throw new Error(`Google HTTP ${res.status}`);
  return res.json();
}

async function fetchEvents(creds, from, to) {
  const out = [];
  const list = await get('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader', creds);
  for (const cal of (list.items || []).filter((c) => c.selected !== false).slice(0, 10)) {
    const q = new URLSearchParams({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    const r = await get(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${q}`, creds);
    for (const e of r.items || []) {
      if (e.status === 'cancelled') continue;
      const allDay = !!(e.start && e.start.date);
      const start = new Date(allDay ? e.start.date + 'T00:00:00' : e.start.dateTime).getTime();
      const end = new Date(allDay ? e.end.date + 'T00:00:00' : e.end.dateTime).getTime();
      out.push({ id: 'google:' + e.id, title: e.summary || '(No title)', start, end, allDay, loc: e.location || '', notes: (e.description || '').replace(/<[^>]+>/g, '').slice(0, 400), src: 'google', cal: cal.summary || '', important: /\b(priority|important|interview|deadline|exam)\b/i.test(e.summary || '') });
    }
  }
  return out;
}

async function fetchMail(creds) {
  const q = new URLSearchParams({ q: 'in:inbox is:unread newer_than:3d -category:promotions -category:social', maxResults: '12' });
  const list = await get(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${q}`, creds);
  const out = [];
  for (const m of list.messages || []) {
    const msg = await get(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, creds);
    const h = Object.fromEntries((msg.payload && msg.payload.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
    out.push({
      id: m.id, from: (h.from || '').replace(/<.*>/, '').replace(/"/g, '').trim() || h.from || '', subject: h.subject || '(No subject)',
      snippet: msg.snippet || '', at: Number(msg.internalDate) || Date.now(), important: (msg.labelIds || []).includes('IMPORTANT'),
      link: `https://mail.google.com/mail/u/0/#inbox/${m.id}`
    });
  }
  return out;
}

module.exports = { connect, fetchEvents, fetchMail, PORT };
