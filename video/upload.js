#!/usr/bin/env node
'use strict';
/* Uploads videos made by make.js to YouTube through the YouTube Data API, marked "Made for Kids",
   and copies them to a Google Drive folder through the Drive API.

   One-time setup (see README, "YouTube videos"):
     1. In Google Cloud, enable the YouTube Data API v3 and the Google Drive API, and create an OAuth client of type "Desktop app".
        Download its JSON as video/youtube-client.json (or set YT_CLIENT_ID and YT_CLIENT_SECRET).
     2. node video/upload.js auth      opens a sign-in link for the channel's account; the token is kept in video/.youtube-token.json

   Upload:
     node video/upload.js video/out/peter_rabbit_potter/peter_rabbit_potter.json [more .json files]
       --privacy private|unlisted|public   (default private, so you can check it in YouTube Studio first)
       --publish-at 2027-01-10T16:00:00Z   (scheduled: uploads private and goes public then)

   Copy to Google Drive (full quality: the video, its thumbnail and description):
     node video/upload.js auth drive    once: sign in with the Google account whose Drive gets the copies
     node video/upload.js drive video/out/<book>/<book>.json [more .json files] [--folder "Read-Along Videos"]
       The folder is made in My Drive if it is not there. A file already in it with the same name is skipped.
       Drive has its own sign-in (video/.drive-token.json), so it can be a different Google account from the
       YouTube channel's, and works before a channel is chosen. The app only sees files and folders it made itself (Drive's drive.file permission), nothing else in your Drive.

   Each YouTube upload costs most of a day's default API quota share (about 1,600 of 10,000 units), so a few a day.
   The video id is written back into the .json file, and a file that already has one is skipped.             */

const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');

const HERE = __dirname, CLIENT = path.join(HERE, 'youtube-client.json');
// YouTube and Drive sign in separately, so each can be a different Google account
const SIGNIN = {
  youtube: { token: path.join(HERE, '.youtube-token.json'), env: 'YT_REFRESH_TOKEN',
             scopes: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube',
             who: "the channel's Google account", again: 'node video/upload.js auth' },
  drive:   { token: path.join(HERE, '.drive-token.json'), env: 'DRIVE_REFRESH_TOKEN',
             scopes: 'https://www.googleapis.com/auth/drive.file',
             who: 'the Google account whose Drive should get the videos', again: 'node video/upload.js auth drive' },
};
const DRIVE = 'https://www.googleapis.com/drive/v3', DRIVE_UP = 'https://www.googleapis.com/upload/drive/v3';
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
async function auth(kind) {
  const S = SIGNIN[kind], c = client(), state = crypto.randomBytes(12).toString('hex');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const srv = http.createServer(), port = await new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
  const redirect = `http://127.0.0.1:${port}`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: S.scopes, access_type: 'offline', prompt: 'consent',
    state, code_challenge: challenge, code_challenge_method: 'S256' });
  console.log(`Open this link, sign in with ${S.who} and allow access:\n\n` + url + '\n');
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
  fs.writeFileSync(S.token, JSON.stringify({ refresh_token: t.refresh_token }, null, 1), { mode: 0o600 });
  console.log('Saved', path.relative(process.cwd(), S.token), '(keep it private; it is in .gitignore).');
}

async function accessToken(kind) {
  const S = SIGNIN[kind];
  const refresh = process.env[S.env] || (fs.existsSync(S.token) && JSON.parse(fs.readFileSync(S.token, 'utf8')).refresh_token);
  if (!refresh) throw new Error(`Not signed in: run  ${S.again}  first.`);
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
  // the thumbnail needs a verified channel; the video is up either way (the book look has none: its front cover is used)
  if (meta.thumbnail) try {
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

/* ---------- copy to Google Drive ---------- */
const q = v => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
async function driveFind(H, name, parent, folder) {
  const query = [`name = ${q(name)}`, 'trashed = false', `'${parent}' in parents`,
                 folder ? "mimeType = 'application/vnd.google-apps.folder'" : ''].filter(Boolean).join(' and ');
  const r = await (await check(await fetch(`${DRIVE}/files?` + new URLSearchParams({ q: query, fields: 'files(id,name)', spaces: 'drive' }),
    { headers: H }), 'drive search')).json();
  return r.files[0] && r.files[0].id;
}
async function driveFolder(H, name) {
  const hit = await driveFind(H, name, 'root', true); if (hit) return hit;
  const r = await check(await fetch(`${DRIVE}/files?fields=id`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] }) }), 'create folder');
  return (await r.json()).id;
}
async function drivePut(H, file, name, type, parent) {
  if (await driveFind(H, name, parent)) { console.log(`  ${name}: already in the folder, skipped`); return; }
  const size = fs.statSync(file).size;
  const start = await check(await fetch(`${DRIVE_UP}/files?uploadType=resumable&fields=id`, { method: 'POST',
    headers: { ...H, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': type, 'x-upload-content-length': String(size) },
    body: JSON.stringify({ name, parents: [parent] }) }), 'start drive upload');
  await check(await fetch(start.headers.get('location'), { method: 'PUT', headers: { ...H, 'content-type': type, 'content-length': String(size) },
    body: fs.createReadStream(file), duplex: 'half' }), 'drive upload');
  console.log(`  ${name}: uploaded (${(size / 1e6).toFixed(1)} MB)`);
}
async function drive(files, folderName, tok) {
  const H = { authorization: 'Bearer ' + tok }, folder = await driveFolder(H, folderName);
  console.log(`Google Drive folder "${folderName}": https://drive.google.com/drive/folders/${folder}`);
  for (const f of files) {
    const meta = JSON.parse(fs.readFileSync(f, 'utf8')), dir = path.dirname(f);
    // the file names in Drive are the video's title, which is easier to find than the book's id
    const base = meta.title.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
    console.log(meta.title);
    await drivePut(H, path.join(dir, meta.file), base + '.mp4', 'video/mp4', folder);
    if (meta.thumbnail) await drivePut(H, path.join(dir, meta.thumbnail), base + ' (thumbnail).jpg', 'image/jpeg', folder);
    const txt = path.join(dir, meta.file.replace(/\.mp4$/, '.txt'));
    if (fs.existsSync(txt)) await drivePut(H, txt, base + ' (description).txt', 'text/plain', folder);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'auth') {
    if (args[1] && !SIGNIN[args[1]]) throw new Error('Usage: node video/upload.js auth [drive]');
    return auth(args[1] || 'youtube');
  }
  if (args[0] === 'drive') {
    let folder = 'Read-Along Videos'; const files = [];
    for (let i = 1; i < args.length; i++) args[i] === '--folder' ? folder = args[++i] : files.push(args[i]);
    if (!files.length) throw new Error('Usage: node video/upload.js drive <video .json files> [--folder NAME]');
    return drive(files, folder, await accessToken('drive'));
  }
  const opt = { privacy: 'private', publishAt: null }, files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--privacy') opt.privacy = args[++i];
    else if (args[i] === '--publish-at') opt.publishAt = new Date(args[++i]).toISOString();
    else files.push(args[i]);
  }
  if (!['private', 'unlisted', 'public'].includes(opt.privacy)) throw new Error('--privacy must be private, unlisted or public');
  if (!files.length) throw new Error('Usage: node video/upload.js auth [drive] | node video/upload.js drive <video .json files> | node video/upload.js <video .json files> [--privacy private|unlisted|public] [--publish-at TIME]');
  const tok = await accessToken('youtube');
  for (const f of files) await upload(f, opt, tok);
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
