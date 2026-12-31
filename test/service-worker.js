'use strict';
importScripts('./precache-manifest.js?v=5A61512A43F6D43C');
const PREFIX = 'minimig-' + encodeURIComponent(self.registration.scope) + '-';
// One cache for all versions. Each file is kept under its own hash, so a new version fetches only the files that changed
// (each new version used to throw away everything, so what had been played with no longer worked without internet).
const CACHE = PREFIX + 'filer';
const full = path => new URL(path, self.registration.scope).href;
const HASH = new Map(Object.entries(self.MINIMIG_HASHES).map(([path, hash]) => [full(path), hash]));
const key = href => href + '?h=' + HASH.get(href);
// Which files are kept: the list alone. (Looking up each of the 1,400 files brought all 140 MB of them up from the device
// at every start, only to see that they were there - Jan 27-12-2026)
const kept = async cache => new Set((await cache.keys()).map(request => request.url));
// What must be there before the game is called ready; the rest (MINIMIG_REST) is fetched by pwa.js afterwards.
const MUST = self.MINIMIG_FILES.map(full), REST = self.MINIMIG_REST.map(full);
const GAME = '/' + self.MINIMIG_GAME + '/';
// (a new version found while a game is starting waits till the page says the figure stands there - or a minute - so its files
// don't take the line from the figure's own, Jan 10-12-2026. The very first time pwa.js only starts this when the figure is there)
let gameReady; const ready = new Promise(ok => { gameReady = ok; });
self.addEventListener('install', event => {
 event.waitUntil((async () => {
  if(self.registration.active) await Promise.race([ready, new Promise(ok => setTimeout(ok, 60000))]);
  const cache = await caches.open(CACHE), have = await kept(cache), todo = MUST.filter(url => !have.has(key(url)));
  // (a few at a time: all at once could fail on a slow connection - and three, not six, leave room for the game itself)
  await Promise.all(Array.from({length:3}, async () => {
   for(let url; (url = todo.shift());) {
    const response = await fetch(new Request(url,{cache:'reload'}));
    if(!response.ok) throw new Error(url);
    await cache.put(key(url),response);
   }
  }));
 })());
});
self.addEventListener('activate', event => {
 event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
  // (files of older versions go now, not while the older version may still be running)
  const cache = await caches.open(CACHE), keep = new Set([...HASH.keys()].map(key));
  await Promise.all((await cache.keys()).filter(request => !keep.has(request.url)).map(request => cache.delete(request)));
  await self.clients.claim();
 })());
});
self.addEventListener('message', event => {
 if(event.data?.type === 'GAME_READY') gameReady();
 if(event.data?.type === 'SKIP_WAITING') self.skipWaiting();
 if(event.data?.type === 'CHECK_OFFLINE') event.waitUntil((async () => {
  const had = await kept(await caches.open(CACHE)), have = url => had.has(key(url));
  const ready = MUST.every(have), got = REST.map(have);
  event.source?.postMessage({type:'OFFLINE_STATUS',ready,total:REST.length,missing:REST.filter((url,i) => !got[i])});
 })());
});
self.addEventListener('fetch', event => {
 if(event.request.method !== 'GET') return;
 const url = new URL(event.request.url);
 if(url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
 // (the game's address without its last slash, minimig.dk/bygogspil: the server's own redirect needs internet, so
 // without it the game didn't open - sent on to the address with the slash here)
 if(event.request.mode === 'navigate' && url.pathname + '/' === GAME) { url.pathname = GAME; event.respondWith(Response.redirect(url.href, 301)); return; }
 // Version/retry query strings on game images resolve to this release's assets.
 url.search = ''; url.hash = '';
 if(url.pathname.endsWith('/')) url.pathname += 'index.html';
 if(!HASH.has(url.href)) return;
 // The website's own pages (front page, Til forældre, Support, Privatliv) are fetched fresh whenever there is a
 // connection, so new texts show at once; the saved copy is only for when there is none. The game itself keeps
 // its saved release until pwa.js puts the new one in (when MiniMig is opened or put away, never during play).
 if(event.request.mode === 'navigate' && !url.pathname.includes(GAME)) {
  event.respondWith((async () => {
   const cache = await caches.open(CACHE);
   try {
    const response = await fetch(event.request.url, {cache:'no-cache'}); // (a page request can't be re-sent with options, its address can)
    if(response.ok && response.type === 'basic') await cache.put(key(url.href),response.clone());
    return response;
   } catch(error) { return (await cache.match(key(url.href))) || Response.error(); }
  })());
  return;
 }
 event.respondWith((async () => {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key(url.href));
  if(cached) return cached;
  const response = await fetch(url.href,{cache:'no-cache'}); // (never a browser's memory of an older version's file under this hash)
  if(response.ok && response.type === 'basic') await cache.put(key(url.href),response.clone()).catch(() => {});
  return response;
 })());
});
