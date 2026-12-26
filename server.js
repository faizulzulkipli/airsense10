const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

function readSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const key = (process.env.SUPABASE_ANON_KEY || '').trim();

  if (!url || !key) {
    return { SUPABASE_URL: '', SUPABASE_ANON_KEY: '' };
  }

  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url)) {
    console.warn('Warning: SUPABASE_URL does not match expected https://<project>.supabase.(co|in) format; falling back to empty config.');
    return { SUPABASE_URL: '', SUPABASE_ANON_KEY: '' };
  }

  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (payload.role === 'service_role') {
      console.error('Refusing to expose service_role key to client. Use anon/publishable key only.');
      return { SUPABASE_URL: '', SUPABASE_ANON_KEY: '' };
    }
  } catch {
    // Non-JWT keys (e.g. sb_publishable_...) are valid.
  }

  if (/^sb_secret_/.test(key)) {
    console.error('Refusing to expose sb_secret_ key to client. Use anon/publishable key only.');
    return { SUPABASE_URL: '', SUPABASE_ANON_KEY: '' };
  }

  return { SUPABASE_URL: url, SUPABASE_ANON_KEY: key };
}

function sendVendorFile(res, candidates, label) {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      res.type('application/javascript');
      return res.sendFile(candidate);
    }
  }
  console.error(`Missing vendor script for ${label}`);
  return res.status(404).type('text/plain').send(`${label} not found`);
}

// Security headers adapted from render.yaml (omitting X-Frame-Options/frame-ancestors so iframe preview works).
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  next();
});

// Serve dynamic runtime config from environment variables (or empty so the setup UI opens).
app.get('/config.js', (req, res) => {
  const cfg = readSupabaseConfig();
  res.type('application/javascript');
  res.setHeader('Cache-Control', 'no-store');
  res.send(`window.APP_CONFIG = ${JSON.stringify(cfg)};\n`);
});

// Serve self-hosted vendor scripts from node_modules (falling back to public/vendor if built with build.js).
app.get('/vendor/supabase.js', (req, res) => {
  sendVendorFile(
    res,
    [
      path.join(__dirname, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js'),
      path.join(PUBLIC_DIR, 'vendor', 'supabase.js'),
    ],
    'vendor/supabase.js'
  );
});

app.get('/vendor/chart.js', (req, res) => {
  sendVendorFile(
    res,
    [
      path.join(__dirname, 'node_modules', 'chart.js', 'dist', 'chart.umd.min.js'),
      path.join(__dirname, 'node_modules', 'chart.js', 'dist', 'chart.umd.js'),
      path.join(PUBLIC_DIR, 'vendor', 'chart.js'),
    ],
    'vendor/chart.js'
  );
});

app.use(express.static(PUBLIC_DIR));

app.use((req, res, next) => {
  if (req.method === 'GET' && !path.extname(req.path)) {
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  }
  next();
});

app.listen(PORT, HOST, () => {
  console.log(`CPAP Data Manager running at http://${HOST}:${PORT}`);
});
