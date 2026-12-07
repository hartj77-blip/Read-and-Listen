#!/usr/bin/env node
'use strict';
/* Uploads videos made by make.js to YouTube through the YouTube Data API, marked "Made for Kids".

   One-time setup (see README, "YouTube videos"):
     1. In Google Cloud, enable the YouTube Data API v3 and create an OAuth client of type "Desktop app".
        Download its JSON as video/youtube-client.json (or set YT_CLIENT_ID and YT_CLIENT_SECRET).
     2. node video/upload.js auth      opens a sign-in link; the token is kept in video/.youtube-token.json

   Upload:
     node video/upload.js video/out/peter_rabbit_potter/peter_rabbit_potter.json [more .json files]
       --privacy private|unlisted|public   (default private, so you can check it in YouTube Studio first)
       --publish-at 2027-01-10T16:00:00Z   (scheduled: uploads private and goes public then)

   Each upload costs most of a day's default API quota share (about 1,600 of 10,000 units), so a few a day.
   The video id is written back into the .json file, and a file that already has one is skipped.             */

const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');

const HERE = __dirname, TOKEN = path.join(HERE, '.youtube-token.json'), CLIENT = path.join(HERE, 'youtube-client.json');
const SCOPES = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube';
const API = 'https://www.googleapis.com/youtube/v3', UP = 'https://www.googleapis.com/upload/youtube/v3';

function client() {
  if (process.env.YT_CLIENT_ID) return { id: process.env.YT_CLIENT_ID, secret: process.env.YT_CLIENT_SECRET };
  if (!fs.existsSync(CLIENT)) throw new Error('No OAuth client: save it as video/youtube-client.json or set YT_CLIENT_ID and YT_CLIENT_SECRET.');
  const j = JSON.parse(fs.readFileSync(CLIENT, 'utf8')), c = j.installed || j.web || j;
  return { id: c.client_id, secret: c.client_secret };
}

async function check(r, what) {
  if (r.ok) return r;
  throw new Error(`${what}: HTTP ${r.status} ${await r.text()}`);
}

/* ---------- sign in once (OAuth for desktop apps, loopback redirect) ---------- */
async function auth() {
  const c = client(), state = crypto.randomBytes(12).toString('hex');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const srv = http.createServer(), port = await new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
  const redirect = `http://127.0.0.1:${port}`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: SCOPES, access_type: 'offline', prompt: 'consent',
    state, code_challenge: challenge, code_challenge_method: 'S256' });
  console.log('Open this link, sign in with the channel\'s Google account and allow access:\n\n' + url + '\n');
  const code = await new Promise((ok, no) => srv.on('request', (q, s) => {
    const p = new URL(q.url, redirect).searchParams;
    if (!p.get('code') && !p.get('error')) { s.writeHead(404); s.end(); return; }
    s.end(p.get('code') ? 'Signed in. You can close this tab.' : 'Sign-in failed: ' + p.get('error'));
    srv.close();
    p.get('state') === state && p.get('code') ? ok(p.get('code')) : no(new Error('Sign-in failed: ' + (p.get('error') || 'state mismatch')));
  }));
  const r = await check(await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    code, client_id: c.id, client_secret: c.secret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }) }), 'token');
  const t = await r.json();
  if (!t.refresh_token) throw new Error('Google sent no refresh token; remove the app\'s access in your Google account and sign in again.');
  fs.writeFileSync(TOKEN, JSON.stringify({ refresh_token: t.refresh_token }, null, 1), { mode: 0o600 });
  console.log('Saved', path.relative(process.cwd(), TOKEN), '(keep it private; it is in .gitignore).');
}

async function accessToken() {
  const refresh = process.env.YT_REFRESH_TOKEN || (fs.existsSync(TOKEN) && JSON.parse(fs.readFileSync(TOKEN, 'utf8')).refresh_token);
  if (!refresh) throw new Error('Not signed in: run  node video/upload.js auth  first.');
  const c = client();
  const r = await check(await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    refresh_token: refresh, client_id: c.id, client_secret: c.secret, grant_type: 'refresh_token' }) }), 'token refresh');
  return (await r.json()).access_token;
}

/* ---------- upload ---------- */
async function upload(file, opt, tok) {
  const meta = JSON.parse(fs.readFileSync(file, 'utf8')), dir = path.dirname(file);
  if (meta.youtubeId) { console.log(`${meta.title}: already on YouTube (${meta.youtubeId}), skipped`); return; }
  const video = path.join(dir, meta.file), size = fs.statSync(video).size;
  const H = { authorization: 'Bearer ' + tok };
  const body = {
    snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: meta.categoryId || '27',
               defaultLanguage: meta.language, defaultAudioLanguage: meta.language },
    status: { privacyStatus: opt.publishAt ? 'private' : opt.privacy, ...(opt.publishAt ? { publishAt: opt.publishAt } : {}),
              selfDeclaredMadeForKids: true, embeddable: true, containsSyntheticMedia: false },
  };
  console.log(`${meta.title}: uploading ${(size / 1e6).toFixed(0)} MB`);
  const start = await check(await fetch(`${UP}/videos?uploadType=resumable&part=snippet,status`, { method: 'POST',
    headers: { ...H, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) },
    body: JSON.stringify(body) }), 'start upload');
  const at = start.headers.get('location');
  const put = await check(await fetch(at, { method: 'PUT', headers: { ...H, 'content-type': 'video/mp4', 'content-length': String(size) },
    body: fs.createReadStream(video), duplex: 'half' }), 'upload');
  const id = (await put.json()).id;
  meta.youtubeId = id; fs.writeFileSync(file, JSON.stringify(meta, null, 1) + '\n');
  console.log(`  https://youtu.be/${id}`);
  // the thumbnail needs a verified channel; the video is up either way
  try {
    await check(await fetch(`${UP}/thumbnails/set?videoId=${id}`, { method: 'POST', headers: { ...H, 'content-type': 'image/jpeg' },
      body: fs.readFileSync(path.join(dir, meta.thumbnail)) }), 'thumbnail');
    console.log('  thumbnail set');
  } catch (e) { console.log('  thumbnail not set (verify the channel to allow custom thumbnails):', e.message.slice(0, 200)); }
  if (meta.playlist) {
    const pl = await playlist(meta.playlist, opt, H);
    await check(await fetch(`${API}/playlistItems?part=snippet`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' },
      body: JSON.stringify({ snippet: { playlistId: pl, resourceId: { kind: 'youtube#video', videoId: id } } }) }), 'playlist item');
    console.log('  added to playlist', meta.playlist);
  }
}
async function playlist(title, opt, H) {
  let page = '';
  do {
    const r = await (await check(await fetch(`${API}/playlists?part=snippet&mine=true&maxResults=50${page ? '&pageToken=' + page : ''}`, { headers: H }), 'playlists')).json();
    const hit = r.items.find(p => p.snippet.title === title); if (hit) return hit.id;
    page = r.nextPageToken;
  } while (page);
  const r = await check(await fetch(`${API}/playlists?part=snippet,status`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' },
    body: JSON.stringify({ snippet: { title, description: 'A read-along story for kids, one chapter at a time.' },
                           status: { privacyStatus: opt.privacy === 'private' ? 'private' : 'public' } }) }), 'create playlist');
  return (await r.json()).id;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'auth') return auth();
  const opt = { privacy: 'private', publishAt: null }, files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--privacy') opt.privacy = args[++i];
    else if (args[i] === '--publish-at') opt.publishAt = new Date(args[++i]).toISOString();
    else files.push(args[i]);
  }
  if (!['private', 'unlisted', 'public'].includes(opt.privacy)) throw new Error('--privacy must be private, unlisted or public');
  if (!files.length) throw new Error('Usage: node video/upload.js auth | node video/upload.js <video .json files> [--privacy private|unlisted|public] [--publish-at TIME]');
  const tok = await accessToken();
  for (const f of files) await upload(f, opt, tok);
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
