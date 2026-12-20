// Spotify: now playing + play/pause/skip + your playlists. Personal-tier apps need Spotify Premium.
const { pkce, waitForCode, postForm, randomState } = require('../oauth');

const PORT = 43117;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private';

let access = { token: '', exp: 0 };
let onNewRefresh = null; // Spotify may rotate refresh tokens

async function connect({ clientId }) {
  if (!clientId) throw new Error('Add your Spotify client ID first');
  const { verifier, challenge } = pkce();
  const state = randomState();
  const authUrl = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES,
    code_challenge_method: 'S256', code_challenge: challenge, state
  });
  const code = await waitForCode({ port: PORT, authUrl, state });
  const tok = await postForm('https://accounts.spotify.com/api/token', {
    grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier
  });
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  return tok.refresh_token;
}

async function token({ clientId, refresh }) {
  if (access.token && Date.now() < access.exp) return access.token;
  if (!refresh) throw new Error('Not connected');
  const tok = await postForm('https://accounts.spotify.com/api/token', { grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId });
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  if (tok.refresh_token && tok.refresh_token !== refresh && onNewRefresh) onNewRefresh(tok.refresh_token);
  return access.token;
}

async function call(creds, method, path, body) {
  const t = await token(creds);
  const res = await fetch('https://api.spotify.com/v1' + path, {
    method, headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 204) return null;
  if (res.status === 401) { access = { token: '', exp: 0 }; throw new Error('Spotify sign-in expired — reconnect in Settings'); }
  if (res.status === 403) throw new Error('Spotify refused — playback control needs Premium');
  if (res.status === 404) throw new Error('No active Spotify device — open Spotify on any device first');
  if (!res.ok) throw new Error(`Spotify HTTP ${res.status}`);
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

async function nowPlaying(creds) {
  const s = await call(creds, 'GET', '/me/player');
  if (!s || !s.item) return { active: !!s, playing: false };
  const it = s.item;
  const imgs = (it.album && it.album.images) || (it.images) || [];
  return {
    active: true, playing: !!s.is_playing, title: it.name, artist: (it.artists || []).map((a) => a.name).join(', ') || (it.show && it.show.name) || '',
    art: (imgs[1] || imgs[0] || {}).url || '', progress: s.progress_ms || 0, duration: it.duration_ms || 0,
    device: (s.device && s.device.name) || '', url: it.external_urls && it.external_urls.spotify
  };
}

async function control(creds, action, arg) {
  if (action === 'play') return call(creds, 'PUT', '/me/player/play', arg ? { context_uri: arg } : undefined);
  if (action === 'pause') return call(creds, 'PUT', '/me/player/pause');
  if (action === 'next') return call(creds, 'POST', '/me/player/next');
  if (action === 'previous') return call(creds, 'POST', '/me/player/previous');
  throw new Error('Unknown action');
}

async function playlists(creds) {
  const r = await call(creds, 'GET', '/me/playlists?limit=20');
  return ((r && r.items) || []).filter(Boolean).map((p) => ({ name: p.name, uri: p.uri }));
}

module.exports = { connect, nowPlaying, control, playlists, PORT, setRefreshListener: (fn) => { onNewRefresh = fn; } };
