/* MFZ CPAP Data Manager — Unified 6-Page Clinical & Audit Report Engine (Web + A4 Print)
 * Zero external dependencies. Never fabricates values; missing metrics render as "—".
 */
(function (root) {
  'use strict';

  const LEAK_REF = 24;
  const AHI_REF = 5;
  const USE_REF_H = 4;
  const USE_REF_MIN = 240;
  const EM = '—';

  const isN = x => typeof x === 'number' && Number.isFinite(x);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (x, d = 1) => isN(x) ? Number(x).toFixed(d) : EM;
  const hm = min => {
    if (!isN(min)) return EM;
    const t = Math.round(min);
    if (t <= 0) return '0h 00m';
    return `${Math.floor(t / 60)}h ${pad(t % 60)}m`;
  };
  const hms = sec => {
    if (!isN(sec)) return EM;
    const s = Math.max(0, Math.round(sec));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}h ${pad(m)}m ${pad(r)}s` : `${m}m ${pad(r)}s`;
  };
  const clockFromMin = m => {
    const x = (((720 + Math.round(m)) % 1440) + 1440) % 1440;
    return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
  };
  const t12 = iso => {
    if (!iso || String(iso).length < 16) return EM;
    const s = String(iso);
    let h = parseInt(s.slice(11, 13), 10);
    const mi = s.slice(14, 16);
    if (!Number.isFinite(h)) return EM;
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${mi} ${ap}`;
  };
  const fShort = ds => {
    if (!ds || !/^\d{4}-\d{2}-\d{2}/.test(ds)) return ds || EM;
    const d = new Date(ds.slice(0, 10) + 'T12:00:00Z');
    return isNaN(d.getTime()) ? ds : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  };
  const fMD = ds => {
    if (!ds || !/^\d{4}-\d{2}-\d{2}/.test(ds)) return ds || EM;
    const d = new Date(ds.slice(0, 10) + 'T12:00:00Z');
    return isNaN(d.getTime()) ? ds : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  const fIsoDate = () => new Date().toISOString().slice(0, 10);
  const ageAt = (dob, ds) => {
    if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return null;
    const ref = ds && /^\d{4}-\d{2}-\d{2}/.test(ds) ? ds.slice(0, 10) : fIsoDate();
    const a = new Date(dob.slice(0, 10) + 'T12:00:00Z');
    const b = new Date(ref + 'T12:00:00Z');
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return null;
    let y = b.getUTCFullYear() - a.getUTCFullYear();
    if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) y--;
    return y >= 0 && y < 130 ? y : null;
  };
  const meanOf = arr => {
    const v = arr.filter(isN);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const medianOf = arr => {
    const v = arr.filter(isN).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  const maxOf = arr => {
    const v = arr.filter(isN);
    return v.length ? Math.max(...v) : null;
  };
  const pct = (a, b, d = 0) => b > 0 ? `${((a / b) * 100).toFixed(d)}%` : EM;
  const wmean = (rows, fn) => {
    let t = 0, s = 0;
    for (const r of rows) {
      const v = fn(r);
      if (isN(r.usage_minutes) && r.usage_minutes > 0 && isN(v)) {
        t += r.usage_minutes;
        s += v * r.usage_minutes;
      }
    }
    return t ? s / t : null;
  };
  const sv = (r, k, f) => {
    const v = r && r.stats && r.stats[k] ? r.stats[k][f] : null;
    return isN(v) ? v : null;
  };
  const pick = (r, k, f, fb) => {
    const s = sv(r, k, f);
    if (s !== null) return s;
    const v = fb && r ? r[fb] : null;
    return isN(v) ? v : null;
  };

  function eventKind(t) {
    const s = String(t || '').toLowerCase();
    if (s === 'oa' || s.includes('obstructive')) return 'OA';
    if (s === 'ca' || s.includes('central')) return 'CA';
    if (s === 'h' || s.includes('hypopnea')) return 'H';
    if (s === 'ua' || s.includes('unclassified') || s.includes('unknown') || s === 'apnea') return 'UA';
    if (s === 'rera' || s.includes('rera') || s.includes('arousal')) return 'RERA';
    if (s === 'csr' || s.includes('cheyne') || s.includes('csr')) return 'CSR';
    return null;
  }

  // ---------- Device settings translation (never guess unknown codes) ----------
  const MODE_N = { 0: 'CPAP', 1: 'APAP (AutoSet)' };
  const EPR_T = { 0: 'Ramp Only', 1: 'Full Time' };
  const MASK_N = { 0: 'Nasal pillows', 1: 'Full face', 2: 'Nasal' };

  function extractSettingsMap(s, p) {
    const m = {};
    if (s && typeof s === 'object') {
      const has = k => s[k] !== undefined && s[k] !== null && s[k] !== '';
      const mode = s['Mode'] ?? s.mode;
      if (mode !== undefined && mode !== null && mode !== '') {
        m.mode = typeof mode === 'number' ? (MODE_N[mode] || `Mode ${mode}`) : String(mode);
      }
      if (mode === 0 && has('S.C.Press')) {
        m.pressureRange = `${s['S.C.Press']} cmH₂O`;
      } else if (has('S.A.MinPress') && has('S.A.MaxPress')) {
        m.pressureRange = `${s['S.A.MinPress']} – ${s['S.A.MaxPress']} cmH₂O`;
        m.minPress = Number(s['S.A.MinPress']);
        m.maxPress = Number(s['S.A.MaxPress']);
      } else if (has('S.AFH.MinPress') && has('S.AFH.MaxPress')) {
        m.pressureRange = `${s['S.AFH.MinPress']} – ${s['S.AFH.MaxPress']} cmH₂O`;
        m.minPress = Number(s['S.AFH.MinPress']);
        m.maxPress = Number(s['S.AFH.MaxPress']);
      } else if (has('pressure_range')) {
        m.pressureRange = String(s.pressure_range);
      } else if (has('min_pressure') && has('max_pressure')) {
        m.pressureRange = `${s.min_pressure} – ${s.max_pressure} cmH₂O`;
        m.minPress = Number(s.min_pressure);
        m.maxPress = Number(s.max_pressure);
      } else if (has('set_pressure')) {
        m.pressureRange = `${s.set_pressure} cmH₂O`;
        m.minPress = Number(s.set_pressure);
      }
      const sp = (mode !== 0 && has('S.A.StartPress')) ? s['S.A.StartPress'] : (has('S.C.StartPress') ? s['S.C.StartPress'] : s.start_pressure);
      if (sp !== undefined && sp !== null && sp !== '') m.startPressure = isN(Number(sp)) ? `${sp} cmH₂O` : String(sp);
      if (has('S.RampEnable') || has('S.RampTime')) {
        m.ramp = s['S.RampEnable'] === 0 ? 'Off' : (has('S.RampTime') ? `${s['S.RampTime']} min` : 'On');
      } else if (has('ramp')) {
        m.ramp = String(s.ramp);
      }
      if (has('S.EPR.EPREnable') || has('S.EPR.Level')) {
        const off = s['S.EPR.EPREnable'] === 0 || s['S.EPR.Level'] === 0;
        if (off) m.epr = 'Off';
        else {
          const typ = has('S.EPR.EPRType') ? (EPR_T[s['S.EPR.EPRType']] || `Type ${s['S.EPR.EPRType']}`) : '';
          m.epr = `${typ ? typ + ', ' : ''}Level ${s['S.EPR.Level']}`;
        }
      } else if (has('epr')) {
        m.epr = String(s.epr);
      }
      if (has('S.HumEnable') || has('S.HumLevel')) {
        m.humidifier = s['S.HumEnable'] === 0 ? 'Off' : `Level ${s['S.HumLevel'] ?? ''}${has('S.ClimateControl') ? (s['S.ClimateControl'] === 0 ? ' (Manual)' : ' (Auto)') : ''}`.trim();
      } else if (has('humidifier')) {
        m.humidifier = String(s.humidifier);
      }
      if (has('S.Mask')) {
        m.mask = MASK_N[s['S.Mask']] || `code ${s['S.Mask']}`;
        m.maskSource = `machine setting (code ${s['S.Mask']})`;
      } else if (has('mask_type')) {
        m.mask = String(s.mask_type);
        m.maskSource = 'imported record';
      }
      if (has('tube_type')) m.tube = String(s.tube_type);
    }
    if (p) {
      if (p.mask_type) {
        m.maskMachine = m.mask || null;
        m.mask = p.mask_type;
        m.maskSource = m.maskMachine && m.maskMachine !== p.mask_type
          ? `patient profile (machine: ${m.maskMachine})`
          : 'patient profile';
      }
      if (p.tube_type) m.tube = p.tube_type;
    }
    return m;
  }

  function detectSettingsChanges(rows, p) {
    const labels = [
      ['mode', 'Mode'],
      ['pressureRange', 'Pressure'],
      ['startPressure', 'Start Pressure'],
      ['ramp', 'Ramp'],
      ['epr', 'EPR'],
      ['humidifier', 'Humidifier'],
      ['mask', 'Mask Type'],
      ['tube', 'Tube'],
    ];
    const out = [];
    let prev = null;
    for (const r of rows) {
      if (!r.settings) continue;
      const cur = extractSettingsMap(r.settings, null);
      if (prev) {
        const diffs = [];
        for (const [k, label] of labels) {
          if (prev[k] !== undefined && cur[k] !== undefined && prev[k] !== cur[k]) {
            diffs.push(`${label}: ${prev[k]} → ${cur[k]}`);
          }
        }
        if (diffs.length) out.push({ date: r.session_date, text: diffs.join(' · ') });
      }
      prev = cur;
    }
    return out;
  }

  // ---------- Unified Report CSS (Light MFZ Theme + A4 Portrait Print) ----------
  const MFZ_REPORT_CSS = `
.mfz-rep{
  --m-bg:#f8fafc;--m-card:#ffffff;--m-ink:#0f172a;--m-muted:#475569;--m-subtle:#64748b;--m-line:#cbd5e1;--m-line-soft:#e2e8f0;
  --m-teal:#0f766e;--m-teal-bg:#f0fdfa;--m-red:#dc2626;--m-red-bg:#fef2f2;--m-amber:#d97706;--m-amber-bg:#fffbeb;--m-green:#15803d;--m-green-bg:#f0fdf4;--m-slate:#1e293b;
  color:var(--m-ink);background:var(--m-bg);font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  -webkit-print-color-adjust:exact;print-color-adjust:exact;
}
.mfz-rep *{box-sizing:border-box}
.mfz-rep .mfz-num{font-variant-numeric:tabular-nums;white-space:nowrap}
.mfz-page{
  background:var(--m-card);color:var(--m-ink);border:1px solid var(--m-line);border-radius:10px;
  padding:20px 24px 18px;margin:0 auto 18px;max-width:980px;display:flex;flex-direction:column;gap:12px;
  box-shadow:0 1px 2px rgba(15,23,42,.04);
}
.mfz-rhead{
  border-bottom:2px solid var(--m-slate);padding-bottom:8px;display:flex;flex-direction:column;gap:5px;
}
.mfz-rhead-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.mfz-brand{display:inline-flex;align-items:center;gap:8px}
.mfz-badge{
  display:inline-flex;align-items:center;justify-content:center;padding:2px 8px;border-radius:5px;
  background:var(--m-teal);color:#fff;font-weight:800;font-size:11px;letter-spacing:.12em;
}
.mfz-brand-name{font-weight:700;font-size:14px;color:var(--m-ink)}
.mfz-page-tag{font:600 10.5px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--m-teal)}
.mfz-meta-grid{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px 12px;
  padding-top:5px;border-top:1px solid var(--m-line-soft);font-size:11px;line-height:1.35;
}
.mfz-meta-item{display:flex;flex-direction:column;min-width:0}
.mfz-meta-k{font:600 9px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.07em;text-transform:uppercase;color:var(--m-subtle)}
.mfz-meta-v{color:var(--m-ink);font-weight:600;overflow-wrap:anywhere}
.mfz-sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-bottom:1px solid var(--m-line);padding-bottom:5px;margin:2px 0 4px;flex-wrap:wrap}
.mfz-sec-h h2{margin:0;font-size:16px;font-weight:700;color:var(--m-ink);letter-spacing:-.01em}
.mfz-sec-h h3{margin:0;font-size:13px;font-weight:700;color:var(--m-ink)}
.mfz-cap{font:600 10px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.07em;text-transform:uppercase;color:var(--m-subtle)}
.mfz-kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
@media(max-width:720px){.mfz-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.mfz-kpi{
  background:var(--m-bg);border:1px solid var(--m-line-soft);border-top:3px solid var(--m-teal);
  border-radius:7px;padding:8px 10px;break-inside:avoid;page-break-inside:avoid;min-width:0;
}
.mfz-kpi.alert{border-top-color:var(--m-red);background:var(--m-red-bg)}
.mfz-kpi.watch{border-top-color:var(--m-amber);background:var(--m-amber-bg)}
.mfz-kpi.ok{border-top-color:var(--m-green)}
.mfz-kpi-l{font:600 9.5px/1.25 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.05em;text-transform:uppercase;color:var(--m-muted)}
.mfz-kpi-v{font-size:18px;font-weight:700;line-height:1.25;margin:3px 0 2px;color:var(--m-ink);font-variant-numeric:tabular-nums}
.mfz-kpi-v small{font-size:11px;font-weight:600;color:var(--m-muted)}
.mfz-kpi-s{font-size:10.5px;color:var(--m-muted);line-height:1.3;font-variant-numeric:tabular-nums}
.mfz-card{
  background:var(--m-card);border:1px solid var(--m-line-soft);border-radius:7px;padding:10px 12px;
  break-inside:avoid;page-break-inside:avoid;
}
.mfz-card-muted{background:var(--m-bg)}
.mfz-set-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px 14px;margin-top:6px}
@media(max-width:720px){.mfz-set-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.mfz-set-item{display:flex;flex-direction:column;border-bottom:1px solid var(--m-line-soft);padding-bottom:4px;font-size:11.5px}
.mfz-changelog{margin:8px 0 0;padding-left:16px;font-size:11.5px;color:var(--m-muted)}
.mfz-changelog li{margin:2px 0}
.mfz-chart-stack{display:flex;flex-direction:column;gap:9px}
.mfz-chart-panel{
  border:1px solid var(--m-line-soft);border-radius:7px;padding:8px 10px 6px;background:var(--m-card);
  break-inside:avoid;page-break-inside:avoid;
}
.mfz-chart-hd{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:4px}
.mfz-chart-hd b{font-size:12px;color:var(--m-ink)}
.mfz-legend{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:10.5px;color:var(--m-muted)}
.mfz-sw{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:3px;vertical-align:-1px}
.mfz-dash{display:inline-block;width:14px;border-top:1.5px dashed #334155;margin-right:3px;vertical-align:3px}
.mfz-tbl-wrap{overflow-x:auto}
.mfz-tbl{width:100%;border-collapse:collapse;font-size:11.5px;font-variant-numeric:tabular-nums}
.mfz-tbl thead{display:table-header-group}
.mfz-tbl th{
  background:var(--m-bg);color:var(--m-muted);font:700 9.5px/1.25 ui-monospace,Menlo,Consolas,monospace;
  letter-spacing:.05em;text-transform:uppercase;text-align:left;padding:6px 7px;
  border-top:1px solid var(--m-line);border-bottom:1.5px solid var(--m-slate);white-space:nowrap;
}
.mfz-tbl td{padding:5px 7px;border-bottom:1px solid var(--m-line-soft);vertical-align:middle;white-space:nowrap;color:var(--m-ink)}
.mfz-tbl th.num,.mfz-tbl td.num{text-align:right;font-variant-numeric:tabular-nums}
.mfz-tbl tbody tr{break-inside:avoid;page-break-inside:avoid}
.mfz-tbl tr.mfz-row-alert{background:#fef2f2}
.mfz-tbl tr.mfz-row-watch{background:#fffbeb}
.mfz-tbl tr.mfz-row-none{color:var(--m-subtle);background:#f8fafc}
.mfz-tbl tr.mfz-row-total td{font-weight:700;border-top:1.5px solid var(--m-line);background:var(--m-bg)}
.mfz-tbl-audit th,.mfz-tbl-audit td{padding:4px 6px;font-size:10.5px}
.mfz-flag-list{display:flex;flex-direction:column;gap:8px}
.mfz-flag-item{
  display:grid;grid-template-columns:72px 1fr;gap:10px;align-items:start;
  border:1px solid var(--m-line-soft);border-left:4px solid var(--m-teal);border-radius:6px;padding:8px 10px;
  background:var(--m-card);break-inside:avoid;page-break-inside:avoid;
}
.mfz-flag-item.is-watch{border-left-color:var(--m-amber);background:var(--m-amber-bg)}
.mfz-flag-item.is-alert{border-left-color:var(--m-red);background:var(--m-red-bg)}
.mfz-pill{
  display:inline-flex;align-items:center;justify-content:center;padding:2px 6px;border-radius:4px;
  font:700 9.5px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.05em;text-transform:uppercase;white-space:nowrap;
  background:#e2e8f0;color:#1e293b;border:1px solid transparent;
}
.mfz-pill.watch{background:#fef3c7;color:#92400e;border-color:#f59e0b}
.mfz-pill.alert{background:#fee2e2;color:#991b1b;border-color:#ef4444}
.mfz-pill.ok{background:#dcfce7;color:#166534;border-color:#86efac}
.mfz-pill.note{background:#f0fdfa;color:#115e59;border-color:#5eead4}
.mfz-pill.none{background:#f1f5f9;color:#475569;border-color:#cbd5e1}
.mfz-qbox{
  border:1px solid var(--m-teal);background:var(--m-teal-bg);border-radius:7px;padding:10px 14px;
  break-inside:avoid;page-break-inside:avoid;
}
.mfz-qbox h3{margin:0 0 6px;font-size:12.5px;color:var(--m-teal);text-transform:uppercase;letter-spacing:.06em}
.mfz-qbox ol{margin:0;padding-left:18px;font-size:12px;color:var(--m-ink)}
.mfz-qbox li{margin:4px 0}
.mfz-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media(max-width:720px){.mfz-two{grid-template-columns:1fr}}
.mfz-bar-track{display:inline-block;width:72px;height:6px;background:#e2e8f0;border-radius:3px;vertical-align:middle;margin-right:6px;overflow:hidden}
.mfz-bar-fill{display:block;height:100%;background:var(--m-teal)}
.mfz-night-hd{
  display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;
  background:var(--m-bg);border:1px solid var(--m-line-soft);border-radius:7px;padding:9px 12px;
}
.mfz-night-metrics{display:flex;gap:14px;flex-wrap:wrap;align-items:center}
.mfz-nm{display:flex;flex-direction:column}
.mfz-nm b{font-size:13.5px;font-variant-numeric:tabular-nums;color:var(--m-ink)}
.mfz-ts-wrap{display:flex;flex-direction:column;gap:6px}
.mfz-ts-stats{display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:var(--m-muted);margin-top:3px;font-variant-numeric:tabular-nums}
.mfz-ts-stats b{color:var(--m-ink)}
.mfz-hm-wrap{border:1px solid var(--m-line-soft);border-radius:7px;padding:12px;background:var(--m-card);break-inside:avoid;page-break-inside:avoid}
.mfz-hm-row{display:flex;align-items:center;gap:8px;margin:4px 0}
.mfz-hm-lbl{width:38px;flex:none;font:700 10px/1 ui-monospace,Menlo,Consolas,monospace;color:var(--m-muted)}
.mfz-hm-grid{display:grid;grid-template-columns:repeat(31,minmax(0,1fr));gap:2.5px;flex:1}
.mfz-hm-hd span{font:600 9px/1 ui-monospace,Menlo,Consolas,monospace;color:var(--m-subtle);text-align:center}
.mfz-hm-cell{
  aspect-ratio:1;border-radius:2px;border:1px solid #cbd5e1;display:block;position:relative;
}
.mfz-hm-empty{aspect-ratio:1;display:block}
.mfz-hm-0{background:#f1f5f9;border-color:#cbd5e1}
.mfz-hm-1{background:#bbf7d0;border-color:#4ade80}
.mfz-hm-2{background:#fde68a;border-color:#d97706;background-image:repeating-linear-gradient(45deg,transparent,transparent 3px,rgba(146,64,14,.22) 3px,rgba(146,64,14,.22) 4px)}
.mfz-hm-3{background:#fdba74;border-color:#c2410c;background-image:repeating-linear-gradient(-45deg,transparent,transparent 2.5px,rgba(124,45,18,.38) 2.5px,rgba(124,45,18,.38) 4px)}
.mfz-hm-4{background:#1e293b;border-color:#0f172a;background-image:repeating-linear-gradient(45deg,rgba(220,38,38,.45),rgba(220,38,38,.45) 2px,transparent 2px,transparent 4px)}
.mfz-hm-legend{display:flex;gap:14px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid var(--m-line-soft);font-size:11px;color:var(--m-ink)}
.mfz-hm-legitem{display:inline-flex;align-items:center;gap:6px;font-variant-numeric:tabular-nums}
.mfz-hm-legitem .mfz-hm-cell{width:13px;height:13px;flex:none}
.mfz-sort-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px}
.mfz-sort-btn{
  background:var(--m-teal-bg);color:var(--m-teal);border:1px solid var(--m-teal);border-radius:6px;
  padding:4px 10px;font:700 10.5px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.05em;cursor:pointer;
}
.mfz-sort-btn:hover{background:#ccfbf1}
.mfz-anom{
  border:1px solid #f59e0b;background:#fffbeb;border-radius:7px;padding:8px 12px;font-size:11.5px;color:#78350f;
  break-inside:avoid;page-break-inside:avoid;
}
.mfz-anom b{color:#92400e}
.mfz-anom ul{margin:4px 0 0;padding-left:16px}
.mfz-note{font-size:10.5px;color:var(--m-subtle);margin:0;line-height:1.4}
.mfz-rfoot{
  margin-top:auto;padding-top:7px;border-top:1px solid var(--m-line-soft);
  display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;
  font-size:9.5px;color:var(--m-subtle);line-height:1.35;
}
@media(max-width:720px){.mfz-meta-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@page{size:A4 portrait;margin:12mm}
@media print{
  html,body{display:block !important;height:auto !important;min-height:0 !important;overflow:visible !important;background:#fff !important;color:#0f172a !important;margin:0 !important;padding:0 !important}
  #app{display:block !important}
  .noprint,.mfz-noprint,.mfz-sort-btn{display:none !important}
  .mfz-rep{display:block !important;background:#fff !important;font-size:11px}
  .mfz-page{
    display:block !important;border:0 !important;border-radius:0 !important;box-shadow:none !important;
    padding:0 !important;margin:0 !important;max-width:none !important;min-height:0 !important;
    break-after:page;page-break-after:always;
  }
  .mfz-page > *{margin-bottom:8px}
  .mfz-page > *:last-child{margin-bottom:0}
  .mfz-page:last-child,.mfz-page.mfz-page-flow{break-after:auto;page-break-after:auto}
  .mfz-tbl-wrap{overflow:visible !important}
  .mfz-tbl thead{display:table-header-group}
  .mfz-tbl tbody tr{break-inside:avoid;page-break-inside:avoid}
  .mfz-kpi,.mfz-card,.mfz-chart-panel,.mfz-flag-item,.mfz-qbox,.mfz-hm-wrap,.mfz-anom,.mfz-night-hd{break-inside:avoid;page-break-inside:avoid}
  .mfz-meta-grid{grid-template-columns:repeat(4,minmax(0,1fr));font-size:9.8px}
  .mfz-kpi-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
  .mfz-kpi-v{font-size:15.5px}
  .mfz-chart-stack{display:block !important}
  .mfz-chart-stack > .mfz-chart-panel{margin-bottom:8px}
  .mfz-ts-wrap{display:block !important}
  .mfz-ts-wrap > .mfz-chart-panel{margin-bottom:6px}
  .mfz-tbl-audit th,.mfz-tbl-audit td{padding:3.2px 5px;font-size:9.6px}
}
`;

  // ---------- Anomaly Detection ----------
  function detectAnomalies(rows, patient) {
    const issues = [];
    if (!rows || !rows.length) return issues;
    const seen = new Set();
    let dupCount = 0, zeroCount = 0, ahiMismatch = 0, missingLk95 = 0, missingPress = 0, missingEvents = 0, negValues = 0, suspiciousLeak = 0;

    for (const r of rows) {
      if (!r.session_date) { issues.push('One or more records are missing a valid session date.'); continue; }
      if (seen.has(r.session_date)) dupCount++;
      seen.add(r.session_date);
      const u = r.usage_minutes;
      if (!isN(u) || u <= 0) { zeroCount++; continue; }
      if (isN(r.ahi) && isN(r.ai) && isN(r.hi) && Math.abs(r.ahi - (r.ai + r.hi)) > 0.25) ahiMismatch++;
      const l95 = pick(r, 'lk', 'p95', 'leak_95');
      if (!isN(l95)) missingLk95++;
      const pm = pick(r, 'mp', 'p50', 'press_50');
      if (!isN(pm)) missingPress++;
      if (!isN(r.oa_count) && !isN(r.ca_count) && !isN(r.h_count)) missingEvents++;
      if ((isN(r.ahi) && r.ahi < 0) || (isN(l95) && l95 < 0) || u < 0 || (isN(pm) && pm < 0)) negValues++;
      if (isN(l95) && l95 > 0 && l95 < 2.0) suspiciousLeak++;
    }
    const used = rows.filter(r => isN(r.usage_minutes) && r.usage_minutes > 0).length;
    if (dupCount) issues.push(`${dupCount} duplicate session date(s) detected.`);
    if (zeroCount) issues.push(`${zeroCount} zero-usage / unrecorded night(s) included in date span.`);
    if (ahiMismatch) issues.push(`${ahiMismatch} night(s) have AHI differing from AI + HI by >0.25 (often due to rounding or device summary timing).`);
    if (missingLk95) issues.push(`${missingLk95} of ${used} used night(s) are missing Leak P95 (shown as —).`);
    if (missingPress) issues.push(`${missingPress} of ${used} used night(s) are missing Median Pressure (shown as —).`);
    if (missingEvents === used && used > 0) issues.push('No per-type event counts (OA/CA/H/UA/RERA) found in input — Event Distribution displays —.');
    else if (missingEvents > 0) issues.push(`${missingEvents} of ${used} used night(s) are missing per-type event counts.`);
    if (negValues) issues.push(`${negValues} night(s) contain negative numeric readings.`);
    if (suspiciousLeak > 0 && suspiciousLeak === used) issues.push('All Leak P95 values are below 2.0 L/min — verify whether source units are L/s instead of L/min.');
    if (!patient || (!patient.full_name && !patient.ic_or_ref && !patient.device_serial)) {
      issues.push('Patient identifier fields (name / ID / serial) are blank in input and rendered as —.');
    }
    return issues;
  }

  // ---------- Summarize helper (explicit Mean vs Median vs P95) ----------
  function computeSummary(rows) {
    const n = rows.length;
    const used = rows.filter(r => isN(r.usage_minutes) && r.usage_minutes > 0);
    const ge4 = used.filter(r => r.usage_minutes >= USE_REF_MIN).length;
    const lt4 = used.length - ge4;
    const unused = n - used.length;
    const totalMin = rows.reduce((s, r) => s + (isN(r.usage_minutes) && r.usage_minutes > 0 ? r.usage_minutes : 0), 0);

    const ahiVals = used.map(r => r.ahi).filter(isN);
    const aiVals = used.map(r => r.ai).filter(isN);
    const hiVals = used.map(r => r.hi).filter(isN);
    const lk50Vals = used.map(r => pick(r, 'lk', 'p50', 'leak_50')).filter(isN);
    const lk95Vals = used.map(r => pick(r, 'lk', 'p95', 'leak_95')).filter(isN);
    const lkMaxVals = used.map(r => pick(r, 'lk', 'max', 'leak_max')).filter(isN);
    const mp50Vals = used.map(r => pick(r, 'mp', 'p50', 'press_50')).filter(isN);
    const mp95Vals = used.map(r => pick(r, 'mp', 'p95', 'press_95')).filter(isN);
    const mpMaxVals = used.map(r => pick(r, 'mp', 'max', 'press_max')).filter(isN);
    const rrVals = used.map(r => sv(r, 'rr', 'avg') ?? r.resp_rate_50).filter(isN);

    const withEv = used.filter(r => isN(r.oa_count) || isN(r.ca_count) || isN(r.h_count) || isN(r.ua_count));
    const evHrs = withEv.reduce((s, r) => s + r.usage_minutes, 0) / 60;
    const sumField = k => withEv.some(r => isN(r[k])) ? withEv.reduce((s, r) => s + (isN(r[k]) ? r[k] : 0), 0) : null;
    const ev = withEv.length && evHrs > 0 ? {
      nights: withEv.length,
      hrs: evHrs,
      OA: sumField('oa_count'),
      CA: sumField('ca_count'),
      H: sumField('h_count'),
      UA: sumField('ua_count'),
      RERA: sumField('rera_count'),
    } : null;
    if (ev) {
      ev.total = (ev.OA || 0) + (ev.CA || 0) + (ev.H || 0) + (ev.UA || 0);
    }

    const withCsr = used.filter(r => isN(r.csr_minutes));
    const csrHrs = withCsr.reduce((s, r) => s + r.usage_minutes, 0) / 60;
    const csrMinTotal = withCsr.length ? withCsr.reduce((s, r) => s + r.csr_minutes, 0) : null;
    const csrPct = (withCsr.length && csrHrs > 0) ? (csrMinTotal / (csrHrs * 60)) * 100 : null;

    return {
      n, usedN: used.length, ge4, lt4, unused,
      usedPct: n ? (used.length / n) * 100 : null,
      ge4Pct: n ? (ge4 / n) * 100 : null,
      lt4Pct: n ? (lt4 / n) * 100 : null,
      totalMin,
      avgUsageAllMin: n ? totalMin / n : null,
      avgUsageUsedMin: used.length ? totalMin / used.length : null,
      medUsageUsedMin: medianOf(used.map(r => r.usage_minutes)),
      ahiAvg: wmean(used, r => r.ahi),
      ahiMed: medianOf(ahiVals),
      aiAvg: wmean(used, r => r.ai),
      hiAvg: wmean(used, r => r.hi),
      aiSimple: meanOf(aiVals),
      hiSimple: meanOf(hiVals),
      lk50Med: medianOf(lk50Vals),
      lk50Avg: wmean(used, r => pick(r, 'lk', 'p50', 'leak_50')),
      lk95Avg: wmean(used, r => pick(r, 'lk', 'p95', 'leak_95')),
      lkMax: maxOf(lkMaxVals),
      mp50Med: medianOf(mp50Vals),
      mp95Avg: wmean(used, r => pick(r, 'mp', 'p95', 'press_95')),
      mpMax: maxOf(mpMaxVals),
      rrAvg: meanOf(rrVals),
      ev,
      csrMinTotal,
      csrPct,
      hasCsr: withCsr.length > 0,
    };
  }

  // ---------- Running Header & Footer ----------
  function runningHeader(meta, pageLabel) {
    const item = (k, v) => `<div class="mfz-meta-item"><span class="mfz-meta-k">${esc(k)}</span><span class="mfz-meta-v">${esc(v || EM)}</span></div>`;
    return `<header class="mfz-rhead">
      <div class="mfz-rhead-top">
        <div class="mfz-brand"><span class="mfz-badge">MFZ</span><span class="mfz-brand-name">CPAP Data Manager</span></div>
        <span class="mfz-page-tag">${esc(pageLabel)}</span>
      </div>
      <div class="mfz-meta-grid">
        ${item('Patient Name', meta.name)}
        ${item('Patient ID', meta.id)}
        ${item('DOB / Age', meta.dobAge)}
        ${item('Device / Serial', meta.deviceSerial)}
        ${item('Date Range', meta.dateRange)}
        ${item('Mode / EPR / Mask / Tube', meta.configShort)}
        ${item('Generated Date', meta.generatedDate)}
      </div>
    </header>`;
  }

  function runningFooter(pageNum, totalLabel) {
    return `<footer class="mfz-rfoot">
      <span>Third-party SD-card display tool (not an official ResMed AirView document). Not a diagnosis; review all findings with a physician.</span>
      <span class="mfz-num">${esc(totalLabel ? `Page ${pageNum} · ${totalLabel}` : `Page ${pageNum}`)}</span>
    </footer>`;
  }

  // ---------- Crisp Vector SVG Charts (33-Night Strip) ----------
  function svgUsage33(rows) {
    const W = 740, H = 128, mL = 34, mR = 10, mT = 10, mB = 24;
    const pw = W - mL - mR, ph = H - mT - mB;
    const maxH = Math.max(8, Math.ceil(Math.max(4, ...rows.map(r => (r.usage_minutes || 0) / 60))));
    const Y = v => mT + ph - (clamp(v, 0, maxH) / maxH) * ph;
    const slot = pw / Math.max(rows.length, 1);
    const bw = Math.max(2, slot * 0.72);
    let g = '';
    const ticks = [0, 2, 4, 6, 8, 10, 12].filter(t => t <= maxH);
    ticks.forEach(t => {
      const y = Y(t);
      g += `<line x1="${mL}" x2="${W - mR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="0.8"/>`;
      g += `<text x="${mL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="#64748b">${t}h</text>`;
    });
    rows.forEach((r, i) => {
      const h = isN(r.usage_minutes) ? r.usage_minutes / 60 : 0;
      const cx = mL + slot * (i + 0.5);
      if (h > 0) {
        const y = Y(h);
        const col = h >= USE_REF_H ? '#15803d' : '#dc2626';
        g += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.8, Y(0) - y).toFixed(1)}" rx="1" fill="${col}"><title>${esc(r.session_date)}: ${hm(r.usage_minutes)}</title></rect>`;
      }
    });
    const yRef = Y(USE_REF_H);
    g += `<line x1="${mL}" x2="${W - mR}" y1="${yRef.toFixed(1)}" y2="${yRef.toFixed(1)}" stroke="#0f172a" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    g += `<text x="${W - mR}" y="${(yRef - 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="700" font-family="ui-monospace,monospace" fill="#0f172a">4.0h</text>`;
    const every = Math.max(1, Math.ceil(rows.length / 11));
    rows.forEach((r, i) => {
      if (i % every === 0 || i === rows.length - 1) {
        const cx = mL + slot * (i + 0.5);
        g += `<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#64748b">${esc((r.session_date || '').slice(5))}</text>`;
      }
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img" aria-label="Usage history per night">${g}</svg>`;
  }

  function svgLeak33(rows) {
    const W = 740, H = 128, mL = 34, mR = 10, mT = 10, mB = 24;
    const pw = W - mL - mR, ph = H - mT - mB;
    const lk95 = r => pick(r, 'lk', 'p95', 'leak_95');
    const lk50 = r => pick(r, 'lk', 'p50', 'leak_50');
    const mx = Math.max(40, Math.ceil(Math.max(0, ...rows.map(r => lk95(r) || 0), ...rows.map(r => lk50(r) || 0)) / 10) * 10);
    const Y = v => mT + ph - (clamp(v, 0, mx) / mx) * ph;
    const slot = pw / Math.max(rows.length, 1);
    const bw = Math.max(2, slot * 0.72);
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = (mx / 4) * i, y = Y(v);
      g += `<line x1="${mL}" x2="${W - mR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="0.8"/>`;
      g += `<text x="${mL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="#64748b">${Math.round(v)}</text>`;
    }
    rows.forEach((r, i) => {
      const v = lk95(r);
      const cx = mL + slot * (i + 0.5);
      if (isN(v) && v >= 0) {
        const y = Y(v);
        const col = v > LEAK_REF ? '#d97706' : '#0d9488';
        g += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.8, Y(0) - y).toFixed(1)}" rx="1" fill="${col}" fill-opacity="0.72"><title>${esc(r.session_date)}: P95 ${num(v, 1)} L/min, Med ${num(lk50(r), 1)} L/min</title></rect>`;
      }
    });
    let medPath = '', pen = false;
    rows.forEach((r, i) => {
      const v = lk50(r);
      if (!isN(v)) { pen = false; return; }
      const cx = mL + slot * (i + 0.5);
      medPath += `${pen ? 'L' : 'M'}${cx.toFixed(1)},${Y(v).toFixed(1)}`;
      pen = true;
    });
    if (medPath) g += `<path d="${medPath}" fill="none" stroke="#0f172a" stroke-width="1.6"/>`;
    const yRef = Y(LEAK_REF);
    g += `<line x1="${mL}" x2="${W - mR}" y1="${yRef.toFixed(1)}" y2="${yRef.toFixed(1)}" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    g += `<text x="${W - mR}" y="${(yRef - 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="700" font-family="ui-monospace,monospace" fill="#dc2626">24 L/min</text>`;
    const every = Math.max(1, Math.ceil(rows.length / 11));
    rows.forEach((r, i) => {
      if (i % every === 0 || i === rows.length - 1) {
        const cx = mL + slot * (i + 0.5);
        g += `<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#64748b">${esc((r.session_date || '').slice(5))}</text>`;
      }
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img" aria-label="Leak P95 and median trend">${g}</svg>`;
  }

  function svgAhi33(rows) {
    const W = 740, H = 128, mL = 34, mR = 10, mT = 10, mB = 24;
    const pw = W - mL - mR, ph = H - mT - mB;
    const mx = Math.max(10, Math.ceil(Math.max(5, ...rows.map(r => Math.max(isN(r.ahi) ? r.ahi : 0, (isN(r.ai) ? r.ai : 0) + (isN(r.hi) ? r.hi : 0)))) / 5) * 5);
    const Y = v => mT + ph - (clamp(v, 0, mx) / mx) * ph;
    const slot = pw / Math.max(rows.length, 1);
    const bw = Math.max(2, slot * 0.72);
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = (mx / 4) * i, y = Y(v);
      g += `<line x1="${mL}" x2="${W - mR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="0.8"/>`;
      g += `<text x="${mL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="#64748b">${num(v, mx < 12 ? 1 : 0)}</text>`;
    }
    rows.forEach((r, i) => {
      const cx = mL + slot * (i + 0.5);
      const hasSplit = isN(r.ai) && isN(r.hi);
      if (hasSplit) {
        const ai = Math.max(0, r.ai), hi = Math.max(0, r.hi);
        if (ai > 0) {
          const ya = Y(ai);
          g += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${ya.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, Y(0) - ya).toFixed(1)}" fill="#0f766e"><title>${esc(r.session_date)}: AI ${num(ai, 1)}, HI ${num(hi, 1)}, AHI ${num(r.ahi, 1)}</title></rect>`;
        }
        if (hi > 0) {
          const yb = Y(ai), yt = Y(ai + hi);
          g += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yt.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, yb - yt).toFixed(1)}" fill="#5eead4"><title>${esc(r.session_date)}: AI ${num(ai, 1)}, HI ${num(hi, 1)}, AHI ${num(r.ahi, 1)}</title></rect>`;
        }
      } else if (isN(r.ahi) && r.ahi > 0) {
        const yt = Y(r.ahi);
        g += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yt.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, Y(0) - yt).toFixed(1)}" fill="#475569"><title>${esc(r.session_date)}: AHI ${num(r.ahi, 1)} (AI/HI split not in input)</title></rect>`;
      }
    });
    const yRef = Y(AHI_REF);
    g += `<line x1="${mL}" x2="${W - mR}" y1="${yRef.toFixed(1)}" y2="${yRef.toFixed(1)}" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    g += `<text x="${W - mR}" y="${(yRef - 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="700" font-family="ui-monospace,monospace" fill="#dc2626">5.0 AASM</text>`;
    const every = Math.max(1, Math.ceil(rows.length / 11));
    rows.forEach((r, i) => {
      if (i % every === 0 || i === rows.length - 1) {
        const cx = mL + slot * (i + 0.5);
        g += `<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#64748b">${esc((r.session_date || '').slice(5))}</text>`;
      }
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img" aria-label="AHI overview per night">${g}</svg>`;
  }

  // ---------- Aligned Multi-Track Time-Series SVG (Page 3) ----------
  function buildAlignedMultiTrack(last, detail, curSettings) {
    const sr = detail && detail.series;
    const evs = (detail && detail.events) || [];
    const hasS = sr && Array.isArray(sr.t) && sr.t.length > 0;
    if (!hasS && !evs.length) {
      return `<div class="mfz-card mfz-card-muted"><p class="mfz-note">No per-minute waveform series or event annotations are available for this night. Import the full SD card (including <code>DATALOG</code>) or provide <code>latestSeries</code> / <code>events</code> in your input data to display aligned multi-track charts.</p></div>`;
    }

    let x0, x1;
    if (hasS) {
      x0 = sr.t[0];
      x1 = sr.t[sr.t.length - 1] + 1;
    } else {
      x0 = Math.min(...evs.map(e => (e.onset_sec || 0) / 60));
      x1 = Math.max(...evs.map(e => ((e.onset_sec || 0) + (e.duration_sec || 0)) / 60)) + 1;
    }
    if (x1 <= x0) x1 = x0 + 60;

    const W = 740, mL = 56, mR = 12, pw = W - mL - mR;
    const X = m => mL + ((m - x0) / (x1 - x0)) * pw;
    const axisTicks = (H, showLabels) => {
      let s = '';
      for (let i = 0; i <= 7; i++) {
        const m = x0 + ((x1 - x0) * i) / 7;
        const x = X(m).toFixed(1);
        s += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" stroke="#f1f5f9" stroke-width="0.8"/>`;
        if (showLabels) {
          const anchor = i === 0 ? 'start' : (i === 7 ? 'end' : 'middle');
          s += `<text x="${x}" y="${H - 3}" text-anchor="${anchor}" font-size="8.5" font-family="ui-monospace,monospace" fill="#475569">${clockFromMin(m)}</text>`;
        }
      }
      return s;
    };

    const m3 = (k, f, d = 1) => {
      const v = sv(last, k, f);
      return isN(v) ? num(v, d) : EM;
    };

    const tracks = [];

    // 1. Pressure
    if (hasS && Array.isArray(sr.mp) && sr.mp.some(isN)) {
      const H = 104, mT = 8, mB = 8, ph = H - mT - mB;
      const pMax = Math.max(12, Math.ceil((Math.max(...sr.mp.filter(isN), curSettings.maxPress || 0) + 1) / 2) * 2);
      const Y = v => mT + ph - (clamp(v, 0, pMax) / pMax) * ph;
      let g = axisTicks(H, false);
      [0, pMax / 2, pMax].forEach(v => {
        const y = Y(v).toFixed(1);
        g += `<line x1="${mL}" x2="${W - mR}" y1="${y}" y2="${y}" stroke="#e2e8f0" stroke-width="0.8"/>`;
        g += `<text x="${mL - 5}" y="${(parseFloat(y) + 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-family="ui-monospace,monospace" fill="#64748b">${num(v, 0)}</text>`;
      });
      if (isN(curSettings.minPress)) {
        const y = Y(curSettings.minPress).toFixed(1);
        g += `<line x1="${mL}" x2="${W - mR}" y1="${y}" y2="${y}" stroke="#64748b" stroke-width="1" stroke-dasharray="4 3"/>`;
      }
      if (isN(curSettings.maxPress)) {
        const y = Y(curSettings.maxPress).toFixed(1);
        g += `<line x1="${mL}" x2="${W - mR}" y1="${y}" y2="${y}" stroke="#64748b" stroke-width="1" stroke-dasharray="4 3"/>`;
      }
      let d = '', pen = false;
      sr.mp.forEach((v, i) => {
        const t = sr.t[i];
        if (!isN(v) || (i && t - sr.t[i - 1] > 5)) { pen = false; if (!isN(v)) return; }
        d += `${pen ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`;
        pen = true;
      });
      g += `<path d="${d}" fill="none" stroke="#0f766e" stroke-width="1.35"/>`;
      tracks.push(`<div class="mfz-chart-panel">
        <div class="mfz-chart-hd"><b>1. Mask Pressure <span class="mfz-cap">cmH₂O</span></b><span class="mfz-legend"><span><span class="mfz-dash"></span>Set Min/Max</span></span></div>
        <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${g}</svg>
        <div class="mfz-ts-stats"><span>Median <b>${m3('mp', 'p50')}</b></span><span>Mean <b>${m3('mp', 'avg')}</b></span><span>P95 <b>${m3('mp', 'p95')}</b></span><span>Max <b>${m3('mp', 'max')}</b></span></div>
      </div>`);
    }

    // 2. Leak (with 24 L/min line & shaded area above threshold)
    if (hasS && Array.isArray(sr.lk) && sr.lk.some(isN)) {
      const H = 104, mT = 8, mB = 8, ph = H - mT - mB;
      const lMax = Math.max(40, Math.ceil(Math.max(...sr.lk.filter(isN), LEAK_REF) / 10) * 10);
      const Y = v => mT + ph - (clamp(v, 0, lMax) / lMax) * ph;
      const yRef = Y(LEAK_REF);
      let g = `<defs><clipPath id="mfzLeakAbove"><rect x="${mL}" y="${mT}" width="${pw}" height="${Math.max(0, yRef - mT).toFixed(1)}"/></clipPath></defs>`;
      g += axisTicks(H, false);
      [0, lMax / 2, lMax].forEach(v => {
        const y = Y(v).toFixed(1);
        g += `<line x1="${mL}" x2="${W - mR}" y1="${y}" y2="${y}" stroke="#e2e8f0" stroke-width="0.8"/>`;
        g += `<text x="${mL - 5}" y="${(parseFloat(y) + 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-family="ui-monospace,monospace" fill="#64748b">${Math.round(v)}</text>`;
      });
      let lineD = '', areaD = '', pen = false, segStart = null;
      const stepEst = (() => {
        const diffs = [];
        for (let i = 1; i < sr.t.length; i++) {
          const df = sr.t[i] - sr.t[i - 1];
          if (df > 0 && df <= 5) diffs.push(df);
        }
        return medianOf(diffs) || 1;
      })();
      let aboveCount = 0;
      sr.lk.forEach((v, i) => {
        const t = sr.t[i];
        const gap = i > 0 && (t - sr.t[i - 1] > 5);
        if (!isN(v) || gap) {
          if (pen && segStart !== null) {
            areaD += `L${X(sr.t[i - 1]).toFixed(1)},${yRef.toFixed(1)}Z `;
          }
          pen = false;
          segStart = null;
          if (!isN(v)) return;
        }
        if (v > LEAK_REF) aboveCount++;
        const px = X(t).toFixed(1), py = Y(v).toFixed(1);
        if (!pen) {
          lineD += `M${px},${py}`;
          areaD += `M${px},${yRef.toFixed(1)}L${px},${py}`;
          segStart = t;
        } else {
          lineD += `L${px},${py}`;
          areaD += `L${px},${py}`;
        }
        pen = true;
      });
      if (pen && segStart !== null) {
        areaD += `L${X(sr.t[sr.t.length - 1]).toFixed(1)},${yRef.toFixed(1)}Z`;
      }
      if (areaD) g += `<path d="${areaD}" fill="#dc2626" fill-opacity="0.22" clip-path="url(#mfzLeakAbove)"/>`;
      g += `<line x1="${mL}" x2="${W - mR}" y1="${yRef.toFixed(1)}" y2="${yRef.toFixed(1)}" stroke="#dc2626" stroke-width="1.15" stroke-dasharray="4 3"/>`;
      g += `<text x="${W - mR}" y="${(yRef - 3).toFixed(1)}" text-anchor="end" font-size="8" font-weight="700" font-family="ui-monospace,monospace" fill="#dc2626">24 L/min</text>`;
      g += `<path d="${lineD}" fill="none" stroke="#d97706" stroke-width="1.35"/>`;
      const aboveMin = Math.round(aboveCount * stepEst);
      tracks.push(`<div class="mfz-chart-panel">
        <div class="mfz-chart-hd"><b>2. Leak Rate <span class="mfz-cap">L/min</span></b><span class="mfz-legend"><span><span class="mfz-sw" style="background:rgba(220,38,38,.3)"></span>Above 24 L/min: <b>${aboveMin} min</b></span></span></div>
        <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${g}</svg>
        <div class="mfz-ts-stats"><span>Median <b>${m3('lk', 'p50')}</b></span><span>P95 <b>${m3('lk', 'p95')}</b></span><span>Max <b>${m3('lk', 'max')}</b></span><span>Time &gt; 24 L/min <b>${aboveMin} min</b></span></div>
      </div>`);
    }

    // 3. Events (OA, CA, H, RERA, UA)
    const evKinds = [
      ['OA', 'OA', '#dc2626'],
      ['CA', 'CA', '#2563eb'],
      ['H', 'H', '#d97706'],
      ['RERA', 'RERA', '#15803d'],
      ['UA', 'UA', '#64748b'],
    ];
    {
      const rh = 16, mT = 6, mB = 8, H = evKinds.length * rh + mT + mB;
      let g = axisTicks(H, false);
      evKinds.forEach(([k, lbl, col], idx) => {
        const y = mT + idx * rh;
        g += `<line x1="${mL}" x2="${W - mR}" y1="${(y + rh / 2).toFixed(1)}" y2="${(y + rh / 2).toFixed(1)}" stroke="#e2e8f0" stroke-width="0.7"/>`;
        g += `<text x="${mL - 5}" y="${(y + rh / 2 + 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="700" font-family="ui-monospace,monospace" fill="${col}">${lbl}</text>`;
        evs.filter(e => eventKind(e.event_type) === k).forEach(e => {
          const ex = X((e.onset_sec || 0) / 60);
          const ew = Math.max(2, (((e.duration_sec || 10) / 60) / (x1 - x0)) * pw);
          g += `<rect x="${ex.toFixed(1)}" y="${(y + 2.5).toFixed(1)}" width="${ew.toFixed(1)}" height="${rh - 5}" rx="1" fill="${col}"><title>${esc(e.event_type)} @ ${clockFromMin((e.onset_sec || 0) / 60)} (${num(e.duration_sec, 0)}s)</title></rect>`;
        });
      });
      tracks.push(`<div class="mfz-chart-panel">
        <div class="mfz-chart-hd"><b>3. Respiratory Events <span class="mfz-cap">OA · CA · H · RERA · UA</span></b><span class="mfz-legend"><span>Total annotated: <b>${evs.length}</b></span></span></div>
        <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${g}</svg>
      </div>`);
    }

    // 4. Respiratory Rate (with 12–20 BPM adult reference band) + shared X-axis timestamp labels
    if (hasS && Array.isArray(sr.rr) && sr.rr.some(isN)) {
      const H = 112, mT = 8, mB = 20, ph = H - mT - mB;
      const rrVals = sr.rr.filter(isN);
      const rLo = Math.max(0, Math.floor(Math.min(10, ...rrVals) / 4) * 4);
      const rHi = Math.max(24, Math.ceil(Math.max(22, ...rrVals) / 4) * 4);
      const Y = v => mT + ph - (clamp(v, rLo, rHi) / (rHi - rLo) - rLo / (rHi - rLo)) * ph;
      let g = `<rect x="${mL}" y="${Y(20).toFixed(1)}" width="${pw}" height="${Math.max(0, Y(12) - Y(20)).toFixed(1)}" fill="#0f766e" fill-opacity="0.10"/>`;
      g += axisTicks(H, true);
      [rLo, 12, 20, rHi].filter((v, i, a) => a.indexOf(v) === i).forEach(v => {
        const y = Y(v).toFixed(1);
        g += `<line x1="${mL}" x2="${W - mR}" y1="${y}" y2="${y}" stroke="${v === 12 || v === 20 ? '#99f6e4' : '#e2e8f0'}" stroke-width="0.8"/>`;
        g += `<text x="${mL - 5}" y="${(parseFloat(y) + 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-family="ui-monospace,monospace" fill="#64748b">${Math.round(v)}</text>`;
      });
      let d = '', pen = false;
      sr.rr.forEach((v, i) => {
        const t = sr.t[i];
        if (!isN(v) || (i && t - sr.t[i - 1] > 5)) { pen = false; if (!isN(v)) return; }
        d += `${pen ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`;
        pen = true;
      });
      g += `<path d="${d}" fill="none" stroke="#0f172a" stroke-width="1.3"/>`;
      tracks.push(`<div class="mfz-chart-panel">
        <div class="mfz-chart-hd"><b>4. Respiratory Rate <span class="mfz-cap">BPM</span></b><span class="mfz-legend"><span><span class="mfz-sw" style="background:rgba(15,118,110,.18);border:1px solid #99f6e4"></span>12–20 BPM adult reference</span></span></div>
        <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${g}</svg>
        <div class="mfz-ts-stats"><span>Median <b>${m3('rr', 'p50')}</b></span><span>Mean <b>${m3('rr', 'avg')}</b></span><span>P95 <b>${m3('rr', 'p95')}</b></span><span>Max <b>${m3('rr', 'max')}</b></span></div>
      </div>`);
    } else {
      // Render standalone shared time axis footer so event track always shows aligned timestamps
      let g = axisTicks(20, true);
      tracks.push(`<svg viewBox="0 0 ${W} 20" width="100%" style="display:block">${g}</svg>`);
    }

    return `<div class="mfz-ts-wrap">${tracks.join('')}</div>`;
  }

  // ---------- Page 4: 90-Night High-Contrast Heatmap ----------
  function buildHeatmap90(allRows, endDs) {
    const byDate = new Map(allRows.map(r => [r.session_date, r]));
    const endMs = Date.parse((endDs || fIsoDate()).slice(0, 10) + 'T12:00:00Z');
    const days = [];
    for (let i = 89; i >= 0; i--) {
      days.push(new Date(endMs - i * 86400000).toISOString().slice(0, 10));
    }
    const counts = [0, 0, 0, 0, 0];
    const tierOf = ds => {
      const r = byDate.get(ds);
      if (!r || !isN(r.usage_minutes) || r.usage_minutes <= 0 || !isN(r.ahi)) return 0;
      if (r.ahi < 5) return 1;
      if (r.ahi < 15) return 2;
      if (r.ahi < 30) return 3;
      return 4;
    };
    const months = new Map();
    for (const ds of days) {
      const c = tierOf(ds);
      counts[c]++;
      const k = ds.slice(0, 7);
      if (!months.has(k)) months.set(k, {});
      months.get(k)[parseInt(ds.slice(8, 10), 10)] = { c, ds, ahi: byDate.get(ds)?.ahi };
    }
    const MN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const head = Array.from({ length: 31 }, (_, i) =>
      [1, 5, 10, 15, 20, 25, 30].includes(i + 1) ? `<span style="grid-column:${i + 1}">${pad(i + 1)}</span>` : ''
    ).join('');
    const rowsHtml = [...months.entries()].map(([k, map]) => {
      const cells = Array.from({ length: 31 }, (_, i) => {
        const d = map[i + 1];
        if (!d) return '<span class="mfz-hm-empty"></span>';
        const tip = isN(d.ahi) ? `${d.ds}: AHI ${num(d.ahi, 1)}` : `${d.ds}: No data`;
        return `<span class="mfz-hm-cell mfz-hm-${d.c}" title="${esc(tip)}"></span>`;
      }).join('');
      return `<div class="mfz-hm-row"><span class="mfz-hm-lbl">${MN[parseInt(k.slice(5, 7), 10) - 1]} ${k.slice(2, 4)}</span><div class="mfz-hm-grid">${cells}</div></div>`;
    }).join('');
    const lg = (c, label) => `<span class="mfz-hm-legitem"><span class="mfz-hm-cell mfz-hm-${c}"></span><b>${counts[c]}</b> ${label}</span>`;
    return `<div class="mfz-hm-wrap">
      <div class="mfz-hm-row"><span class="mfz-hm-lbl"></span><div class="mfz-hm-grid mfz-hm-hd">${head}</div></div>
      ${rowsHtml}
      <div class="mfz-hm-legend">
        ${lg(1, 'AHI &lt; 5 (controlled)')}
        ${lg(2, 'AHI 5 – 14.9')}
        ${lg(3, 'AHI 15 – 29.9')}
        ${lg(4, 'AHI 30+')}
        ${lg(0, 'No data / unrecorded')}
      </div>
    </div>`;
  }

  // ---------- Daily Audit Table Rows ----------
  function buildAuditRowsHtml(rows, sortDir) {
    const ordered = sortDir === 'asc' ? [...rows] : [...rows].reverse();
    return ordered.map(r => {
      const u = isN(r.usage_minutes) ? r.usage_minutes : null;
      const used = u !== null && u > 0;
      const shortUse = used && u < USE_REF_MIN;
      const highAhi = isN(r.ahi) && r.ahi >= AHI_REF;
      const rowCls = !used ? 'mfz-row-none' : (highAhi ? 'mfz-row-alert' : (shortUse ? 'mfz-row-watch' : ''));
      let flag = '<span class="mfz-pill ok">OK</span>';
      if (!used) flag = '<span class="mfz-pill none">NO USE</span>';
      else if (shortUse && highAhi) flag = '<span class="mfz-pill alert">&lt;4h · AHI≥5</span>';
      else if (highAhi) flag = '<span class="mfz-pill alert">AHI≥5</span>';
      else if (shortUse) flag = '<span class="mfz-pill watch">&lt;4h</span>';

      return `<tr class="${rowCls}" data-date="${esc(r.session_date)}">
        <td><b>${esc(fShort(r.session_date))}</b></td>
        <td class="num">${used ? hm(u) : EM}</td>
        <td class="num"><b>${num(r.ahi, 1)}</b></td>
        <td class="num">${num(r.ai, 1)}</td>
        <td class="num">${num(r.hi, 1)}</td>
        <td class="num">${num(pick(r, 'lk', 'p50', 'leak_50'), 1)}</td>
        <td class="num">${num(pick(r, 'lk', 'p95', 'leak_95'), 1)}</td>
        <td class="num">${num(pick(r, 'mp', 'p50', 'press_50'), 1)}</td>
        <td class="num">${num(pick(r, 'mp', 'p95', 'press_95'), 1)}</td>
        <td class="num">${num(pick(r, 'mp', 'max', 'press_max'), 1)}</td>
        <td>${flag}</td>
      </tr>`;
    }).join('');
  }

  // ---------- Main Builder: Unified 5–6 Page Report ----------
  function buildUnifiedReportHTML(rows, patient, latestDetail, options) {
    const opts = Object.assign({ sortDir: 'desc', allRows: rows, includeAnomalies: true, wrapId: 'reportCard' }, options || {});
    const p = patient || {};
    const sortedRows = [...rows].filter(r => r && r.session_date).sort((a, b) => a.session_date.localeCompare(b.session_date));
    if (!sortedRows.length) {
      return '<div class="mfz-rep"><div class="mfz-page"><p class="mfz-note">No session records available to generate a report.</p></div></div>';
    }

    const from = sortedRows[0].session_date;
    const to = sortedRows[sortedRows.length - 1].session_date;
    const s = computeSummary(sortedRows);
    const lastUsed = [...sortedRows].reverse().find(r => isN(r.usage_minutes) && r.usage_minutes > 0) || sortedRows[sortedRows.length - 1];
    const lastSetRaw = ([...sortedRows].reverse().find(r => r.settings) || {}).settings || null;
    const curSet = extractSettingsMap(lastSetRaw, p);
    const changes = detectSettingsChanges(sortedRows, p);
    const anomalies = opts.includeAnomalies ? detectAnomalies(sortedRows, p) : [];

    const age = ageAt(p.date_of_birth, to);
    const dobAge = p.date_of_birth ? `${p.date_of_birth}${age !== null ? ` (${age} yrs)` : ''}` : EM;
    const model = p.device_model || 'AirSense 10/11';
    const deviceSerial = `${model}${p.device_serial ? ` · SN ${p.device_serial}` : ''}`;
    const configParts = [curSet.mode, curSet.epr ? `EPR ${curSet.epr}` : null, curSet.mask, curSet.tube].filter(Boolean);

    const meta = {
      name: p.full_name || EM,
      id: p.ic_or_ref || EM,
      dobAge,
      deviceSerial,
      dateRange: `${fShort(from)} – ${fShort(to)} (${s.n} nights)`,
      configShort: configParts.length ? configParts.join(' / ') : EM,
      generatedDate: fShort(fIsoDate()),
    };

    const kpiCard = (label, valueHtml, sub, cls) =>
      `<div class="mfz-kpi ${cls || ''}"><div class="mfz-kpi-l">${label}</div><div class="mfz-kpi-v">${valueHtml}</div><div class="mfz-kpi-s">${sub}</div></div>`;

    const last33 = sortedRows.slice(-33);

    // ---- PAGE 1: Executive & Compliance Summary ----
    const page1 = `<section class="mfz-page">
      ${runningHeader(meta, 'Page 1 · Executive & Compliance Summary')}
      <div class="mfz-sec-h"><h2>Executive &amp; Compliance Summary</h2><span class="mfz-cap">${s.n} nights analyzed · ≥4h adherence threshold</span></div>
      <div class="mfz-kpi-grid">
        ${kpiCard('Usage Days', `${s.usedN}/${s.n}`, `${pct(s.usedN, s.n)} of period nights`, '')}
        ${kpiCard('≥4h Days (Adherence)', `${s.ge4} <small>(${pct(s.ge4, s.n)})</small>`, 'Medicare ≥4h / 70% reference', isN(s.ge4Pct) && s.ge4Pct >= 70 ? 'ok' : 'watch')}
        ${kpiCard('&lt;4h Days', `${s.lt4} <small>(${pct(s.lt4, s.n)})</small>`, `${s.unused} night(s) with no use`, s.lt4 > 0 ? 'watch' : '')}
        ${kpiCard('Usage (Med / Avg)', `${hm(s.medUsageUsedMin)}`, `Mean (used): ${hm(s.avgUsageUsedMin)} · All: ${hm(s.avgUsageAllMin)}`, '')}
        ${kpiCard('AHI (Avg / Med)', `${num(s.ahiAvg, 1)} <small>/hr</small>`, `Median: ${num(s.ahiMed, 1)} /hr · AASM &lt;5.0`, isN(s.ahiAvg) && s.ahiAvg >= AHI_REF ? 'alert' : (isN(s.ahiAvg) ? 'ok' : ''))}
        ${kpiCard('Leak (Med / P95 / Max)', `${num(s.lk50Med, 1)} <small>L/min</small>`, `P95 Avg: ${num(s.lk95Avg, 1)} · Max: ${num(s.lkMax, 1)} · Seal 24`, isN(s.lk95Avg) && s.lk95Avg > LEAK_REF ? 'watch' : '')}
        ${kpiCard('Pressure (Med / P95 / Max)', `${num(s.mp50Med, 1)} <small>cmH₂O</small>`, `P95 Avg: ${num(s.mp95Avg, 1)} · Max: ${num(s.mpMax, 1)}`, '')}
        ${kpiCard('Respiratory Rate (Avg)', `${num(s.rrAvg, 1)} <small>BPM</small>`, 'General adult ref: 12–20 BPM', isN(s.rrAvg) && (s.rrAvg < 12 || s.rrAvg > 20) ? 'watch' : '')}
      </div>

      <div class="mfz-card mfz-card-muted">
        <div class="mfz-sec-h" style="margin:0;padding-bottom:4px"><h3>Therapy Settings &amp; Change Log</h3><span class="mfz-cap">Latest recorded settings</span></div>
        <div class="mfz-set-grid">
          <div class="mfz-set-item"><span class="mfz-meta-k">Mode</span><b>${esc(curSet.mode || EM)}</b></div>
          <div class="mfz-set-item"><span class="mfz-meta-k">Pressure / Range</span><b>${esc(curSet.pressureRange || EM)}</b></div>
          <div class="mfz-set-item"><span class="mfz-meta-k">Start Pressure</span><b>${esc(curSet.startPressure || EM)}</b></div>
          <div class="mfz-set-item"><span class="mfz-meta-k">Ramp</span><b>${esc(curSet.ramp || EM)}</b></div>
          <div class="mfz-set-item"><span class="mfz-meta-k">EPR</span><b>${esc(curSet.epr || EM)}</b></div>
          <div class="mfz-set-item"><span class="mfz-meta-k">Humidifier</span><b>${esc(curSet.humidifier || EM)}</b></div>
          <div class="mfz-set-item"><span class="mfz-meta-k">Mask Type</span><b>${esc(curSet.mask || EM)}</b>${curSet.maskSource ? `<span class="mfz-note" style="font-size:9px">${esc(curSet.maskSource)}</span>` : ''}</div>
          <div class="mfz-set-item"><span class="mfz-meta-k">Tube</span><b>${esc(curSet.tube || EM)}</b></div>
        </div>
        ${changes.length
          ? `<ul class="mfz-changelog">${changes.map(c => `<li><b>${esc(fShort(c.date))}</b> — ${esc(c.text)}</li>`).join('')}</ul>`
          : `<p class="mfz-note" style="margin-top:6px">No mid-period setting changes recorded.</p>`}
      </div>

      <div class="mfz-chart-stack">
        <div class="mfz-chart-panel">
          <div class="mfz-chart-hd"><b>Usage History <span class="mfz-cap">Last ${last33.length} nights</span></b><span class="mfz-legend"><span><span class="mfz-sw" style="background:#15803d"></span>≥4h</span><span><span class="mfz-sw" style="background:#dc2626"></span>&lt;4h</span><span><span class="mfz-dash"></span>4.0h threshold</span></span></div>
          ${svgUsage33(last33)}
        </div>
        <div class="mfz-chart-panel">
          <div class="mfz-chart-hd"><b>Leak P95 Trend <span class="mfz-cap">L/min · Last ${last33.length} nights</span></b><span class="mfz-legend"><span><span class="mfz-sw" style="background:#0d9488"></span>P95 ≤24</span><span><span class="mfz-sw" style="background:#d97706"></span>P95 &gt;24</span><span><span style="display:inline-block;width:12px;border-top:2px solid #0f172a;vertical-align:3px;margin-right:3px"></span>Median</span><span><span class="mfz-dash" style="border-top-color:#dc2626"></span>24 L/min</span></span></div>
          ${svgLeak33(last33)}
        </div>
        <div class="mfz-chart-panel">
          <div class="mfz-chart-hd"><b>AHI Overview <span class="mfz-cap">events/hr · Last ${last33.length} nights</span></b><span class="mfz-legend"><span><span class="mfz-sw" style="background:#0f766e"></span>AI</span><span><span class="mfz-sw" style="background:#5eead4"></span>HI</span><span><span class="mfz-dash" style="border-top-color:#dc2626"></span>5.0 AASM</span></span></div>
          ${svgAhi33(last33)}
        </div>
      </div>
      ${runningFooter(1, 'Executive & Compliance Summary')}
    </section>`;

    // ---- PAGE 2: Clinical Findings & Triage ----
    const evRows = [
      ['Obstructive Apnea (OA)', s.ev ? s.ev.OA : null, true],
      ['Central Apnea (CA)', s.ev ? s.ev.CA : null, true],
      ['Hypopnea (H)', s.ev ? s.ev.H : null, true],
      ['Unclassified Apnea (UA)', s.ev ? s.ev.UA : null, true],
      ['RERA / Arousal', s.ev ? s.ev.RERA : null, false],
    ];
    const evTableRows = evRows.map(([name, cnt, inTotal]) => {
      const rate = s.ev && isN(cnt) ? cnt / s.ev.hrs : null;
      const share = inTotal && s.ev && isN(cnt) && s.ev.total > 0 ? (cnt / s.ev.total) * 100 : null;
      return `<tr>
        <td><b>${esc(name)}</b></td>
        <td class="num">${isN(cnt) ? cnt : EM}</td>
        <td class="num">${isN(rate) ? num(rate, 2) : EM}</td>
        <td class="num">${isN(share) ? `<span class="mfz-bar-track"><span class="mfz-bar-fill" style="width:${Math.round(clamp(share, 0, 100))}%"></span></span>${num(share, 0)}%` : EM}</td>
      </tr>`;
    }).join('');
    const totalRow = `<tr class="mfz-row-total">
      <td>Total AHI Events (OA+CA+H+UA)</td>
      <td class="num">${s.ev ? s.ev.total : EM}</td>
      <td class="num">${s.ev ? num(s.ev.total / s.ev.hrs, 2) : EM}</td>
      <td class="num">${s.ev && s.ev.total > 0 ? '100%' : EM}</td>
    </tr>
    <tr>
      <td>Cheyne-Stokes Respiration (CSR %)</td>
      <td class="num">${s.hasCsr ? `${num(s.csrMinTotal, 1)} min` : EM}</td>
      <td class="num">${EM}</td>
      <td class="num">${s.hasCsr && isN(s.csrPct) ? `${num(s.csrPct, 1)}%` : EM}</td>
    </tr>`;

    // Build max 5 triage flags (WATCH first, then NOTE / OK)
    const watchFlags = [];
    const noteFlags = [];
    const lastLk95 = pick(lastUsed, 'lk', 'p95', 'leak_95');
    if (isN(s.lk95Avg) && s.lk95Avg > LEAK_REF) {
      watchFlags.push({ lvl: 'WATCH', title: 'Elevated Leak P95 across period', body: `Hours-weighted Leak P95 averaged ${num(s.lk95Avg, 1)} L/min (above the 24 L/min ResMed mask-seal line).`, q: `My 95th-percentile leak averages ${num(s.lk95Avg, 1)} L/min, above the 24 L/min mask-seal threshold. Would a cushion replacement, size adjustment, or different mask type help?` });
    } else if (isN(lastLk95) && lastLk95 > LEAK_REF) {
      watchFlags.push({ lvl: 'WATCH', title: 'Leak spike on latest night', body: `On ${fShort(lastUsed.session_date)}, Leak P95 reached ${num(lastLk95, 1)} L/min (above 24 L/min).`, q: `Leak spiked to ${num(lastLk95, 1)} L/min (P95) on ${fShort(lastUsed.session_date)}. Could mask fit or mouth breathing explain this?` });
    }
    if (isN(s.ahiAvg) && s.ahiAvg >= AHI_REF) {
      watchFlags.push({ lvl: 'ALERT', title: 'Period AHI at or above 5.0 /hr', body: `Weighted mean AHI is ${num(s.ahiAvg, 1)} /hr (median ${num(s.ahiMed, 1)} /hr), at or above the 5.0 AASM benchmark.`, q: `My weighted average AHI is ${num(s.ahiAvg, 1)} /hr (above 5.0). Do my pressure settings or mask seal require a clinical review?` });
    }
    if (s.ev && s.ev.total > 0 && isN(s.ev.CA) && (s.ev.CA / s.ev.hrs >= 1 || s.ev.CA / s.ev.total > 0.3)) {
      watchFlags.push({ lvl: 'WATCH', title: 'Notable share of Central Apneas', body: `Central apneas are ${num(s.ev.CA / s.ev.hrs, 1)} /hr (${num((s.ev.CA / s.ev.total) * 100, 0)}% of counted AHI events).`, q: `Central apneas represent ${num((s.ev.CA / s.ev.total) * 100, 0)}% of my events (${num(s.ev.CA / s.ev.hrs, 1)}/hr). Should we evaluate EPR level or central apnea patterns?` });
    }
    if (isN(s.rrAvg) && (s.rrAvg > 20 || s.rrAvg < 12)) {
      watchFlags.push({ lvl: 'WATCH', title: 'Respiratory rate outside 12–20 BPM reference', body: `Average respiratory rate is ${num(s.rrAvg, 1)} BPM, outside the general 12–20 BPM adult reference range.`, q: `My overnight respiratory rate averaged ${num(s.rrAvg, 1)} BPM (outside 12–20 BPM). Is this clinically relevant for my therapy?` });
    }
    if (isN(s.ge4Pct) && s.ge4Pct < 70) {
      watchFlags.push({ lvl: 'WATCH', title: '≥4h Adherence below 70% target', body: `${s.ge4} of ${s.n} nights (${pct(s.ge4, s.n)}) reached ≥4 hours of therapy.`, q: `I met the ≥4h mark on ${pct(s.ge4, s.n)} of nights. What comfort or pressure adjustments could improve overnight tolerance?` });
    }
    if (isN(s.ahiAvg) && s.ahiAvg < AHI_REF) {
      noteFlags.push({ lvl: 'OK', title: 'AHI controlled under 5.0 /hr', body: `Weighted mean AHI is ${num(s.ahiAvg, 1)} /hr (median ${num(s.ahiMed, 1)} /hr) across ${s.usedN} used nights.` });
    }
    if (isN(s.ge4Pct) && s.ge4Pct >= 70) {
      noteFlags.push({ lvl: 'OK', title: '≥4h Adherence rate meets 70% benchmark', body: `${s.ge4} of ${s.n} nights (${pct(s.ge4, s.n)}) achieved ≥4 hours of use. Median usage: ${hm(s.medUsageUsedMin)}.` });
    }
    if (s.lt4 > 0) {
      noteFlags.push({ lvl: 'NOTE', title: `${s.lt4} short night(s) under 4 hours`, body: `Short sessions (<4h) represent ${pct(s.lt4, s.n)} of the selected ${s.n}-night window.` });
    }
    if (isN(s.lk50Med) && s.lk50Med < LEAK_REF) {
      noteFlags.push({ lvl: 'NOTE', title: 'Median leak under 24 L/min', body: `Period median leak is ${num(s.lk50Med, 1)} L/min (below the 24 L/min ResMed mask-seal line).` });
    }

    const combinedFlags = [...watchFlags, ...noteFlags].slice(0, 5);
    const questions = watchFlags.filter(f => f.q).slice(0, 3).map(f => f.q);
    if (!questions.length) {
      questions.push(
        `Overall metrics remain within common benchmarks (AHI ${num(s.ahiAvg, 1)} /hr, ≥4h adherence ${pct(s.ge4, s.n)}). Should we maintain my current ${curSet.mode || 'therapy'} settings?`,
        `Are there any subtle leak, respiratory rate, or comfort trends in my latest night detail that warrant follow-up?`
      );
    }

    const page2 = `<section class="mfz-page">
      ${runningHeader(meta, 'Page 2 · Clinical Findings & Triage')}
      <div class="mfz-sec-h"><h2>Clinical Findings &amp; Triage</h2><span class="mfz-cap">${watchFlags.length} Watch/Alert · Max 5 flags shown</span></div>

      <div class="mfz-card">
        <div class="mfz-sec-h" style="margin:0 0 6px;padding-bottom:4px"><h3>Event Distribution</h3><span class="mfz-cap">${s.ev ? `${s.ev.nights} night(s) with event annotations · ${num(s.ev.hrs, 1)}h` : 'No event file data'}</span></div>
        <div class="mfz-tbl-wrap">
          <table class="mfz-tbl">
            <thead><tr><th>Event Type</th><th class="num">Count</th><th class="num">Rate (/hr)</th><th class="num">% of Total</th></tr></thead>
            <tbody>${evTableRows}${totalRow}</tbody>
          </table>
        </div>
        <p class="mfz-note" style="margin-top:6px">Event % of Total reflects the share of AHI-contributing events (OA + CA + H + UA). RERAs are shown separately and excluded from AHI. Missing values display ${EM}.</p>
      </div>

      <div class="mfz-card">
        <div class="mfz-sec-h" style="margin:0 0 8px;padding-bottom:4px"><h3>Triage Flags</h3><span class="mfz-cap">Separated: WATCH / ALERT vs NOTE / OK</span></div>
        <div class="mfz-flag-list">
          ${combinedFlags.length ? combinedFlags.map(f => {
            const cls = f.lvl === 'ALERT' ? 'is-alert' : (f.lvl === 'WATCH' ? 'is-watch' : '');
            const pill = f.lvl === 'ALERT' ? 'alert' : (f.lvl === 'WATCH' ? 'watch' : (f.lvl === 'OK' ? 'ok' : 'note'));
            return `<div class="mfz-flag-item ${cls}"><span class="mfz-pill ${pill}">${f.lvl}</span><div><b style="font-size:12px">${esc(f.title)}</b><div class="mfz-note" style="margin-top:2px;color:#334155">${esc(f.body)}</div></div></div>`;
          }).join('') : `<p class="mfz-note">Insufficient data to compute triage flags.</p>`}
        </div>
      </div>

      <div class="mfz-qbox">
        <h3>Questions for Your Physician</h3>
        <ol>${questions.map(q => `<li>${esc(q)}</li>`).join('')}</ol>
      </div>

      ${anomalies.length ? `<div class="mfz-anom"><b>Data Integrity Notes (${anomalies.length}):</b><ul>${anomalies.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
      ${runningFooter(2, 'Clinical Findings & Triage')}
    </section>`;

    // ---- PAGE 3: Latest Night Deep Dive ----
    const lEvs = (latestDetail && Array.isArray(latestDetail.events)) ? latestDetail.events : [];
    const apneaSec = lEvs.length
      ? lEvs.filter(e => ['OA', 'CA', 'UA'].includes(eventKind(e.event_type))).reduce((a, e) => a + (isN(e.duration_sec) ? e.duration_sec : 0), 0)
      : null;
    const apneaPct = (isN(apneaSec) && isN(lastUsed.usage_minutes) && lastUsed.usage_minutes > 0)
      ? `${num((apneaSec / (lastUsed.usage_minutes * 60)) * 100, 2)}% of usage`
      : null;
    const nightWindow = (lastUsed.first_on || lastUsed.last_off) ? `${t12(lastUsed.first_on)} – ${t12(lastUsed.last_off)}` : EM;

    const page3 = `<section class="mfz-page">
      ${runningHeader(meta, 'Page 3 · Latest Night Deep Dive')}
      <div class="mfz-sec-h"><h2>Latest Night Deep Dive</h2><span class="mfz-cap">${esc(fShort(lastUsed.session_date))}</span></div>
      <div class="mfz-night-hd">
        <div class="mfz-night-metrics">
          <div class="mfz-nm"><span class="mfz-meta-k">Night Date</span><b>${esc(fShort(lastUsed.session_date))}</b></div>
          <div class="mfz-nm"><span class="mfz-meta-k">Therapy Window</span><b>${esc(nightWindow)}</b></div>
          <div class="mfz-nm"><span class="mfz-meta-k">Duration</span><b>${hm(lastUsed.usage_minutes)}</b></div>
          <div class="mfz-nm"><span class="mfz-meta-k">AHI</span><b>${num(lastUsed.ahi, 1)} <small style="font-size:10px;color:#475569">/hr</small></b></div>
          <div class="mfz-nm"><span class="mfz-meta-k">Total Apnea Time</span><b>${isN(apneaSec) ? hms(apneaSec) : EM}${apneaPct ? ` <small style="font-size:10px;color:#475569">(${apneaPct})</small>` : ''}</b></div>
        </div>
        ${isN(lastUsed.ahi) && lastUsed.ahi >= AHI_REF ? '<span class="mfz-pill alert">AHI ≥ 5.0</span>' : (isN(lastUsed.ahi) ? '<span class="mfz-pill ok">AHI &lt; 5.0</span>' : '')}
      </div>
      ${buildAlignedMultiTrack(lastUsed, latestDetail, curSet)}
      <p class="mfz-note">All tracks share an aligned clock-time X-axis. Leak shading marks periods exceeding ResMed's 24 L/min mask-seal line. Apnea duration covers OA, CA, and UA annotations (hypopnea durations excluded). One night may differ from longitudinal trends.</p>
      ${runningFooter(3, 'Latest Night Deep Dive')}
    </section>`;

    // ---- PAGE 4: Longitudinal Coverage (90-Night Strip) ----
    const page4 = `<section class="mfz-page">
      ${runningHeader(meta, 'Page 4 · Longitudinal Coverage (90-Night Strip)')}
      <div class="mfz-sec-h"><h2>Longitudinal Coverage · 90-Night Strip</h2><span class="mfz-cap">Ending ${esc(fShort(to))} · Grayscale-legible AHI tiers</span></div>
      ${buildHeatmap90(opts.allRows || sortedRows, to)}
      <div class="mfz-card mfz-card-muted">
        <p class="mfz-note">Each cell uses both distinct color and diagonal hatching/luminance contrast so severity tiers remain clearly distinguishable on monochrome/grayscale PDF prints. AHI &lt;5.0 is the AASM benchmark for controlled therapy; 15 and 30 are standard diagnostic reference steps applied strictly for visual shading.</p>
      </div>
      ${runningFooter(4, 'Longitudinal Coverage')}
    </section>`;

    // ---- PAGES 5–6: Complete Daily Audit Log (Flowing table with repeating <thead>) ----
    const sortDir = opts.sortDir === 'asc' ? 'asc' : 'desc';
    const sortLabel = sortDir === 'asc' ? 'OLDEST FIRST' : 'NEWEST FIRST';
    const page5 = `<section class="mfz-page mfz-page-flow">
      ${runningHeader(meta, 'Pages 5–6 · Complete Daily Audit Log')}
      <div class="mfz-sort-bar">
        <div>
          <h2 style="margin:0;font-size:16px">Complete Daily Audit Log</h2>
          <span class="mfz-cap">${sortedRows.length} night(s) · Highlighted: &lt;4h usage (amber) &amp; AHI ≥ 5.0 (red)</span>
        </div>
        <button type="button" class="mfz-sort-btn" data-mfz-sort="${sortDir}" title="Toggle sort order">Sort: <span data-mfz-sort-label>${sortLabel}</span> ⇅</button>
      </div>
      <div class="mfz-tbl-wrap">
        <table class="mfz-tbl mfz-tbl-audit" data-mfz-audit-table>
          <thead>
            <tr>
              <th>Date</th>
              <th class="num">Usage</th>
              <th class="num">AHI</th>
              <th class="num">AI</th>
              <th class="num">HI</th>
              <th class="num">Leak Med</th>
              <th class="num">Leak P95</th>
              <th class="num">Press Med</th>
              <th class="num">Press P95</th>
              <th class="num">Press Max</th>
              <th>Flag</th>
            </tr>
          </thead>
          <tbody>${buildAuditRowsHtml(sortedRows, sortDir)}</tbody>
        </table>
      </div>
      <p class="mfz-note">Units: Usage in hours/minutes; AHI/AI/HI in events/hr; Leak in L/min; Pressure in cmH₂O. Missing readings appear as ${EM}. Table headers repeat automatically across printed pages.</p>
      ${runningFooter('5–6', 'Complete Daily Audit Log')}
    </section>`;

    return `<div id="${esc(opts.wrapId)}" class="mfz-rep">${page1}${page2}${page3}${page4}${page5}</div>`;
  }

  // ---------- Bind Sort Toggle inside Live DOM ----------
  function bindSortToggle(container, onToggle) {
    if (!container) return;
    const btn = container.querySelector('[data-mfz-sort]');
    const tbody = container.querySelector('[data-mfz-audit-table] tbody');
    if (!btn || !tbody) return;
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-mfz-sort') === 'asc' ? 'desc' : 'asc';
      btn.setAttribute('data-mfz-sort', next);
      const lbl = btn.querySelector('[data-mfz-sort-label]');
      if (lbl) lbl.textContent = next === 'asc' ? 'OLDEST FIRST' : 'NEWEST FIRST';
      const rows = [...tbody.querySelectorAll('tr')].reverse();
      tbody.innerHTML = '';
      rows.forEach(tr => tbody.appendChild(tr));
      if (typeof onToggle === 'function') onToggle(next);
    });
  }

  // ---------- Build Self-Contained Single-File HTML Export ----------
  function buildStandaloneDocument(reportHtml, title) {
    const safeTitle = esc(title || 'MFZ CPAP Clinical & Audit Report');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
html,body{margin:0;padding:0;background:#f8fafc;color:#0f172a;font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.mfz-toolbar{position:sticky;top:0;z-index:20;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 18px;background:#ffffff;border-bottom:1px solid #cbd5e1;flex-wrap:wrap}
.mfz-toolbar-btn{background:#0f766e;color:#fff;border:0;border-radius:6px;padding:7px 14px;font:600 12.5px system-ui,sans-serif;cursor:pointer}
.mfz-toolbar-btn:hover{background:#0d9488}
.mfz-container{padding:16px 12px 28px}
${MFZ_REPORT_CSS}
</style>
</head>
<body>
<div class="mfz-toolbar mfz-noprint">
  <div style="display:flex;align-items:center;gap:8px"><span style="display:inline-flex;padding:2px 8px;border-radius:5px;background:#0f766e;color:#fff;font-weight:800;font-size:11px;letter-spacing:.12em">MFZ</span><b>${safeTitle}</b></div>
  <button type="button" class="mfz-toolbar-btn" onclick="window.print()">Print / Save as PDF (A4)</button>
</div>
<div class="mfz-container">${reportHtml}</div>
<script>
(function(){
  var btn=document.querySelector('[data-mfz-sort]');
  var tbody=document.querySelector('[data-mfz-audit-table] tbody');
  if(!btn||!tbody)return;
  btn.addEventListener('click',function(){
    var next=btn.getAttribute('data-mfz-sort')==='asc'?'desc':'asc';
    btn.setAttribute('data-mfz-sort',next);
    var lbl=btn.querySelector('[data-mfz-sort-label]');
    if(lbl)lbl.textContent=next==='asc'?'OLDEST FIRST':'NEWEST FIRST';
    var rows=[].slice.call(tbody.querySelectorAll('tr')).reverse();
    tbody.innerHTML='';
    rows.forEach(function(r){tbody.appendChild(r);});
  });
})();
</script>
</body>
</html>`;
  }

  // ---------- Raw JSON / CSV / Text Parser (Zero Fabrication) ----------
  const toNum = v => {
    if (v === null || v === undefined || v === '' || v === '—' || v === '-') return null;
    const cleaned = String(v).replace(/,/g, '').trim();
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };
  const parseUsageToMin = v => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number' && Number.isFinite(v)) return v > 24 ? v : v * 60;
    const s = String(v).trim();
    const hmsM = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (hmsM) return (+hmsM[1]) * 60 + (+hmsM[2]) + (hmsM[3] ? (+hmsM[3]) / 60 : 0);
    const hmM = s.match(/^(\d+)\s*h\s*(\d+)\s*m/i);
    if (hmM) return (+hmM[1]) * 60 + (+hmM[2]);
    const hM = s.match(/^([\d.]+)\s*(?:h|hr|hrs|hours?)$/i);
    if (hM) return parseFloat(hM[1]) * 60;
    const n = Number(s);
    if (Number.isFinite(n)) return n > 24 ? n : n * 60;
    return null;
  };
  const normDate = v => {
    if (!v) return null;
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
      const a = +dmy[1], b = +dmy[2], y = +dmy[3];
      const [mo, da] = a > 12 ? [b, a] : [a, b];
      return `${y}-${pad(mo)}-${pad(da)}`;
    }
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return null;
  };
  const normalizeSession = obj => {
    const k = {};
    for (const [key, val] of Object.entries(obj || {})) k[key.toLowerCase().replace(/[^a-z0-9]/g, '')] = val;
    const g = (...names) => {
      for (const n of names) {
        if (k[n] !== undefined && k[n] !== '') return k[n];
      }
      return undefined;
    };
    const date = normDate(g('sessiondate', 'date', 'night', 'day'));
    if (!date) return null;
    const rawMin = g('usageminutes', 'durationminutes', 'minutes');
    const rawHrs = g('usagehours', 'hours', 'usage', 'duration', 'totaltime', 'usagetime');
    const usage_minutes = rawMin !== undefined ? toNum(rawMin) : parseUsageToMin(rawHrs);

    const row = {
      session_date: date,
      first_on: g('firston', 'start', 'sessionstart') || null,
      last_off: g('lastoff', 'end', 'sessionend') || null,
      usage_minutes: isN(usage_minutes) ? usage_minutes : null,
      ahi: toNum(g('ahi')),
      ai: toNum(g('ai', 'apneaindex')),
      hi: toNum(g('hi', 'hypopneaindex')),
      oai: toNum(g('oai', 'obstructiveindex')),
      cai: toNum(g('cai', 'centralindex')),
      uai: toNum(g('uai', 'unclassifiedindex')),
      leak_50: toNum(g('leak50', 'leakmed', 'leakmedian', 'medianleak', 'leakavg', 'leak')),
      leak_95: toNum(g('leak95', 'leakp95', 'p95leak', 'leak95th')),
      leak_max: toNum(g('leakmax', 'maxleak')),
      press_50: toNum(g('press50', 'pressure50', 'pressmed', 'pressuremed', 'medianpressure', 'pressuremedian', 'pressure')),
      press_95: toNum(g('press95', 'pressure95', 'pressp95', 'pressurep95', 'p95pressure', 'pressure95th')),
      press_max: toNum(g('pressmax', 'pressuremax', 'maxpressure')),
      resp_rate_50: toNum(g('resprate50', 'resprate', 'rr', 'rravg', 'respiratoryrate', 'bpm')),
      min_vent_50: toNum(g('minvent50', 'minvent', 'mv')),
      oa_count: toNum(g('oacount', 'oa', 'obstructive')),
      ca_count: toNum(g('cacount', 'ca', 'central')),
      h_count: toNum(g('hcount', 'h', 'hypopnea')),
      ua_count: toNum(g('uacount', 'ua', 'unclassified')),
      rera_count: toNum(g('reracount', 'rera')),
      csr_minutes: toNum(g('csrminutes', 'csr')),
      settings: obj.settings && typeof obj.settings === 'object' ? obj.settings : null,
      stats: obj.stats && typeof obj.stats === 'object' ? obj.stats : null,
    };
    if (!row.settings) {
      const sMap = {};
      const m = g('mode', 'therapymode'); if (m !== undefined) sMap.mode = m;
      const pr = g('pressurerange', 'pressure'); if (typeof pr === 'string' && /–|-/.test(pr)) sMap.pressure_range = pr;
      const mn = g('minpressure', 'minpress'); if (mn !== undefined) sMap.min_pressure = mn;
      const mx = g('maxpressure', 'maxpress'); if (mx !== undefined) sMap.max_pressure = mx;
      const sp = g('startpressure', 'startpress'); if (sp !== undefined) sMap.start_pressure = sp;
      const rp = g('ramp', 'ramptime'); if (rp !== undefined) sMap.ramp = rp;
      const ep = g('epr', 'eprlevel'); if (ep !== undefined) sMap.epr = ep;
      const hm = g('humidifier', 'humidity'); if (hm !== undefined) sMap.humidifier = hm;
      const mk = g('masktype', 'mask'); if (mk !== undefined) sMap.mask_type = mk;
      const tb = g('tubetype', 'tube'); if (tb !== undefined) sMap.tube_type = tb;
      if (Object.keys(sMap).length) row.settings = sMap;
    }
    return row;
  };

  function splitCsvLine(line, delim) {
    const out = []; let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === delim && !inQ) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function parseInputData(rawText) {
    const text = String(rawText || '').trim();
    if (!text) throw new Error('Paste or upload CPAP JSON, CSV, or tabular text data first.');
    let patient = {};
    let rows = [];
    let latestDetail = { series: null, events: [] };

    if (text[0] === '{' || text[0] === '[') {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        rows = parsed.map(normalizeSession).filter(Boolean);
      } else if (parsed && typeof parsed === 'object') {
        if (parsed.patient && typeof parsed.patient === 'object') patient = parsed.patient;
        const arr = parsed.sessions || parsed.nights || parsed.data || parsed.records || [];
        if (Array.isArray(arr)) rows = arr.map(normalizeSession).filter(Boolean);
        else {
          const single = normalizeSession(parsed);
          if (single) rows = [single];
        }
        if (parsed.latestDetail && typeof parsed.latestDetail === 'object') {
          latestDetail = {
            series: parsed.latestDetail.series || parsed.latestSeries || parsed.series || null,
            events: parsed.latestDetail.events || parsed.events || [],
          };
        } else {
          latestDetail = {
            series: parsed.latestSeries || parsed.series || null,
            events: Array.isArray(parsed.events) ? parsed.events : [],
          };
        }
      }
    } else {
      // CSV / TSV
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length < 2) throw new Error('CSV/text input needs a header row and at least one data row.');
      const delim = lines[0].includes('\t') ? '\t' : (lines[0].split(';').length > lines[0].split(',').length ? ';' : ',');
      const headers = splitCsvLine(lines[0], delim);
      for (let i = 1; i < lines.length; i++) {
        const vals = splitCsvLine(lines[i], delim);
        if (!vals.length) continue;
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = vals[idx] ?? ''; });
        const norm = normalizeSession(obj);
        if (norm) rows.push(norm);
      }
    }

    if (!rows.length) {
      throw new Error('Could not find any valid dated CPAP session rows in the input. Include at least a "date" (or "session_date") column.');
    }
    rows.sort((a, b) => a.session_date.localeCompare(b.session_date));
    return { patient, rows, latestDetail };
  }

  root.MFZReport = {
    MFZ_REPORT_CSS,
    buildUnifiedReportHTML,
    buildStandaloneDocument,
    bindSortToggle,
    parseInputData,
    detectAnomalies,
  };
})(window);
