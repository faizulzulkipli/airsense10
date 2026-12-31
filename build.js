// Build step (Render / Cloudflare / Netlify): menulis config.js, memuat turun pustaka JS ke public/vendor
// (supaya tiada skrip dimuat daripada CDN semasa app berjalan), dan memasang Content-Security-Policy.
// Kunci "anon" memang direka untuk umum (dilindungi oleh RLS), tetapi kunci service_role TIDAK BOLEH digunakan di sini.
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const url = (process.env.SUPABASE_URL || '').trim();
const key = (process.env.SUPABASE_ANON_KEY || '').trim();

if (!url || !key) {
  console.warn('SUPABASE_URL / SUPABASE_ANON_KEY tidak ditetapkan. Aplikasi akan minta nilai ini di skrin pertama.');
} else {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url)) { console.error('SUPABASE_URL tidak sah: ' + url); process.exit(1); }
  try {
    const role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role;
    if (role === 'service_role') { console.error('BERHENTI: ini kunci service_role. Guna kunci anon/publishable sahaja.'); process.exit(1); }
  } catch (e) { /* kunci format baharu (sb_publishable_...) bukan JWT, itu OK */ }
  if (/^sb_secret_/.test(key)) { console.error('BERHENTI: ini kunci secret. Guna kunci anon/publishable sahaja.'); process.exit(1); }
}
const pub = path.join(__dirname, 'public');
const out = 'window.APP_CONFIG = ' + JSON.stringify({ SUPABASE_URL: url.replace(/\/$/, ''), SUPABASE_ANON_KEY: key }) + ';\n';
fs.writeFileSync(path.join(pub, 'config.js'), out);
console.log('public/config.js ditulis (' + (url ? 'Supabase ditetapkan' : 'kosong') + ').');

// Versi tepat (tidak terapung). Fail pada npm tidak boleh diubah selepas diterbitkan.
const BASE = process.env.VENDOR_BASE || 'https://cdn.jsdelivr.net/npm/';
const VENDOR = [
  { file: 'vendor/supabase.js', src: '@supabase/supabase-js@2.45.4/dist/umd/supabase.js' },
  { file: 'vendor/chart.js', src: 'chart.js@4.4.1/dist/chart.umd.min.js' },
];

async function main() {
  fs.mkdirSync(path.join(pub, 'vendor'), { recursive: true });
  for (const v of VENDOR) {
    const dest = path.join(pub, v.file);
    let res;
    try { res = await fetch(BASE + v.src, { signal: AbortSignal.timeout(60000) }); } catch (e) { console.error('BERHENTI: gagal memuat turun ' + v.src + ': ' + e.message); process.exit(1); }
    if (!res.ok) { console.error('BERHENTI: ' + v.src + ' dijawab ' + res.status); process.exit(1); }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 20000) { console.error('BERHENTI: ' + v.src + ' terlalu kecil (' + buf.length + ' bait), mungkin bukan pustaka sebenar.'); process.exit(1); }
    fs.writeFileSync(dest, buf);
    console.log(v.file + ' (' + buf.length + ' bait) sha384-' + crypto.createHash('sha384').update(buf).digest('base64'));
  }

  // Content-Security-Policy dalam <meta>: skrip hanya daripada laman ini + satu skrip inline yang dikunci dengan hash.
  const htmlPath = path.join(pub, 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/g, '');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (inline.length !== 1) { console.error('BERHENTI: dijangka tepat satu skrip inline, jumpa ' + inline.length); process.exit(1); }
  const hash = crypto.createHash('sha256').update(inline[0][1]).digest('base64');
  const connect = url ? new URL(url).origin : 'https://*.supabase.co https://*.supabase.in';
  const csp = ["default-src 'none'", "script-src 'self' 'sha256-" + hash + "'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data:", "connect-src 'self' " + connect,
    "base-uri 'none'", "form-action 'self'", "object-src 'none'"].join('; ');
  const meta = '<meta http-equiv="Content-Security-Policy" content="' + csp + '">\n';
  if (!html.includes('<script src="vendor/')) { console.error('BERHENTI: index.html tiada rujukan vendor/'); process.exit(1); }
  html = html.replace('<script src="vendor/supabase.js">', meta + '<script src="vendor/supabase.js">');
  fs.writeFileSync(htmlPath, html);
  console.log('Content-Security-Policy dipasang (skrip inline sha256-' + hash.slice(0, 12) + '...).');
}
main();
