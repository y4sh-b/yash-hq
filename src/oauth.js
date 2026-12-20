// Browser sign-in for Google and Spotify (OAuth 2.0 with PKCE and a loopback redirect).
// Opens your normal browser; the app only ever receives a one-time code on 127.0.0.1.
const http = require('http');
const crypto = require('crypto');
const { shell } = require('electron');

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function pkce() {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

const PAGE = (msg) => `<!doctype html><meta charset="utf-8"><title>YASH HQ</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#07080C;color:#F2F5F9;font:16px system-ui">
<div style="text-align:center"><div style="font-size:22px;margin-bottom:8px">${msg}</div>
<div style="color:#8996A8">You can close this tab and return to YASH HQ.</div></div></body>`;

// Starts a one-shot server on 127.0.0.1:port, opens authUrl, resolves with the code.
function waitForCode({ port, authUrl, state, timeoutMs = 5 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, `http://127.0.0.1:${port}`);
      const code = u.searchParams.get('code');
      const err = u.searchParams.get('error');
      if (!code && !err) { res.writeHead(404); res.end(); return; }
      if (u.searchParams.get('state') !== state) {
        res.writeHead(400, { 'Content-Type': 'text/html' }); res.end(PAGE('Sign-in check failed.'));
        finish(new Error('State mismatch')); return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(PAGE(err ? 'Sign-in was cancelled.' : 'Connected to YASH HQ ✓'));
      finish(err ? new Error(err) : null, code);
    });
    const timer = setTimeout(() => finish(new Error('Sign-in timed out')), timeoutMs);
    function finish(e, code) { clearTimeout(timer); server.close(); e ? reject(e) : resolve(code); }
    server.on('error', (e) => { clearTimeout(timer); reject(e); });
    server.listen(port, '127.0.0.1', () => shell.openExternal(authUrl));
  });
}

async function postForm(url, params, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(params).toString()
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error_description || json.error || `HTTP ${res.status}`);
  return json;
}

module.exports = { pkce, waitForCode, postForm, randomState: () => b64url(crypto.randomBytes(16)) };
