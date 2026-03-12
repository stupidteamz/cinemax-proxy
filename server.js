const http = require('http');
const https = require('https');
const url = require('url');

const API_URL = 'https://thai-admin-animeapp-api.vercel.app/api/parse';
const API_KEY = 'd355faba967a5483694a532dd3bc27e1afe673ac99f9e380';
const PORT = process.env.PORT || 3000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

function fetchUrl(targetUrl, headers={}) {
  return new Promise((resolve, reject) => {
    const mod = targetUrl.startsWith('https') ? https : http;
    const req = mod.get(targetUrl, { headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function postUrl(targetUrl, body, headers={}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers },
    };
    const mod = targetUrl.startsWith('https') ? https : http;
    const req = mod.request(options, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('timeout')); });
    req.write(body);
    req.end();
  });
}

const server = http.createServer(async (req, res) => {
  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  const parsed = url.parse(req.url, true);
  const params = parsed.query;

  // proxy m3u8 or .ts segments
  const target = params.stream || params.proxy;
  if (target) {
    try {
      const referer = params.referer ? decodeURIComponent(params.referer) : 'https://moji.team-indy.net/';
      const result = await fetchUrl(decodeURIComponent(target), {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': referer,
        'Origin': new URL(referer).origin,
      });
      const ct = result.headers['content-type'] || 'application/octet-stream';
      res.writeHead(result.status, { ...CORS, 'Content-Type': ct });
      res.end(result.body);
    } catch(e) {
      res.writeHead(502, CORS);
      res.end('proxy error: ' + e.message);
    }
    return;
  }

  // extract m3u8 from embed page
  if (params.extract) {
    try {
      const embedUrl = decodeURIComponent(params.extract);
      const result = await fetchUrl(embedUrl, {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://anime-good.com/',
      });
      const html = result.body.toString();
      const m3u8 = (html.match(/https?:[^"' \n]+\.m3u8[^"' \n]*/) || [])[0] || '';
      const mp4  = (html.match(/https?:[^"' \n]+\.mp4[^"' \n]*/) || [])[0] || '';
      res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ found: m3u8 || mp4, referer: embedUrl }));
    } catch(e) {
      res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ found: '' }));
    }
    return;
  }

  // reverse proxy to upstream API
  if (req.method === 'POST') {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      try {
        const body = Buffer.concat(chunks).toString();
        const result = await postUrl(API_URL, body, { 'X-API-Key': API_KEY });
        const ct = result.headers['content-type'] || 'application/json';
        res.writeHead(result.status, { ...CORS, 'Content-Type': ct });
        res.end(result.body);
      } catch(e) {
        res.writeHead(502, { ...CORS, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  res.writeHead(200, CORS);
  res.end('OK');
});

server.listen(PORT, () => console.log('Proxy running on port', PORT));
