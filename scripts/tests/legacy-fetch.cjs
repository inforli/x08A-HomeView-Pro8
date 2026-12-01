// Actual shared helpers against an authenticated HTTP fixture. The adapter models
// Chromium 66's old default (omit); this is not a real Chromium/AirPlay session.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const nativeFetch = globalThis.fetch;
let playing = true, revision = 1, requests = [], checks = 0;
const cookie = 'hv_local=fixture-only';
function check(value) { assert.ok(value); checks++; }
async function serve(req, res) {
  requests.push({url: req.url, cookie: req.headers.cookie, etag: req.headers['if-none-match']});
  res.setHeader('Content-Type', 'application/json');
  if (req.headers.cookie !== cookie) { res.writeHead(403); res.end(JSON.stringify({ok:false,error:'请通过 HomeView 应用打开'})); return; }
  if (req.method === 'POST') {
    let body = ''; for await (const part of req) body += part;
    assert.equal(req.url, '/api/airplay/control'); assert.equal(JSON.parse(body).action, 'pause');
    playing = false; revision++; res.end(JSON.stringify({ok:true})); return;
  }
  const etag = '"state-' + revision + '"'; res.setHeader('ETag', etag);
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return; }
  res.end(JSON.stringify({ok:true,streaming:true,playing,title:'测试歌曲',revision}));
}
const server = http.createServer(serve), otherOrigin = http.createServer(serve);
function load(base, conditional) {
  const context = {Promise,Date,Intl,JSON,Error,URL,AbortController,
    navigator:{userAgent:'Chrome/66.0.3359.158 Pro8HomeView/test'},
    document:{hidden:true,documentElement:{classList:{add(){}}},addEventListener(){},dispatchEvent(){}},
    location:{origin:base,pathname:'/frame/hv/music/',search:''},
    localStorage:{getItem(){return null;},setItem(){}},
    setTimeout(){return 0;},clearTimeout(){},setInterval(){return 0;},
    addEventListener(){},console,
    fetch(url, options = {}) {
      const target = new URL(url, base), mode = options.credentials || 'omit';
      const headers = new Headers(options.headers || {});
      if (mode === 'include' || mode === 'same-origin' && target.origin === base) headers.set('Cookie', cookie);
      return nativeFetch(target, {...options,headers});
    }
  };
  context.window = context; context.parent = context;
  vm.createContext(context);
  if (conditional) vm.runInContext(fs.readFileSync(path.join(root,'frame/shared/cond.js'),'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root,'frame/hv/hv.js'),'utf8'), context);
  return context;
}
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  await new Promise(resolve => otherOrigin.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const page = load(base,true);
    check((await page.fetch('/api/airplay/state')).status === 403); // Reproduce the old default.
    const state = await page.HVJson('/api/airplay/state'); check(state.playing && state.title === '测试歌曲');
    state.title = 'changed by caller';
    const unchanged = await page.HVJson('/api/airplay/state');
    check(unchanged.title === '测试歌曲' && unchanged !== state); check(requests.at(-1).etag === '"state-1"');
    await page.HV.post('/api/airplay/control',{action:'pause'});
    check((await page.HVJson('/api/airplay/state')).playing === false);
    check((await page.HVJson('/api/frame/netease/status')).ok);
    const canceled = new AbortController(); canceled.abort();
    await assert.rejects(page.HVJson('/api/airplay/state',canceled.signal), e => e.name === 'AbortError'); checks++;
    // Cookies are not port-scoped, but credentials:same-origin must still
    // withhold them from a different port on the same host.
    await assert.rejects(page.HVJson('http://127.0.0.1:'+otherOrigin.address().port+'/api/airplay/state'), e => e.status === 403); checks++;
    check(!requests.at(-1).cookie);
    const fallback = load(base,false);
    check((await fallback.HVJson('/api/airplay/state')).playing === false);
    await fallback.HV.post('/api/airplay/control',{action:'pause'}); check(requests.at(-1).cookie === cookie);
    console.log(JSON.stringify({ok:true,checks,scope:'Authenticated HTTP fixture with Chromium 66 credential-default emulation; no real device or phone'}));
  } finally {
    server.closeAllConnections(); otherOrigin.closeAllConnections();
    await Promise.all([server,otherOrigin].map(s => new Promise(resolve => s.close(resolve))));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
