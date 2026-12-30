/* =====================================================================
   زیلو ۳ بعدی و تحلیل مشارکت | منطقه ۱ تهران (نسخه ۶.۲)
   MapLibre GL JS + موتور امتیازدهی مشارکت (scoring.js)
   نسخه ۴: فیلتر زمین قابل ساخت (R/M)، بارگذاری مرحله‌ای موازی،
   لیبل نقشه پایه، شیت جمع‌وجور موبایل و لینک‌های اشتراکی
   نسخه ۵: شبیه‌ساز ساخت سه‌بعدی (قبل/بعد) + مخروط ویوی شمالی،
   شاخص سهولت معامله، کارت ارائه PNG، مقایسه کنار هم و رشد محله‌ها
   نسخه ۵.۱: دید شفاف پلاک در زوم نزدیک (محو نرم بناها)، خیابان‌های پرکنتراست و نام فارسی معابر (DOM)،
   مرز و گوشه‌های قطعه انتخاب‌شده، کد پلاک GIS (parcel1) و پلاک‌های ثبت‌شده OpenStreetMap
   ===================================================================== */
(function () {
  'use strict';

  var VER = '6.2';
  var EMPTY_FC = { type: 'FeatureCollection', features: [] };
  var RAW = {};
  window.ZD = { add: function (name, obj) { RAW[name] = obj; } };

  /* ------------------------------------------------------------------ *
   * 0) ابزارهای کمکی
   * ------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }
  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  var nfCache = {};
  function fmt(n, d) {
    if (n == null || n === '' || isNaN(n)) return '—';
    d = d || 0;
    var f = nfCache['f' + d] || (nfCache['f' + d] = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
    return f.format(n);
  }
  function fmtMoney(million) {
    if (million == null || isNaN(million)) return '—';
    var a = Math.abs(million);
    if (a >= 1000) return fmt(million / 1000, a >= 10000 ? 0 : 1) + ' میلیارد تومان';
    return fmt(million, 0) + ' میلیون تومان';
  }
  /* ------------------------------------------------------------------ *
   * 0.5) v6.1 — FMT: تنها منبع قالب‌بندی اعداد (Single Source of Truth)
   *   هر عدد نمایشی برنامه (مساحت، امتیاز، درصد، پول، طبقات، تعداد)
   *   فقط از این پنجره عبور می‌کند؛ بنابراین فهرست، بازرس، جدول مقایسه و
   *   کارت ارائه PNG دقیقاً یک عدد نشان می‌دهند.
   * ------------------------------------------------------------------ */
  var FMT_RULES = {
    area: 'مترمربع — گرد به نزدیک‌ترین عدد صحیح (بدون اعشار نمایشی)',
    score: 'امتیاز ۰–۱۰۰ — حداکثر یک رقم اعشار و حذف اعشار صفر (۹۲٫۷ / ۹۰ / ۸۸)',
    pct: 'درصد — پیش‌فرض بدون اعشار',
    money: 'میلیون تومان ورودی → میلیون/میلیارد تومان خروجی',
    floors: 'تعداد طبقه — عدد صحیح + واحد «طبقه»'
  };
  var FMT = {
    /* عدد خام با ارقام فارسی و جداکننده هزارگان */
    num: function (v, d) { return fmt(v, d); },
    /* مساحت: منبع عددی یکتاست (هندسه parcel1 / بسته تجمیعی / بنا ۱۴۰۲) و گردشدن فقط این‌جا رخ می‌دهد */
    area: function (m2) {
      if (m2 == null || m2 === '' || isNaN(m2)) return '—';
      return fmt(Math.round(+m2), 0);
    },
    areaTxt: function (m2) { var t = FMT.area(m2); return t === '—' ? '—' : t + ' م²'; },
    /* امتیاز: یک رقم اعشار، و اگر عدد صحیح است بدون «٫۰» */
    score: function (s) {
      if (s == null || s === '' || isNaN(s)) return '—';
      var r = Math.round(+s * 10) / 10;
      return Math.abs(r - Math.round(r)) < 0.05 ? fmt(Math.round(r), 0) : fmt(r, 1);
    },
    pct: function (p, d) {
      if (p == null || p === '' || isNaN(p)) return '—';
      return fmt(+p, d == null ? 0 : d) + '٪';
    },
    floors: function (f) {
      if (f == null || f === '' || isNaN(f)) return '—';
      return fmt(+f, 0) + ' طبقه';
    },
    money: function (million) { return fmtMoney(million); },
    pricePerM2: function (v) { return fmt(+v, 0) + ' م.ت/م²'; },
    /* v6.2 — نرخ مرجع بازار: عدد صحیح + واحد «م/م²» (میلیون تومان بر مترمربع) */
    rate: function (v) { if (v == null || v === '' || isNaN(v)) return '—'; return fmt(+v, 0) + ' م/م²'; },
    count: function (n) { return fmt(n, 0); },
    unit: function (n, w) { return fmt(n, 0) + ' ' + w; },
    delta: function (d, unitTxt) {
      var a = Math.abs(+d || 0);
      if (a < 0.05) return 'بدون تغییر';
      var dec = Math.abs(a - Math.round(a)) < 0.05 ? 0 : 1;
      return (d > 0 ? '+' : '−') + fmt(a, dec) + (unitTxt ? ' ' + unitTxt : '');
    }
  };

  /* ------------------------------------------------------------------ *
   * 0.6) v6.2 — مرجع قیمت نوساز ۱۵۰م+ (دی ۱۴۰۵)
   *   منبع یکتای داده: data/market_prices.js (موج ۱). هیچ قیمتی برای محله‌های
   *   بیرون از فهرست ۱۲گانه ساخته یا حدس زده نمی‌شود؛ lookup برای آن‌ها null است.
   * ------------------------------------------------------------------ */
  var PRICE_MIN = 400, PRICE_MAX = 2200, PRICE_STEP = 5;
  var MPIDX = null;
  function mpIndex() {
    if (MPIDX) return MPIDX;
    var d = RAW.market_prices; if (!d || !d.entries) return null;
    var byGis = {}, byKey = {}, chipsByHood = {};
    d.entries.forEach(function (e) {
      byKey[e.key] = e;
      (e.gis || []).forEach(function (g) { if (!byGis[g]) byGis[g] = e; });
      (e.hosts || []).forEach(function (h) { (chipsByHood[h] = chipsByHood[h] || []).push(e); });
    });
    MPIDX = { data: d, entries: d.entries, byGis: byGis, byKey: byKey, chipsByHood: chipsByHood };
    return MPIDX;
  }
  function mpForHood(hood) {
    var ix = mpIndex(); if (!ix || !hood) return null;
    return ix.byGis[hood] || null;
  }
  function mpChipsForHood(hood) {
    var ix = mpIndex(); if (!ix || !hood) return [];
    return ix.chipsByHood[hood] || [];
  }
  function mpEntryByKey(key) {
    var ix = mpIndex(); if (!ix || !key) return null;
    return ix.byKey[key] || null;
  }
  function mpMode() { return state.priceMode === 'mean' ? 'mean' : 'median'; }
  function mpModeWord(m) { return m === 'mean' ? 'میانگین' : 'میانه'; }
  function mpStat(entry, m) {
    if (!entry) return null;
    return +entry[(m === 'mean' ? 'mean' : 'median')];
  }
  /* خط مبنای نرخ (در کارت ارائه PNG، کپی خلاصه و روش‌شناسی یکسان) */
  function mpSourceLine(calc) {
    var mode = mpMode();
    if (!calc || !calc.mpRef || calc.mpOverride) {
      return 'مبنای نرخ: نرخ دستی/فرضی (' + FMT.rate(calc ? calc.price : null) + ')';
    }
    var e = mpEntryByKey(calc.mpRef);
    if (!e) return 'مبنای نرخ: نرخ دستی/فرضی (' + FMT.rate(calc.price) + ')';
    return 'مبنای نرخ: ' + mpModeWord(mode) + ' نوساز ۱۵۰م+ ' + e.name + ' (' + FMT.rate(mpStat(e, mode)) + ' · ' + 'دی ۱۴۰۵' + ')';
  }
  function mpShortBadge(calc) {
    if (!calc || !calc.mpRef) return 'مرجع دی ۱۴۰۵ برای این محله ثبت نشده — نرخ دستی/فرضی';
    if (calc.mpOverride) return 'نرخ دستی/فرضی';
    var e = mpEntryByKey(calc.mpRef); if (!e) return 'نرخ دستی/فرضی';
    return mpModeWord(mpMode()) + ' نوساز ۱۵۰م+ ' + e.name + ': ' + FMT.rate(mpStat(e, mpMode()));
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n, len) { n = String(n); while (n.length < len) n = '0' + n; return n; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function nextFrame() { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); }
  function toAsciiDigits(s) {
    return String(s || '').replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); });
  }
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[يىئ]/g, 'ی').replace(/ك/g, 'ک').replace(/[ۀة]/g, 'ه').replace(/[أإآ]/g, 'ا')
      .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e\ufeff]/g, '')
      .replace(/[\u064B-\u065F\u0640]/g, '')
      .replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/[^\p{L}\p{N}]/gu, '');
  }
  function debounce(fn, ms) {
    var t = 0;
    return function () {
      var a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
  }
  var toastTimer = 0;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }
  function copyText(txt) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }
  function b64ToBytes(b64) {
    var bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  /* ------------------------------------------------------------------ *
   * 1) وضعیت برنامه
   * ------------------------------------------------------------------ */
  var BOOT = { t0: performance.now(), timing: {} };
  var CORE = null, ZONING = null, PARKS = null, TOWERS = null;
  var AGG = null, DASH = null, TOURS = null;
  var P = null;      // parcels: {fc, attr, n, cx, cy, byLp, lpCodes, ...}
  var B = null;      // buildings: {fc, attr, n}
  var R = null;      // roads: {fc, attr, n}
  var map = null;

  var state = {
    ready: false,
    theme: 'dark',
    basemap: 'sat',
    colorMode: 'jv',
    builtFilter: 'all',
    rmOnly: true,          // v4: فیلتر «فقط قابل ساخت (R/M)» — پیش‌فرض روشن
    labels: true,          // v4: لیبل نقشه پایه Esri
    labelsAuto: true,      // تا وقتی کاربر دست نزده، در حالت «وضعیت ساخت» خودکار خاموش
    tilesReady: { parcels: false, buildings: false, roads: false },
    phase2: false,         // بارگذاری پس‌زمینه (جزئیات) تمام شد
    urlReady: false,       // پس از اعمال پارامترهای URL، نوشتن URL مجاز است
    layers: { buildings: true, towers: true, parcels: true, zoning: true, parks: true, comm: true, agg: true },
    oppsTab: 'single',
    agg: { hood: '', area: 0, owners: 0, built: 'all', limit: 80, filtered: [] },
    aggCalc: null, aggCalcId: -1, cameFromAgg: -1,
    hoodsSort: { key: 'meanJv', dir: -1 },
    tour: null, tourRaf: 0, tourLast: 0,
    lblRaf: 0,
    sel: null,
    hover: null,
    drawer: null,
    cameFrom: null,
    orbit: false,
    is3D: true,
    calc: null,
    calcParcel: -1,
    sl: { parcels: [], aggs: [], landmarks: [] },
    sim: null,             // v5: وضعیت شبیه‌ساز ساخت سه‌بعدی
    autoHide: true,        // v5.1: پنهان‌سازی خودکار بناها در زوم نزدیک (پیش‌فرض روشن)
    streetsClose: true,    // v5.1: خیابان‌های پرکنتراست + برچسب فارسی معابر
    showParcelCodes: true, // v5.1: برچسب کد پلاک GIS (parcel1)
    showOsmPlaques: true,  // v5.1: برچسب پلاک‌های ثبت‌شده OpenStreetMap
    visOverride: null,     // v5.1: null | 'show' | 'hide' — تغییر دستی کلید شناور
    bldShown: true,        // v5.1: وضعیت مطلوب نمایش ساختمان‌های سه‌بعدی
    v51Anim: 0,            // v5.1: توکن انیمیشن محو/ظاهر بناها
    _v51Close: false, _v51Hud: false,
    pitch: null,           // v5: کارت ارائه
    hoodsMode: 'matrix',   // v5: حالت داشبورد محله‌ها (matrix | growth)
    priceMode: 'median',   // v6.2: آماره پیش‌فرض مرجع قیمت نوساز ۱۵۰م+ (median | mean)
    opps: { hood: '', area: 0, group: 'RM', score: 55, built: 'all', limit: 80, filtered: [] },
    search: { results: [], active: -1 },
    zcColors: [],
    zoneCenters: [],
    lmMarkers: [],
    commMarkers: [],
    roadMarkers: [],
    beacon: null,
    hoverRaf: 0,
    lastPoint: null,
    tiles: { loaded: new Set(), err: new Set(), lastKey: '' }
  };
  function parcelCode(i) { return pad(P.attr.linkidb[i], 8) + pad(P.attr.lpSuffix[i], 3); }

  /* ------------------------------------------------------------------ *
   * 2) بارگذاری و رمزگشایی داده‌ها
   * ------------------------------------------------------------------ */
  function setLoader(pct, text) {
    var f = $('loader-fill'), s = $('loader-step');
    if (f) f.style.width = pct + '%';
    if (s && text) s.textContent = text;
  }
  function withVer(url) {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + VER;
  }
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = withVer(src); s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('بارگذاری اسکریپت ناموفق بود: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function decodeAttrs(raw, n) {
    var bytes = b64ToBytes(raw.attr);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var off = 0, out = {};
    for (var c = 0; c < raw.cols.length; c++) {
      var name = raw.cols[c][0], typ = raw.cols[c][1];
      off = (off + 3) & ~3;
      if (typ === 'u8') { out[name] = new Uint8Array(bytes.buffer, bytes.byteOffset + off, n); off += n; }
      else if (typ === 'i8') { out[name] = new Int8Array(bytes.buffer, bytes.byteOffset + off, n); off += n; }
      else if (typ === 'u16') { out[name] = new Uint16Array(bytes.buffer, bytes.byteOffset + off, n); off += n * 2; }
      else if (typ === 'u32') { out[name] = new Uint32Array(bytes.buffer, bytes.byteOffset + off, n); off += n * 4; }
      else if (typ === 'f32') { out[name] = new Float32Array(bytes.buffer, bytes.byteOffset + off, n); off += n * 4; }
      else throw new Error('نوع ستون ناشناخته: ' + typ);
    }
    return out;
  }

  /* ZG2 binary → GeoJSON FeatureCollection */
  function decodeGeomFC(raw, kind, propsFn) {
    var bytes = b64ToBytes(raw.geo);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var off = 4;
    var nFeat = dv.getUint32(off, true); off += 4;
    var nParts = dv.getUint32(off, true); off += 4;
    var nVerts = dv.getUint32(off, true); off += 4;
    var FT = new Uint32Array(nFeat + 1), i;
    for (i = 0; i <= nFeat; i++) { FT[i] = dv.getUint32(off, true); off += 4; }
    var PV = new Uint32Array(nParts + 1);
    for (i = 0; i <= nParts; i++) { PV[i] = dv.getUint32(off, true); off += 4; }
    off += nParts; // partType
    var LON0 = 51.36, LAT0 = 35.76, Q = 1e-5;
    var lons = new Float64Array(nVerts), lats = new Float64Array(nVerts);
    var p = off;
    for (var part = 0; part < nParts; part++) {
      var v0 = PV[part], v1 = PV[part + 1];
      if (v0 >= v1) continue;
      var b, val, shift;
      b = bytes[p++]; val = b & 127; shift = 7; while (b & 128) { b = bytes[p++]; val |= (b & 127) << shift; shift += 7; }
      var lonQ = val;
      b = bytes[p++]; val = b & 127; shift = 7; while (b & 128) { b = bytes[p++]; val |= (b & 127) << shift; shift += 7; }
      var latQ = val;
      lons[v0] = LON0 + lonQ * Q; lats[v0] = LAT0 + latQ * Q;
      for (var v = v0 + 1; v < v1; v++) {
        b = bytes[p++]; val = b & 127; shift = 7; while (b & 128) { b = bytes[p++]; val |= (b & 127) << shift; shift += 7; }
        var dlon = (val >>> 1) ^ -(val & 1);
        b = bytes[p++]; val = b & 127; shift = 7; while (b & 128) { b = bytes[p++]; val |= (b & 127) << shift; shift += 7; }
        var dlat = (val >>> 1) ^ -(val & 1);
        lonQ += dlon; latQ += dlat;
        lons[v] = LON0 + lonQ * Q; lats[v] = LAT0 + latQ * Q;
      }
    }
    var attr = decodeAttrs(raw, nFeat);
    var feats = new Array(nFeat);
    for (var f = 0; f < nFeat; f++) {
      var p0 = FT[f], p1 = FT[f + 1], parts = [];
      for (var pp = p0; pp < p1; pp++) {
        var a0 = PV[pp], a1 = PV[pp + 1], co = new Array(a1 - a0);
        for (var vv = a0; vv < a1; vv++) co[vv - a0] = [lons[vv], lats[vv]];
        parts.push(co);
      }
      var geometry;
      if (kind === 'poly') geometry = { type: 'Polygon', coordinates: parts };
      else if (parts.length === 1) geometry = { type: 'LineString', coordinates: parts[0] };
      else geometry = { type: 'MultiLineString', coordinates: parts };
      feats[f] = { type: 'Feature', id: f, properties: propsFn(f, attr), geometry: geometry };
    }
    return { fc: { type: 'FeatureCollection', features: feats }, attr: attr, n: nFeat };
  }

  function ringCentroid(ring) {
    var a = 0, cx = 0, cy = 0, n = ring.length;
    if (n < 3) return [ring[0][0], ring[0][1]];
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var x0 = ring[j][0], y0 = ring[j][1], x1 = ring[i][0], y1 = ring[i][1];
      var f = x0 * y1 - x1 * y0;
      a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
    }
    if (Math.abs(a) < 1e-14) return [ring[0][0], ring[0][1]];
    return [cx / (3 * a), cy / (3 * a)];
  }
  function bboxCenterGeom(g) {
    var minx = 999, miny = 999, maxx = -999, maxy = -999;
    function walk(c) {
      if (typeof c[0] === 'number') {
        if (c[0] < minx) minx = c[0]; if (c[0] > maxx) maxx = c[0];
        if (c[1] < miny) miny = c[1]; if (c[1] > maxy) maxy = c[1];
      } else { for (var i = 0; i < c.length; i++) walk(c[i]); }
    }
    walk(g.coordinates);
    return [(minx + maxx) / 2, (miny + maxy) / 2];
  }

  /* v4: رمزگشایی مرحله‌ای — هسته (موج ۱) و جزئیات (موج ۲، پس از نخستین رنگ‌آمیزی نقشه) */
  function decodeCoreStage() {
    CORE = RAW.core; TOWERS = RAW.towers;
    var tfeats = new Array(TOWERS.length), lpts = new Array(TOWERS.length), i;
    for (i = 0; i < TOWERS.length; i++) {
      var t = TOWERS[i];
      tfeats[i] = { type: 'Feature', id: t.i, properties: { h: t.h }, geometry: { type: 'Polygon', coordinates: [t.ring] } };
      var ring = t.ring, sx = 0, sy = 0;
      for (var k = 0; k < ring.length - 1; k++) { sx += ring[k][0]; sy += ring[k][1]; }
      lpts[i] = { type: 'Feature', id: t.i, properties: {}, geometry: { type: 'Point', coordinates: [sx / (ring.length - 1), sy / (ring.length - 1)] } };
    }
    state.towersFC = { type: 'FeatureCollection', features: tfeats };
    state.lmPtsFC = { type: 'FeatureCollection', features: lpts };
    state.zcColors = CORE.zoningRules.map(function (r, idx) {
      var arr = ZS.GROUP_VARIANTS[r.group] || ZS.GROUP_VARIANTS.R;
      var n = 0;
      for (var j = 0; j < idx; j++) if (CORE.zoningRules[j].group === r.group) n++;
      return arr[n % arr.length];
    });
  }

  function decodeParcelsStage() {
    if (P || !RAW.parcels) return;
    // parcels — attrs only (geometry is rendered from prebuilt MVT tiles)
    P = { n: RAW.parcels.n, attr: decodeAttrs(RAW.parcels, RAW.parcels.n) };
    P.cx = P.attr.clon; P.cy = P.attr.clat;
    P.byLp = new Map(); P.lpCodes = new Array(P.n); P.bdCodes = new Array(P.n); P.idMap = new Map();
    var i;
    for (i = 0; i < P.n; i++) {
      var code = parcelCode(i);
      P.lpCodes[i] = code;
      P.byLp.set(code, i);
      P.bdCodes[i] = pad(P.attr.linkidb[i], 8);
      P.idMap.set(P.attr.id[i], i);
    }
    // v3.1 — وضعیت ساخت هر قطعه (۰ زمین، ۱ کم‌تراکم، ۲ ساخته‌شده، ۳ پرتراکم) و شمارش دقیق هر گروه
    P.bs = new Uint8Array(P.n); P.builtCounts = [0, 0, 0, 0];
    // v4 — شمارش تفکیک‌شده R/M در برابر غیر R/M (پهنه‌های S/G)
    P.rmCounts = { rm: [0, 0, 0, 0], all: [0, 0, 0, 0], rmTotal: 0, nonRm: 0 };
    P.zgCounts = { all: [0, 0, 0, 0], land: [0, 0, 0, 0] };
    for (i = 0; i < P.n; i++) {
      var _b = ZS.builtBucket(P.attr.coverage[i]);
      P.bs[i] = _b; P.builtCounts[_b]++;
      P.rmCounts.all[_b]++;
      var _zg = P.attr.zg[i];
      P.zgCounts.all[_zg]++;
      if (P.attr.coverage[i] <= 0) P.zgCounts.land[_zg]++;
      if (_zg <= 1) { P.rmCounts.rm[_b]++; P.rmCounts.rmTotal++; }
    }
    P.rmCounts.nonRm = P.n - P.rmCounts.rmTotal;
  }

  /* ------------------------------------------------------------------ *
   * v6.1 — یافتن پلاک parcel1 زیر هر ساختمان (برای پنل ساختمان‌های خاکستری)
   *   سه لایه دقت: (۱) پلاکِ همان نقطه کلیک از لایه نقشه، (۲) جست‌وجوی
   *   نقطه‌درچندضلعی روی حلقه واقعی قطعه، (۳) نزدیک‌ترین مرکز قطعه با برچسب
   *   «نزدیک‌ترین» تا هیچ‌گاه عدد ساختگی نشان داده نشود.
   * ------------------------------------------------------------------ */
  var PG = null;
  function parcelGrid() {
    if (PG || !P) return PG;
    var cell = 0.0006;
    PG = { cell: cell, map: new Map() };
    for (var i = 0; i < P.n; i++) {
      var kx = Math.floor(P.cx[i] / cell), ky = Math.floor(P.cy[i] / cell), key = kx + '_' + ky;
      var arr = PG.map.get(key);
      if (!arr) { arr = []; PG.map.set(key, arr); }
      arr.push(i);
    }
    return PG;
  }
  function nearestParcels(lon, lat, maxM) {
    var g = parcelGrid(); if (!g) return [];
    var cell = g.cell, kx = Math.floor(lon / cell), ky = Math.floor(lat / cell);
    var kxm = 111320 * Math.cos(lat * Math.PI / 180), kym = 110540, out = [];
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
      var arr = g.map.get((kx + dx) + '_' + (ky + dy)); if (!arr) continue;
      for (var j = 0; j < arr.length; j++) {
        var i = arr[j];
        var d = Math.sqrt(Math.pow((P.cx[i] - lon) * kxm, 2) + Math.pow((P.cy[i] - lat) * kym, 2));
        if (d <= maxM) out.push({ i: i, d: d });
      }
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return out;
  }
  function parcelUnderPoint(lon, lat, optPid) {
    if (!P) return null;
    if (optPid != null && optPid >= 0 && optPid < P.n) return { id: optPid, exact: true, how: 'click', dist: 0 };
    try {
      if (map && map.getLayer('parcels-fill')) {
        /* چند تلاش کوچک اطراف مرکز بنا: بنا معمولاً با فاصله از مرکز پلاک قرار می‌گیرد */
        var offs = [[0, 0], [0, 3], [0, -3], [3, 0], [-3, 0], [0, 6], [0, -6], [6, 0], [-6, 0]];
        for (var oi = 0; oi < offs.length; oi++) {
          var plon = lon + offs[oi][0] / (111320 * Math.cos(lat * Math.PI / 180));
          var plat = lat + offs[oi][1] / 110540;
          var fs = map.queryRenderedFeatures(map.project([plon, plat]), { layers: ['parcels-fill'] });
          if (fs && fs.length && fs[0].id != null && fs[0].id >= 0) return { id: fs[0].id, exact: true, how: 'query', dist: Math.abs(offs[oi][0]) + Math.abs(offs[oi][1]) };
        }
      }
    } catch (e) { }
    var cands = nearestParcels(lon, lat, 70);
    for (var k = 0; k < Math.min(cands.length, 4); k++) {
      var gx = getParcelPolygonEx(cands[k].i);
      if (gx.exact) {
        var ring = polyOuter(gx.geom);
        if (ring && pointInRing(lon, lat, ring)) return { id: cands[k].i, exact: true, how: 'ring', dist: cands[k].d };
      }
    }
    if (cands.length) return { id: cands[0].i, exact: false, how: 'nearest', dist: cands[0].d };
    return null;
  }

  function decodeZoningStage() {
    ZONING = RAW.zoning;
    if (ZONING) state.zoneCenters = ZONING.features.map(function (f) { return bboxCenterGeom(f.geometry); });
  }

  function decodeAggStage() {
    AGG = RAW.aggregations;
    if (!AGG) return;
    state.aggFC = { type: 'FeatureCollection', features: AGG.clusters.map(function (c, idx) {
      return { type: 'Feature', id: idx, properties: { id: c.id, score: c.score, area: c.area, n: c.n }, geometry: c.geom };
    }) };
    state.aggByParcel = new Map();
    AGG.clusters.forEach(function (c, idx) {
      c.members.forEach(function (m) { if (!state.aggByParcel.has(m)) state.aggByParcel.set(m, idx); });
    });
  }

  function decodeExtrasStage() {
    PARKS = RAW.parks || PARKS;
    if (RAW.buildings && !B) B = { n: RAW.buildings.n, attr: decodeAttrs(RAW.buildings, RAW.buildings.n) };
    if (RAW.roads && !R) R = { n: RAW.roads.n, attr: decodeAttrs(RAW.roads, RAW.roads.n) };
    DASH = RAW.dashboard || DASH;
    TOURS = RAW.tours || TOURS;
  }

  /* پروتکل محلی کاشی‌های برداری (MVT) — بدون سرور و سازگار با file:// */
  var TILE_KEY = { parcels: 'tilesParcels', buildings: 'tilesBuildings', roads: 'tilesRoads' };
  function registerTileProtocol() {
    maplibregl.addProtocol('zdt', function (params) {
      var m = /^zdt:\/\/([a-z]+)\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
      if (!m) return Promise.reject(new Error('آدرس کاشی نامعتبر'));
      var layer = m[1], z = m[2], x = +m[3], y = +m[4];
      var pack = RAW[TILE_KEY[layer]];
      var b64 = pack && pack[z] && pack[z][x + '_' + y];
      if (!b64) return Promise.resolve({ data: new ArrayBuffer(0) });
      var bytes = b64ToBytes(b64);
      return Promise.resolve({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    });
  }

  /* ------------------------------------------------------------------ *
   * 3) نقشه MapLibre — استایل، منابع، لایه‌ها
   * ------------------------------------------------------------------ */
  var SKY = {
    dark: { 'sky-color': '#0a1222', 'sky-horizon-blend': 0.55, 'horizon-color': '#283a57', 'horizon-fog-blend': 0.65, 'fog-color': '#0a1222', 'fog-ground-blend': 0.32, 'atmosphere-blend': 0.5 },
    light: { 'sky-color': '#dbe7f5', 'sky-horizon-blend': 0.55, 'horizon-color': '#a9bbd4', 'horizon-fog-blend': 0.65, 'fog-color': '#e7eef7', 'fog-ground-blend': 0.32, 'atmosphere-blend': 0.5 }
  };
  var LIGHT = {
    dark: { anchor: 'viewport', color: '#fff3dc', intensity: 0.5, position: [1.25, 232, 34] },
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.42, position: [1.25, 232, 34] }
  };

  function zoningMatchExpr() {
    var e = ['match', ['get', 'zc']];
    for (var i = 0; i < state.zcColors.length; i++) { e.push(i, state.zcColors[i]); }
    e.push('#64748b');
    return e;
  }
  function colorExprFor(mode) {
    return mode === 'zone' ? zoningMatchExpr() : (mode === 'area' ? AREA_COLOR_EXPR : (mode === 'built' ? BUILT_COLOR_EXPR : JV_COLOR_EXPR));
  }
  var JV_COLOR_EXPR = ['step', ['get', 'jv'], '#475569', 40, '#a05f2a', 55, '#e0902a', 65, '#2dd4a7', 75, '#10b981', 85, '#fbbf24'];
  var AREA_COLOR_EXPR = ['step', ['get', 'ar'], '#475569', 300, '#155e75', 600, '#0e7490', 1000, '#06b6d4', 2000, '#67e8f9', 5000, '#fbbf24'];
  /* v3.1 — bs: 0 فاقد بنا/زمین، 1 کم‌تراکم، 2 ساخته‌شده، 3 پرتراکم */
  var BUILT_COLOR_EXPR = ['match', ['get', 'bs'], 0, '#f59e0b', 1, '#10b981', 2, '#3b82f6', '#64748b'];
  var BUILT_FILTER_KEYS = ['all', 'land', 'low', 'built', 'dense'];

  function buildStyle() {
    var dark = state.theme === 'dark';
    var bgOffline = dark ? '#0e192b' : '#e9eef6';
    return {
      version: 8,
      sky: SKY[state.theme],
      light: LIGHT[state.theme],
      sources: {
        'base-sat': {
          type: 'raster', tileSize: 256, maxzoom: 19,
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          attribution: 'تصاویر ماهواره‌ای © Esri, Maxar, Earthstar Geographics'
        },
        'base-sat-roads': {
          type: 'raster', tileSize: 256, maxzoom: 19,
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}']
        },
        'base-sat-labels': {
          type: 'raster', tileSize: 256, maxzoom: 19,
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}']
        },
        'base-dark': {
          type: 'raster', tileSize: 256, maxzoom: 16,
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
          attribution: '© Esri, HERE, Garmin, © OpenStreetMap contributors'
        },
        'base-light': {
          type: 'raster', tileSize: 256, maxzoom: 19,
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
          attribution: '© Esri, HERE, Garmin, © OpenStreetMap contributors'
        },
        'communities': { type: 'geojson', data: CORE.communities },
        'zoning': { type: 'geojson', data: ZONING || EMPTY_FC },
        'parks': { type: 'geojson', data: PARKS || EMPTY_FC },
        /* v4: tileSize 64 → سطح زوم پوشش از ۱۵ به ۱۲ می‌آید تا کاشی‌های z15 از نمای کل منطقه هم بارگذاری شوند (نه فقط z≥15) */
        'parcels': { type: 'vector', tiles: ['zdt://parcels/{z}/{x}/{y}'], minzoom: 15, maxzoom: 15, attribution: '' },
        'buildings': { type: 'vector', tiles: ['zdt://buildings/{z}/{x}/{y}'], minzoom: 15, maxzoom: 15, attribution: '' },
        'roads': { type: 'vector', tiles: ['zdt://roads/{z}/{x}/{y}'], minzoom: 15, maxzoom: 15, attribution: '' },
        'towers': { type: 'geojson', data: state.towersFC },
        'lm-points': { type: 'geojson', data: state.lmPtsFC },
        'aggregations': { type: 'geojson', data: state.aggFC || EMPTY_FC },
        'ghost': { type: 'geojson', data: EMPTY_FC },
        'north-cone': { type: 'geojson', data: EMPTY_FC },
        'sel-parcel': { type: 'geojson', data: EMPTY_FC },
        'sel-parcel-pts': { type: 'geojson', data: EMPTY_FC }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': dark ? '#070c17' : '#e4ebf4' } },
        /* --- نقشه‌های پایه --- */
        { id: 'base-sat', type: 'raster', source: 'base-sat', layout: { visibility: 'visible' } },
        { id: 'base-sat-roads', type: 'raster', source: 'base-sat-roads', paint: { 'raster-opacity': state.streetsClose ? ['interpolate', ['linear'], ['zoom'], 15.4, 0.55, 16.8, 0.14] : 0.55 }, layout: { visibility: (state.basemap === 'sat' && state.labels) ? 'visible' : 'none' } },
        { id: 'base-sat-labels', type: 'raster', source: 'base-sat-labels', paint: { 'raster-opacity': state.streetsClose ? ['interpolate', ['linear'], ['zoom'], 15.4, 0.88, 16.6, 0.26] : 0.88 }, layout: { visibility: (state.basemap === 'sat' && state.labels) ? 'visible' : 'none' } },
        { id: 'base-dark', type: 'raster', source: 'base-dark', layout: { visibility: 'none' } },
        { id: 'base-light', type: 'raster', source: 'base-light', layout: { visibility: 'none' } },
        /* --- پایه برداری آفلاین --- */
        { id: 'off-comm-fill', type: 'fill', source: 'communities', layout: { visibility: 'none' }, paint: { 'fill-color': dark ? '#1b2b46' : '#f6f8fb', 'fill-opacity': 1 } },
        { id: 'off-comm-line', type: 'line', source: 'communities', layout: { visibility: 'none' }, paint: { 'line-color': dark ? '#3b4f6e' : '#b6c2d3', 'line-width': 1.1 } },
        { id: 'roads-line', type: 'line', source: 'roads', 'source-layer': 'roads', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: {
            'line-color': ['match', ['get', 'c'], 0, dark ? '#cbd5e1' : '#7c8ba1', 1, dark ? '#b6c4d9' : '#8494aa', 2, dark ? '#9fb0c9' : '#8f9eb3', 3, dark ? '#8496b1' : '#9aa8bb', 4, dark ? '#5d6e88' : '#b3bfce', 5, dark ? '#46566e' : '#c5cfdb', dark ? '#3b4a61' : '#cfd7e2'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'c'], 0, 1.6, 1, 1.2, 2, 0.9, 3, 0.6, 4, 0.3, 5, 0.25, 0.2], 15, ['match', ['get', 'c'], 0, 5.5, 1, 4.4, 2, 3.2, 3, 2.2, 4, 1.1, 5, 0.7, 0.4]]
          } },
        /* --- لایه‌های موضوعی --- */
        { id: 'zoning-fill', type: 'fill', source: 'zoning', paint: { 'fill-color': zoningMatchExpr(), 'fill-opacity': 0.1 } },
        { id: 'zoning-line', type: 'line', source: 'zoning', paint: { 'line-color': zoningMatchExpr(), 'line-width': 1.1, 'line-opacity': 0.72 } },
        { id: 'parks-fill', type: 'fill', source: 'parks', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#22c55e', 'fill-opacity': 0.22 } },
        { id: 'parks-line', type: 'line', source: 'parks', filter: ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], paint: { 'line-color': '#38bdf8', 'line-width': 1.1, 'line-opacity': 0.5 } },
        { id: 'comm-line', type: 'line', source: 'communities', paint: { 'line-color': dark ? '#8fa3c0' : '#64748b', 'line-width': 1.1, 'line-opacity': 0.55, 'line-dasharray': [2.2, 1.6] } },
        { id: 'comm-sel', type: 'line', source: 'communities', paint: { 'line-color': '#fde047', 'line-width': 3.2, 'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.95, 0] } },
        { id: 'zoning-sel', type: 'line', source: 'zoning', paint: { 'line-color': '#fde047', 'line-width': 3, 'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.95, 0] } },
        /* --- قطعات parcel1 --- */
        { id: 'parcels-fill', type: 'fill', source: 'parcels', 'source-layer': 'parcels', minzoom: 12.2, paint: {
            'fill-color': colorExprFor(state.colorMode),
            'fill-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.9, ['boolean', ['feature-state', 'hover'], false], 0.86, 0.6]
          } },
        { id: 'parcels-line', type: 'line', source: 'parcels', 'source-layer': 'parcels', minzoom: 12.2, paint: {
            'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#fde047', ['boolean', ['feature-state', 'hover'], false], '#ffffff', '#0a1322'],
            'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 1, ['boolean', ['feature-state', 'hover'], false], 1, 0.34],
            'line-width': ['interpolate', ['linear'], ['zoom'],
              12.2, ['case', ['boolean', ['feature-state', 'selected'], false], 2.4, ['boolean', ['feature-state', 'hover'], false], 1.6, 0.35],
              15, ['case', ['boolean', ['feature-state', 'selected'], false], 3.2, ['boolean', ['feature-state', 'hover'], false], 2.2, 0.9],
              17.5, ['case', ['boolean', ['feature-state', 'selected'], false], 3.8, ['boolean', ['feature-state', 'hover'], false], 2.6, 1.4]]
          } },
        /* --- v5.1: خیابان‌های پرکنتراست زوم نزدیک (روی قطعات، زیر بناها) --- */
        { id: 'roads-close-casing', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 15.8, layout: { visibility: state.streetsClose ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: {
            'line-color': v51RoadCasingCol(), 'line-opacity': 0.92,
            'line-width': ['interpolate', ['linear'], ['zoom'],
              15.8, ['match', ['get', 'c'], 0, 6.6, 1, 5.6, 2, 4.6, 3, 3.8, 4, 2.8, 5, 2.0, 1.5],
              17.5, ['match', ['get', 'c'], 0, 11.4, 1, 9.8, 2, 8.2, 3, 6.8, 4, 5.6, 5, 3.5, 2.4],
              18.8, ['match', ['get', 'c'], 0, 15.0, 1, 13.0, 2, 10.8, 3, 8.8, 4, 7.0, 5, 4.5, 3.0]]
          } },
        { id: 'roads-close-line', type: 'line', source: 'roads', 'source-layer': 'roads', minzoom: 15.8, layout: { visibility: state.streetsClose ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: {
            'line-color': v51RoadInnerCol(), 'line-opacity': 1,
            'line-width': ['interpolate', ['linear'], ['zoom'],
              15.8, ['match', ['get', 'c'], 0, 4.4, 1, 3.8, 2, 3.0, 3, 2.4, 4, 1.7, 5, 1.0, 0.6],
              17.5, ['match', ['get', 'c'], 0, 8.8, 1, 7.6, 2, 6.2, 3, 5.0, 4, 3.8, 5, 2.2, 1.3],
              18.8, ['match', ['get', 'c'], 0, 12.0, 1, 10.4, 2, 8.4, 3, 6.8, 4, 5.2, 5, 3.0, 1.6]]
          } },
        /* --- v5.1: برجسته‌سازی مرز و گوشه‌های قطعه انتخاب‌شده --- */
        { id: 'sel-parcel-fill', type: 'fill', source: 'sel-parcel', paint: { 'fill-color': '#fde047', 'fill-opacity': 0.07 } },
        { id: 'sel-parcel-glow', type: 'line', source: 'sel-parcel', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
            'line-color': '#fde047', 'line-opacity': 0.5,
            'line-width': ['interpolate', ['linear'], ['zoom'], 14, 5, 17, 12, 18.5, 16], 'line-blur': 4
          } },
        { id: 'sel-parcel-line', type: 'line', source: 'sel-parcel', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
            'line-color': '#fde047', 'line-opacity': 1,
            'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2.2, 16.8, 3.6, 17.8, 5.2, 18.8, 6.2]
          } },
        { id: 'sel-parcel-inner', type: 'line', source: 'sel-parcel', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
            'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.9, 18.5, 1.6], 'line-dasharray': [1.5, 1.5], 'line-opacity': 0.95
          } },
        { id: 'sel-parcel-corners', type: 'circle', source: 'sel-parcel-pts', paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 3, 17.5, 5.2, 18.5, 6.4],
            'circle-color': '#ffffff', 'circle-stroke-color': '#f59e0b', 'circle-stroke-width': 2
          } },
        /* --- ساختمان‌های سه‌بعدی --- */
        { id: 'buildings-3d', type: 'fill-extrusion', source: 'buildings', 'source-layer': 'buildings', layout: { visibility: (state.tilesReady.buildings && state.layers.buildings) ? 'visible' : 'none' }, paint: {
            'fill-extrusion-color': ['case',
              ['boolean', ['feature-state', 'selected'], false], '#fde047',
              ['boolean', ['feature-state', 'hover'], false], '#f8d57a',
              ['interpolate', ['linear'], ['get', 'h'], 3, dark ? '#3d4c66' : '#7c8ba0', 25, dark ? '#5f7391' : '#93a1b4', 60, dark ? '#93a8c4' : '#b6c2d2', 110, '#d5dfec']],
            'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.88,
            'fill-extrusion-vertical-gradient': true
          } },
        /* --- برج‌های شاخص (۲۲۴ برج) --- */
        { id: 'tower-halo', type: 'circle', source: 'lm-points', paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11.5, 2.5, 14, 6.5, 17, 15],
            'circle-color': '#fbbf24', 'circle-blur': 0.9, 'circle-opacity': 0.34
          } },
        { id: 'towers-3d', type: 'fill-extrusion', source: 'towers', paint: {
            'fill-extrusion-color': ['case',
              ['boolean', ['feature-state', 'selected'], false], '#fef9c3',
              ['boolean', ['feature-state', 'hover'], false], '#ffffff',
              ['interpolate', ['linear'], ['get', 'h'], 15, '#f59e0b', 55, '#f5c451', 130, '#fde68a']],
            'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.94,
            'fill-extrusion-vertical-gradient': true
          } },
        /* --- v3: بسته‌های تجمیعی (هم‌مرزی قطعات) --- */
        { id: 'agg-fill', type: 'fill', source: 'aggregations', minzoom: 13.0, layout: { visibility: state.layers.agg ? 'visible' : 'none' }, paint: { 'fill-color': '#fbbf24', 'fill-opacity': 0.055 } },
        { id: 'agg-glow', type: 'line', source: 'aggregations', minzoom: 13.0, layout: { visibility: state.layers.agg ? 'visible' : 'none', 'line-join': 'round', 'line-cap': 'round' }, paint: {
            'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#34d399', '#fde047'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 13, 3.5, 15, 9, 17, 11], 'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.46, 0.38], 'line-blur': 2 } },
        { id: 'agg-sel-fill', type: 'fill', source: 'aggregations', minzoom: 13.0, layout: { visibility: state.layers.agg ? 'visible' : 'none' }, paint: { 'fill-color': '#34d399', 'fill-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.18, 0] } },
        { id: 'agg-line', type: 'line', source: 'aggregations', minzoom: 13.0, layout: { visibility: state.layers.agg ? 'visible' : 'none', 'line-join': 'round', 'line-cap': 'butt' }, paint: {
            'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#34d399', '#fde047'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.9, 15, 3.4, 17, 4.4],
            'line-opacity': 1,
            'line-dasharray': [2.1, 1.2] } },
        { id: 'agg-sel-line', type: 'line', source: 'aggregations', minzoom: 13.0, layout: { visibility: state.layers.agg ? 'visible' : 'none', 'line-join': 'round', 'line-cap': 'round' }, paint: {
            'line-color': '#a7f3d0', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 2.4, 15, 4.2, 17, 5.6],
            'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.95, 0] } },
        { id: 'agg-hit', type: 'line', source: 'aggregations', minzoom: 13.0, layout: { visibility: state.layers.agg ? 'visible' : 'none', 'line-join': 'round' }, paint: { 'line-color': '#000000', 'line-width': 18, 'line-opacity': 0.012 } },
        /* --- v5: مخروط ویوی شمالی و حجم شبیه‌سازی ساخت --- */
        { id: 'north-cone-fill', type: 'fill', source: 'north-cone', filter: ['==', ['get', 'part'], 'cone'], layout: { visibility: 'visible' }, paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.2 } },
        { id: 'north-cone-line', type: 'line', source: 'north-cone', filter: ['==', ['get', 'part'], 'cone'], layout: { visibility: 'visible', 'line-join': 'round' }, paint: { 'line-color': '#7dd3fc', 'line-width': 2.4, 'line-opacity': 0.95, 'line-dasharray': [1.7, 1.3] } },
        { id: 'north-cone-axis', type: 'line', source: 'north-cone', filter: ['==', ['get', 'part'], 'axis'], layout: { visibility: 'visible' }, paint: { 'line-color': '#fde047', 'line-width': 1.8, 'line-opacity': 0.9, 'line-dasharray': [2.6, 2] } },
        { id: 'ghost-edge', type: 'line', source: 'ghost', filter: ['==', ['get', 'tier'], 0], layout: { visibility: 'visible', 'line-join': 'round' }, paint: { 'line-color': '#e0f2fe', 'line-width': 2.6, 'line-opacity': 1 } },
        { id: 'ghost-3d', type: 'fill-extrusion', source: 'ghost', layout: { visibility: 'visible' }, paint: {
            'fill-extrusion-color': ['match', ['get', 'tier'], 0, '#0ea5e9', 1, '#38bdf8', 2, '#fbbf24', 3, '#e0f2fe', '#38bdf8'],
            'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-base': ['get', 'b'],
            'fill-extrusion-opacity': 0.82,
            'fill-extrusion-vertical-gradient': true
          } }
      ]
    };
  }

  function initMap() {
    registerTileProtocol();
    var style0 = buildStyle();
    map = new maplibregl.Map({
      container: 'map',
      style: style0,
      center: [51.44, 35.802],
      zoom: 12.4,
      pitch: 56,
      bearing: -18,
      minZoom: 10,
      maxZoom: 19,
      maxPitch: 72,
      antialias: true,
      attributionControl: false,
      fadeDuration: 0,
      refreshExpiredTiles: false,
      maxTileCacheSize: 80,
      maxTileCacheZoomLevels: 1,
      maxBounds: [[51.05, 35.50], [51.85, 36.05]]
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

    map.on('error', function (e) {
      var sid = e && e.sourceId;
      if (sid && sid.indexOf('base-') === 0) {
        var k = e.tileID ? String(e.tileID.canonical.z) + '/' + e.tileID.canonical.x + '/' + e.tileID.canonical.y : 'err';
        state.tiles.err.add(k);
        updateTileStatus();
      } else if (e && e.error) {
        console.warn('[map error]', e.error && e.error.message ? e.error.message : e.error);
      }
    });
    map.on('sourcedata', function (e) {
      if (!e.tile || !e.sourceId || e.sourceId.indexOf('base-') !== 0) return;
      var c = e.tile.tileID && e.tile.tileID.canonical;
      var k = e.sourceId + ':' + (c ? c.z + '/' + c.x + '/' + c.y : 't');
      if (e.tile.state === 'loaded') { state.tiles.loaded.add(k); state.tiles.err.delete(k); updateTileStatus(); }
    });
    map.on('mousedown', onUserInteract);
    map.on('touchstart', onUserInteract);
    map.on('wheel', onUserInteract);
  }

  function tileSourceName(key) {
    return { sat: 'ماهواره‌ای', dark: 'خیابانی تیره', light: 'خیابانی روشن', offline: 'برداری آفلاین' }[key] || '';
  }
  function updateTileStatus() {
    var el = $('tile-status'); if (!el) return;
    var txt;
    if (state.basemap === 'offline') {
      el.className = 'tile-status ok';
      txt = 'حالت برداری آفلاین — بدون نیاز به اینترنت یا کاشی خارجی';
    } else {
      var n = state.tiles.loaded.size, errs = state.tiles.err.size;
      if (n > 0) { el.className = 'tile-status ok'; txt = 'کاشی‌های ' + tileSourceName(state.basemap) + ' بارگذاری شد (' + fmt(n) + ' کاشی)'; }
      else if (errs >= 2) { el.className = 'tile-status err'; txt = 'کاشی‌ها بارگذاری نشد — برای حالت آفلاین کلیک کنید'; }
      else { el.className = 'tile-status'; txt = 'در حال بارگذاری کاشی‌های ' + tileSourceName(state.basemap) + '…'; }
    }
    el.querySelector('span').textContent = txt;
  }

  /* ------------------------------------------------------------------ *
   * 4) نقشه پایه، رنگ‌آمیزی، لایه‌ها، تم
   * ------------------------------------------------------------------ */
  function setLayoutVis(id, on) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }
  function setBasemap(key) {
    state.basemap = key;
    var isSat = key === 'sat', isDark = key === 'dark', isLight = key === 'light', isOff = key === 'offline';
    setLayoutVis('base-sat', isSat);
    setLayoutVis('base-sat-roads', isSat && state.labels);
    setLayoutVis('base-sat-labels', isSat && state.labels);
    setLayoutVis('base-dark', isDark); setLayoutVis('base-light', isLight);
    setLayoutVis('off-comm-fill', isOff); setLayoutVis('off-comm-line', isOff);
    setLayoutVis('roads-line', isOff && state.tilesReady.roads);
    document.querySelectorAll('.bm-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.bm === key); });
    state.tiles.loaded.clear(); state.tiles.err.clear();
    updateTileStatus();
    applyThemeToMap();
  }

  /* v4: لیبل نقشه پایه Esri (نام معابر/عارضه‌ها) — قابل خاموش‌کردن؛ در «وضعیت ساخت» خودکار خاموش می‌شود */
  function setBasemapLabels(on, manual) {
    state.labels = !!on;
    if (manual) state.labelsAuto = false;
    if (!map) return;
    var isSat = state.basemap === 'sat';
    setLayoutVis('base-sat-roads', isSat && state.labels);
    setLayoutVis('base-sat-labels', isSat && state.labels);
    var cb = $('tgl-baselabels'); if (cb) cb.checked = state.labels;
  }

  function setColorMode(mode, opts) {
    opts = opts || {};
    if (mode !== 'jv' && mode !== 'zone' && mode !== 'area' && mode !== 'built') mode = 'jv';
    state.colorMode = mode;
    if (map && map.getLayer('parcels-fill')) map.setPaintProperty('parcels-fill', 'fill-color', colorExprFor(mode));
    document.querySelectorAll('#color-modes .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === mode); });
    if (state.labelsAuto) setBasemapLabels(mode !== 'built');
    renderParcelLegend();
    if (opts.sync !== false) syncUrl();
  }
  function renderParcelLegend() {
    var el = $('parcel-legend'), h = '';
    var hasP = !!(P && P.rmCounts);
    var rmNote = '';
    if (state.rmOnly && hasP) {
      rmNote = '<div class="lg-note lg-rm"><b>فقط قابل ساخت (R/M):</b> ' + fmt(P.rmCounts.rmTotal) + ' قطعه رنگی · ' + fmt(P.rmCounts.nonRm) + ' قطعه پهنه S/G (پارک، باغ، خدمات) محو شد.</div>';
    }
    if (state.colorMode === 'jv') {
      ZS.JV_BANDS.forEach(function (b) {
        h += '<div class="lg-item"><span class="lg-sw" style="background:' + b.color + '"></span><span class="lg-lbl"><b>' + b.label + '</b> · ' + b.range + '</span></div>';
      });
      h += '<div class="lg-note">امتیاز ۰ تا ۱۰۰ از ترکیب ۶ زیرشاخه (مساحت، پهنه، هندسه، پتانسیل تخریب، دسترسی، بازار محله) — برآورد تحلیلی.</div>' + rmNote;
    } else if (state.colorMode === 'zone') {
      var groups = [
        { g: 'R', c: ZS.GROUP_COLORS.R, l: 'پهنه سکونت (R)' },
        { g: 'M', c: ZS.GROUP_COLORS.M, l: 'پهنه مختلط (M)' },
        { g: 'S', c: ZS.GROUP_COLORS.S, l: 'پهنه فعالیت (S)' },
        { g: 'G', c: ZS.GROUP_COLORS.G, l: 'پهنه حفاظت سبز و باز (G)' }
      ];
      groups.forEach(function (gr) {
        gr.v = 0;
        CORE.zoningRules.forEach(function (r) { if (r.group === gr.g) gr.v += r.n; });
      });
      groups.forEach(function (gr) {
        h += '<div class="lg-item"><span class="lg-sw" style="background:' + gr.c + '"></span><span class="lg-lbl"><b>' + gr.l + '</b> · ' + fmt(gr.v) + ' ناحیه</span></div>';
      });
      h += '<div class="lg-note">۳۴ کد پهنه در ۴ گروه؛ طیف‌های روشن‌تر/تیره‌تر هر گروه، زیرکدها را نشان می‌دهد. برای جزئیات هر ناحیه روی آن کلیک کنید (با خاموش‌کردن لایه قطعات).</div>' + rmNote;
    } else if (state.colorMode === 'built') {
      if (!hasP) {
        h += '<div class="lg-note lg-loading">در حال بارگذاری شمارش وضعیت ساخت…</div>';
      } else {
        ZS.BUILT_BANDS.forEach(function (b, bi) {
          var n = P.builtCounts[bi], pct = P.n ? (n / P.n * 100) : 0;
          var rmN = P.rmCounts.rm[bi];
          if (state.rmOnly) {
            h += '<div class="lg-item"><span class="lg-sw" style="background:' + b.color + '"></span><span class="lg-lbl"><b>' + b.label + '</b> · <span class="lg-cnt">' + fmt(rmN) + ' قطعه R/M <em>(' + fmt(pct, 1) + '٪ کل)</em></span></span></div>';
          } else {
            h += '<div class="lg-item"><span class="lg-sw" style="background:' + b.color + '"></span><span class="lg-lbl"><b>' + b.label + '</b> · <span class="lg-cnt">' + fmt(n) + ' قطعه <em>(' + fmt(pct, 1) + '٪)</em></span></span></div>';
          }
        });
        if (state.rmOnly) {
          var bfBi = builtFilterIndex(state.builtFilter);
          var excl = P.rmCounts.all[bfBi] - P.rmCounts.rm[bfBi];
          if (bfBi === 0) {
            h += '<div class="lg-note lg-rm"><b>«زمین / فاقد بنا» + قابل ساخت (R/M):</b> ' + fmt(P.rmCounts.rm[0]) + ' قطعه قابل ساخت در برابر ' + fmt(excl) + ' قطعه غیر R/M که حذف شد (G حفاظت سبز/باغ: ' + fmt(P.zgCounts.land[3]) + ' · S فعالیت و خدمات: ' + fmt(P.zgCounts.land[2]) + ').</div>';
          } else if (bfBi > 0) {
            h += '<div class="lg-note lg-rm"><b>فیلتر فعال «' + ZS.BUILT_BANDS[bfBi].tag + '» + قابل ساخت (R/M):</b> ' + fmt(P.rmCounts.rm[bfBi]) + ' قطعه قابل ساخت در برابر ' + fmt(excl) + ' قطعه غیر R/M حذف‌شده.</div>';
          } else {
            h += '<div class="lg-note lg-rm"><b>فقط قابل ساخت (R/M) فعال:</b> از ' + fmt(P.rmCounts.all[0]) + ' قطعه فاقد بنا، ' + fmt(P.rmCounts.rm[0]) + ' قطعه در پهنه R/M قابل ساخت است و ' + fmt(excl) + ' قطعه غیر R/M (G: ' + fmt(P.zgCounts.land[3]) + ' · S: ' + fmt(P.zgCounts.land[2]) + ') محو شد.<br>کل R/M: ' + fmt(P.rmCounts.rmTotal) + ' قطعه · کل غیر R/M: ' + fmt(P.rmCounts.nonRm) + ' قطعه.</div>';
          }
        }
        h += '<div class="lg-note">' + ZS.BUILT_CAVEAT + '.</div>';
      }
    } else {
      ZS.AREA_BANDS.forEach(function (b) {
        h += '<div class="lg-item"><span class="lg-sw" style="background:' + b.color + '"></span><span class="lg-lbl">' + b.label + '</span></div>';
      });
      h += '<div class="lg-note">مساحت محاسبه‌شده روی تصویر مسطح UTM 39N (مترمربع).</div>' + rmNote;
    }
    el.innerHTML = h;
  }

  /* ------------------------------------------------------------------ *
   * 4.5) v3.1 — وضعیت ساخت (زمین / کم‌تراکم / ساخته‌شده / پرتراکم)
   * ------------------------------------------------------------------ */
  function builtFilterIndex(key) {
    var k = BUILT_FILTER_KEYS.indexOf(key);
    return k < 0 ? -1 : k - 1;
  }
  function bsChipHtml(i) {
    var cov = P.attr.coverage[i], bi = P.bs[i], b = ZS.BUILT_BANDS[bi];
    return '<span class="bs-chip ' + b.key + '" title="' + esc(ZS.BUILT_CAVEAT) + '">' +
      '<i class="bs-dot" style="background:' + b.color + '"></i>' + b.tag + ' (' + FMT.pct(cov) + ')</span>';
  }
  function aggBuiltStatus(c) {
    if (c._bs) return c._bs;
    var a = P.attr, n = c.members.length, sum = 0, zero = 0;
    for (var k = 0; k < n; k++) { var v = a.coverage[c.members[k]]; sum += v; if (v === 0) zero++; }
    var avg = n ? sum / n : 0, st;
    if (zero === n) {
      st = { key: 'land', color: '#f59e0b', tag: 'زمین‌های بدون بنا', text: 'زمین‌های بدون بنا · همه اعضا ۰٪', avg: 0 };
    } else {
      var bk = ZS.builtBucket(avg); if (bk < 1) bk = 1;
      var b = ZS.BUILT_BANDS[bk];
      st = { key: b.key, color: b.color, tag: b.tag, text: b.tag + ' · میانگین پوشش ' + FMT.pct(avg, 1), avg: avg };
    }
    c._bs = st;
    return st;
  }
  function aggChipHtml(c) {
    var st = aggBuiltStatus(c);
    return '<span class="bs-chip ' + st.key + '" title="' + esc(ZS.BUILT_CAVEAT) + '">' +
      '<i class="bs-dot" style="background:' + st.color + '"></i>' + st.text + '</span>';
  }
  /* v4 — فیلتر قابل ساخت R/M در ترکیب با فیلتر وضعیت ساخت:
     شرط «قابل ساخت»: zg ≤ 1 یعنی پهنه سکونت (R) یا مختلط (M)؛ S (فعالیت/خدمات) و G (حفاظت سبز/باغ/پارک) محو می‌شوند. */
  function applyBuiltFilterToMap() {
    if (!map || !map.getLayer('parcels-fill')) return;
    var bi = builtFilterIndex(state.builtFilter);
    var rm = !!state.rmOnly;
    var match = null;
    if (bi >= 0 && rm) match = ['all', ['==', ['get', 'bs'], bi], ['<=', ['get', 'zg'], 1]];
    else if (bi >= 0) match = ['==', ['get', 'bs'], bi];
    else if (rm) match = ['<=', ['get', 'zg'], 1];
    var fo, lo;
    if (!match) {
      fo = ['case', ['boolean', ['feature-state', 'selected'], false], 0.9, ['boolean', ['feature-state', 'hover'], false], 0.86, 0.6];
      lo = ['case', ['boolean', ['feature-state', 'selected'], false], 1, ['boolean', ['feature-state', 'hover'], false], 1, 0.34];
    } else {
      var fOn = bi >= 0 ? 0.72 : 0.62, lOn = bi >= 0 ? 0.6 : 0.36;
      fo = ['case', ['boolean', ['feature-state', 'selected'], false], 0.9, ['boolean', ['feature-state', 'hover'], false], 0.88, match, fOn, 0.04];
      lo = ['case', ['boolean', ['feature-state', 'selected'], false], 1, ['boolean', ['feature-state', 'hover'], false], 1, match, lOn, 0.04];
    }
    try {
      map.setPaintProperty('parcels-fill', 'fill-opacity', fo);
      map.setPaintProperty('parcels-line', 'line-opacity', lo);
    } catch (e) { console.warn('applyBuiltFilterToMap', e); }
  }
  function updateBuiltFilterStatus() {
    var st = $('bf-status');
    if (!st) return;
    if (!P || !P.rmCounts) { st.textContent = ''; return; }
    var bi = builtFilterIndex(state.builtFilter);
    if (bi < 0) { st.textContent = ''; return; }
    if (state.rmOnly) {
      st.textContent = fmt(P.rmCounts.rm[bi]) + ' R/M از ' + fmt(P.rmCounts.all[bi]) + ' (حذف: ' + fmt(P.rmCounts.all[bi] - P.rmCounts.rm[bi]) + ')';
    } else {
      st.textContent = 'فعال: ' + fmt(P.rmCounts.all[bi]) + ' از ' + fmt(P.n);
    }
  }
  function updateRmCounts() {
    var el = $('rm-cnt');
    if (!el) return;
    if (!P || !P.rmCounts) { el.textContent = '…'; return; }
    el.textContent = state.rmOnly ? (fmt(P.rmCounts.rmTotal) + ' قطعه R/M') : (fmt(P.n) + ' همه پهنه‌ها');
  }
  function syncRmUi() {
    var t = $('rm-toggle');
    if (t) { t.classList.toggle('on', state.rmOnly); t.setAttribute('aria-checked', state.rmOnly ? 'true' : 'false'); }
    var c = $('of-rm');
    if (c) { c.classList.toggle('on', state.rmOnly); c.setAttribute('aria-pressed', state.rmOnly ? 'true' : 'false'); }
  }
  function setRmOnly(on, opts) {
    opts = opts || {};
    state.rmOnly = !!on;
    syncRmUi();
    updateRmCounts();
    updateBuiltFilterStatus();
    applyBuiltFilterToMap();
    renderParcelLegend();
    if (state.drawer === 'opps' && state.oppsTab === 'single') renderOpps(true);
    if (!opts.silent) toast(state.rmOnly ? 'فقط قابل ساخت (R/M) فعال شد — پهنه‌های S/G محو شدند' : 'فیلتر R/M خاموش شد — همه پهنه‌ها نمایش داده می‌شوند');
    if (opts.sync !== false) syncUrl();
  }
  function setBuiltFilter(key, opts) {
    opts = opts || {};
    if (BUILT_FILTER_KEYS.indexOf(key) < 0) key = 'all';
    state.builtFilter = key;
    document.querySelectorAll('#built-filter .bf-chip').forEach(function (b) {
      var on = b.dataset.bf === key;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updateBuiltFilterStatus();
    applyBuiltFilterToMap();
    renderParcelLegend();
    if (opts.sync !== false) syncUrl();
  }

  function setLayer(key, on) {
    state.layers[key] = on;
    if (key === 'buildings') v51ApplyBuildings(true);
    if (key === 'towers') { setLayoutVis('towers-3d', on); setLayoutVis('tower-halo', on); document.body.classList.toggle('layer-towers-off', !on); }
    if (key === 'parcels') {
      setLayoutVis('parcels-fill', on); setLayoutVis('parcels-line', on);
      ['sel-parcel-fill', 'sel-parcel-glow', 'sel-parcel-line', 'sel-parcel-inner', 'sel-parcel-corners'].forEach(function (id) { if (map.getLayer(id)) setLayoutVis(id, on); });
    }
    if (key === 'zoning') { setLayoutVis('zoning-fill', on); setLayoutVis('zoning-line', on); setLayoutVis('zoning-sel', on); }
    if (key === 'parks') { setLayoutVis('parks-fill', on); setLayoutVis('parks-line', on); }
    if (key === 'comm') { setLayoutVis('comm-line', on); setLayoutVis('comm-sel', on); document.body.classList.toggle('layer-comm-off', !on); }
    if (key === 'agg') {
      var aggLayers = ['agg-fill', 'agg-glow', 'agg-line', 'agg-sel-line', 'agg-sel-fill', 'agg-hit'];
      aggLayers.forEach(function (id) { setLayoutVis(id, on); });
      var cb = document.querySelector('input[data-layer="agg"]'); if (cb) cb.checked = on;
      if (!on && state.hover && state.hover.type === 'aggregation') clearHover();
    }
    applyThemeToMap();
    if (!on && state.hover && ((key === 'buildings' && state.hover.type === 'building') || (key === 'parcels' && state.hover.type === 'parcel') || (key === 'towers' && state.hover.type === 'landmark'))) {
      clearHover();
    }
  }

  function applyThemeToMap() {
    if (!map || !map.isStyleLoaded()) return;
    var dark = state.theme === 'dark', off = state.basemap === 'offline';
    try {
      if (map.getLayer('background')) map.setPaintProperty('background', 'background-color', off ? (dark ? '#0e192b' : '#e9eef6') : (dark ? '#070c17' : '#e4ebf4'));
      if (map.getLayer('off-comm-fill')) map.setPaintProperty('off-comm-fill', 'fill-color', dark ? '#1b2b46' : '#f6f8fb');
      if (map.getLayer('off-comm-line')) map.setPaintProperty('off-comm-line', 'line-color', dark ? '#3b4f6e' : '#b6c2d3');
      if (map.getLayer('roads-line')) map.setPaintProperty('roads-line', 'line-color', ['match', ['get', 'c'], 0, dark ? '#cbd5e1' : '#7c8ba1', 1, dark ? '#b6c4d9' : '#8494aa', 2, dark ? '#9fb0c9' : '#8f9eb3', 3, dark ? '#8496b1' : '#9aa8bb', 4, dark ? '#5d6e88' : '#b3bfce', 5, dark ? '#46566e' : '#c5cfdb', dark ? '#3b4a61' : '#cfd7e2']);
      if (map.getLayer('comm-line')) map.setPaintProperty('comm-line', 'line-color', dark ? '#8fa3c0' : '#64748b');
      if (map.getLayer('roads-close-casing')) map.setPaintProperty('roads-close-casing', 'line-color', v51RoadCasingCol());
      if (map.getLayer('roads-close-line')) map.setPaintProperty('roads-close-line', 'line-color', v51RoadInnerCol());
      if (map.getLayer('buildings-3d')) map.setPaintProperty('buildings-3d', 'fill-extrusion-color', ['case',
        ['boolean', ['feature-state', 'selected'], false], '#fde047',
        ['boolean', ['feature-state', 'hover'], false], '#f8d57a',
        ['interpolate', ['linear'], ['get', 'h'], 3, dark ? '#3d4c66' : '#7c8ba0', 25, dark ? '#5f7391' : '#93a1b4', 60, dark ? '#93a8c4' : '#b6c2d2', 110, '#d5dfec']]);
      if (map.getLayer('zoning-fill')) map.setPaintProperty('zoning-fill', 'fill-opacity', off ? 0.24 : 0.1);
      v51ApplyRasterFade();
      if (typeof map.setSky === 'function') map.setSky(SKY[state.theme]);
      map.setLight(LIGHT[state.theme]);
    } catch (e) { console.warn('applyThemeToMap', e); }
  }

  function setTheme(t) {
    state.theme = t;
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('zd2_theme', t); } catch (e) { }
    applyThemeToMap();
  }

  /* ------------------------------------------------------------------ *
   * 5) دوربین: نما، 3D/2D، چرخش، بازنشانی
   * ------------------------------------------------------------------ */
  var DISTRICT_BOUNDS = [[51.3752, 35.7757], [51.5396, 35.8285]];
  function isMobile() { return window.innerWidth <= 760; }
  function viewPadding() {
    if (isMobile()) {
      if (state.drawer === 'inspector') return { top: 62, bottom: Math.round(window.innerHeight * 0.46), left: 8, right: 8 };
      return { top: 68, bottom: 112, left: 12, right: 12 };
    }
    return { top: 82, bottom: 18, left: state.drawer === 'inspector' ? 452 : 16, right: document.body.classList.contains('dock-closed') ? 16 : 316 };
  }
  function fitDistrict(animate) {
    var pad = viewPadding();
    var cam = map.cameraForBounds(DISTRICT_BOUNDS, { padding: pad, bearing: -18 });
    if (!cam) return;
    // v3: mobile framing calibrated so the full district incl. eastern tip (سوهانک/ازگل) stays inside 390px with margins
    var mz = 10.5 + Math.log2(Math.max(320, window.innerWidth) / 390);
    var target = isMobile()
      ? { center: [51.4585, 35.798], zoom: mz, pitch: 52, bearing: -18 }
      : { center: cam.center, zoom: Math.max(11.4, cam.zoom + 0.02), pitch: 55, bearing: -18 };
    if (animate) map.easeTo(Object.assign({ duration: 1300, essential: true }, target));
    else map.jumpTo(target);
  }
  /* v4: نمای آغازین — «هسته سه‌بعدی» مرکز منطقه (الهیه/زعفرانیه/فرشته) در زوم ۱۵+ که کاشی‌های parcel1 را نشان می‌دهد.
     دکمه‌های «بازنشانی» همچنان نمای کل منطقه (fitDistrict) را می‌دهند. */
  function fitInitialView(animate) {
    var target = isMobile()
      ? { center: [51.4375, 35.7915], zoom: 15.05, pitch: 52, bearing: -18 }
      : { center: [51.4375, 35.7915], zoom: 15.05, pitch: 56, bearing: -18 };
    if (animate) map.easeTo(Object.assign({ duration: 1200, essential: true }, target));
    else map.jumpTo(target);
  }
  function set3D(on) {
    state.is3D = on;
    map.easeTo({ pitch: on ? 56 : 0, duration: 800, essential: true });
    $('ctl-3d').textContent = on ? '3D' : '2D';
    $('ctl-3d').classList.toggle('on', on);
  }
  function rotateBy(deg) {
    map.easeTo({ bearing: map.getBearing() + deg, duration: 650, essential: true });
  }
  function setOrbit(on) {
    state.orbit = !!on;
    ['ctl-orbit', 'cam-orbit', 'btn-orbit-p'].forEach(function (id) {
      var el = $(id); if (el) el.classList.toggle('on', state.orbit);
    });
    if (state.orbit) { orbitLast = performance.now(); requestAnimationFrame(orbitStep); }
  }
  var orbitLast = 0;
  function orbitStep(t) {
    if (!state.orbit || !map) return;
    var dt = Math.min(64, t - orbitLast); orbitLast = t;
    try { map.rotateTo(map.getBearing() + dt * 0.0075, { duration: 0 }); } catch (e) { }
    requestAnimationFrame(orbitStep);
  }
  function onUserInteract() {
    if (state.orbit) setOrbit(false);
    if (state.tour) exitTour(true);
  }
  function updateCompass() {
    if (!map) return;
    var el = $('compass-needle');
    if (el) el.style.transform = 'rotate(' + (-map.getBearing()) + 'deg)';
  }

  /* ------------------------------------------------------------------ *
   * 6) انتخاب عوارض، پرتو (Beacon)، فلای‌تو
   * ------------------------------------------------------------------ */
  function fsRef(type, id) {
    if (type === 'parcel') return { source: 'parcels', sourceLayer: 'parcels', id: id };
    if (type === 'building') return { source: 'buildings', sourceLayer: 'buildings', id: id };
    if (type === 'landmark') return { source: 'towers', id: id };
    if (type === 'zoning') return { source: 'zoning', id: id };
    if (type === 'community') return { source: 'communities', id: id };
    if (type === 'aggregation') return { source: 'aggregations', id: id };
    return null;
  }
  function setFS(type, id, val) {
    var ref = fsRef(type, id);
    if (ref) { try { map.setFeatureState(ref, val); } catch (e) { } }
  }
  function clearSelState() {
    if (V51.selOvl) v51SetSelOverlay(null);
    if (!state.sel) return;
    var s = state.sel;
    if (s.type === 'aggregation') {
      setFS('aggregation', s.id, { selected: false });
      (s.members || []).forEach(function (m) { setFS('parcel', m, { selected: false }); });
    } else {
      setFS(s.type, s.id, { selected: false });
    }
  }
  function clearBeacon() {
    if (state.beacon) { state.beacon.remove(); state.beacon = null; }
    document.querySelectorAll('.lm-marker.sel').forEach(function (m) { m.classList.remove('sel'); });
  }
  function placeBeacon(lon, lat, label) {
    if (state.beacon) state.beacon.remove();
    var el = document.createElement('div');
    el.className = 'sel-beacon';
    el.innerHTML = (label ? '<span class="beacon-label">' + esc(label) + '</span>' : '') + '<span class="beacon-pin"></span>';
    state.beacon = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([lon, lat]).addTo(map);
  }
  function flyToParcel(i) {
    var pad = viewPadding();
    var z = Math.max(isMobile() ? 16.2 : 16.8, Math.min(map.getZoom(), 17.4));
    map.flyTo({ center: [P.cx[i], P.cy[i]], zoom: z, pitch: 58, bearing: map.getBearing() + 24, padding: pad, speed: 0.85, curve: 1.42, essential: true });
  }
  function selectParcel(i, opts) {
    opts = opts || {};
    if (i < 0 || i >= P.n) return;
    clearSelState(); clearBeacon();
    state.sel = { type: 'parcel', id: i };
    setFS('parcel', i, { selected: true });
    v51SetSelOverlay(i);
    placeBeacon(P.cx[i], P.cy[i], parcelCode(i) + ' · ' + FMT.score(P.attr.jv[i]));
    v51OnView();
    state.calcParcel = -1;
    openInspector('parcel', i, opts.from);
    if (opts.fly !== false) flyToParcel(i);
    if (state.drawer === 'opps') { if (state.oppsTab === 'agg' && opts.from === 'agg') renderAggs(); else renderOpps(); }
    scheduleLabelLayout();
    syncUrl();
  }
  function selectLandmark(i, opts) {
    opts = opts || {};
    clearSelState(); clearBeacon();
    var l = CORE.landmarks[i];
    state.sel = { type: 'landmark', id: i };
    setFS('landmark', i, { selected: true });
    var mk = state.lmMarkers[i]; if (mk) mk.classList.add('sel');
    placeBeacon(l.lon, l.lat, '');
    openInspector('landmark', i, opts.from);
    if (opts.fly !== false) {
      map.flyTo({ center: [l.lon, l.lat], zoom: Math.max(isMobile() ? 15.4 : 16.0, Math.min(map.getZoom(), 16.6)), pitch: 58, bearing: map.getBearing() + 30, padding: viewPadding(), speed: 0.85, curve: 1.42, essential: true });
    }
    scheduleLabelLayout();
    syncUrl();
  }
  function selectBuilding(i, opts) {
    opts = opts || {};
    clearSelState(); clearBeacon();
    state.sel = { type: 'building', id: i };
    setFS('building', i, { selected: true });
    var c = [B.attr.clon[i], B.attr.clat[i]];
    try {
      var _link = parcelUnderPoint(c[0], c[1], opts.parcel);
      if (_link) _link.bld = i;
      state.bldParcel = _link;
    } catch (e) { state.bldParcel = null; }
    if (opts.fly !== false) map.flyTo({ center: c, zoom: Math.max(16.2, Math.min(map.getZoom(), 17.2)), pitch: 58, bearing: map.getBearing() + 20, padding: viewPadding(), speed: 0.9, curve: 1.42, essential: true });
    openInspector('building', i, opts.from);
  }
  function selectZoning(zi, opts) {
    opts = opts || {};
    if (zi == null || zi < 0) return;
    clearSelState(); clearBeacon();
    state.sel = { type: 'zoning', id: zi };
    setFS('zoning', zi, { selected: true });
    openInspector('zoning', zi, opts.from);
    if (opts.fly !== false) {
      var c = state.zoneCenters[zi];
      map.flyTo({ center: c, zoom: Math.max(14.2, Math.min(map.getZoom(), 15.2)), pitch: 48, bearing: map.getBearing(), padding: viewPadding(), speed: 0.9, essential: true });
    }
  }
  function selectCommunity(ci, opts) {
    opts = opts || {};
    var f = CORE.communities.features[ci]; if (!f) return;
    clearSelState(); clearBeacon();
    state.sel = { type: 'community', id: ci };
    setFS('community', ci, { selected: true });
    openInspector('community', ci, opts.from);
    if (opts.fly !== false) flyToCommunity(ci);
    scheduleLabelLayout();
    syncUrl();
  }
  function flyToCommunity(ci) {
    var f = CORE.communities.features[ci]; if (!f) return;
    var minx = 999, miny = 999, maxx = -999, maxy = -999;
    (function walk(c) {
      if (typeof c[0] === 'number') { if (c[0] < minx) minx = c[0]; if (c[0] > maxx) maxx = c[0]; if (c[1] < miny) miny = c[1]; if (c[1] > maxy) maxy = c[1]; }
      else for (var i = 0; i < c.length; i++) walk(c[i]);
    })(f.geometry.coordinates);
    var pad = viewPadding();
    var cam = map.cameraForBounds([[minx, miny], [maxx, maxy]], { padding: pad, bearing: map.getBearing() });
    var center = cam ? cam.center : (function () { var c = bboxCenterGeom(f.geometry); return { lng: c[0], lat: c[1] }; })();
    var z = cam ? clamp(cam.zoom + 0.12, 12.1, 14.0) : 13.4;
    map.flyTo({ center: center, zoom: z, pitch: 54, bearing: map.getBearing(), padding: pad, speed: 0.82, curve: 1.4, essential: true });
  }

  /* ------------------------------------------------------------------ *
   * 7) کشوها (Drawer manager)
   * ------------------------------------------------------------------ */
  function openInspector(kind, id, from) {
    state.drawer = 'inspector';
    state.cameFrom = from || null;
    $('opps-panel').hidden = true; $('shortlist-panel').hidden = true;
    $('inspector').hidden = false;
    document.body.classList.add('insp-open');
    document.body.classList.remove('dock-open');
    $('insp-back').hidden = !from;
    try { clearHover(); } catch (e) { }   /* v6.1: راهنمای شناور زیر پنل باز نماند */
    var _ib = $('insp-bs'); if (_ib) _ib.hidden = true;
    $('btn-opps').classList.toggle('active', false);
    if (state.tour) exitTour(true);
    clearSim();
    if (kind === 'parcel' || kind === 'aggregation') { try { initSim(kind, id); } catch (e) { console.warn('initSim', e); } }
    renderInspector(kind, id);
    /* v6.1: پنل‌های کوتاه (ساختمان ۱۴۰۲، پهنه، محله) به اندازه محتوا جمع می‌شوند تا فضای خالی بزرگ نماند */
    $('inspector').classList.toggle('compact', kind === 'building' || kind === 'zoning' || kind === 'community');
    var body = $('insp-body'); if (body) body.scrollTop = 0;
  }
  function openOpps() {
    if (state.drawer === 'opps') { closeDrawer(); return; }
    clearSim();
    state.drawer = 'opps';
    $('inspector').hidden = true; $('shortlist-panel').hidden = true;
    $('opps-panel').hidden = false;
    document.body.classList.remove('insp-open'); document.body.classList.remove('dock-open');
    try { clearHover(); } catch (e) { }
    $('btn-opps').classList.add('active'); $('btn-shortlist').classList.remove('active');
    if (state.oppsTab === 'agg') renderAggs(); else renderOpps();
  }
  function openShortlist() {
    if (state.drawer === 'shortlist') { closeDrawer(); return; }
    clearSim();
    state.drawer = 'shortlist';
    $('inspector').hidden = true; $('opps-panel').hidden = true;
    $('shortlist-panel').hidden = false;
    document.body.classList.remove('insp-open'); document.body.classList.remove('dock-open');
    $('btn-shortlist').classList.add('active'); $('btn-opps').classList.remove('active');
    renderShortlist();
  }
  function closeDrawer() {
    var wasOpps = state.drawer === 'opps';
    clearSim();
    clearSelState(); clearBeacon();
    state.sel = null; state.drawer = null; state.cameFrom = null;
    $('inspector').hidden = true; $('opps-panel').hidden = true; $('shortlist-panel').hidden = true;
    document.body.classList.remove('insp-open', 'dock-open');
    $('btn-opps').classList.remove('active'); $('btn-shortlist').classList.remove('active');
    if (wasOpps) renderOpps(true);
    syncUrl();
  }
  function backFromInspector() {
    var from = state.cameFrom;
    clearSim();
    clearSelState(); clearBeacon(); state.sel = null;
    document.body.classList.remove('insp-open'); $('inspector').hidden = true;
    syncUrl();
    if (from === 'shortlist') { state.drawer = null; openShortlist(); }
    else if (from === 'agg' && state.cameFromAgg >= 0) { var ci = state.cameFromAgg; state.drawer = null; selectAgg(ci, { fly: false, from: 'opps' }); }
    else if (from === 'opps') { state.drawer = null; openOpps(); if (state.oppsTab === 'agg') renderAggs(); else { renderOpps(); } }
    else closeDrawer();
  }

  /* ------------------------------------------------------------------ *
   * 8) بازرس (Inspector) — قطعه
   * ------------------------------------------------------------------ */
  function usageTag(cov) {
    if (cov < 2) return { t: 'فاقد بنای ثبت‌شده', c: 'warn', d: 'در لایه ساختمان‌های ۱۴۰۲ بنایی داخل این قطعه ثبت نشده است (احتمالاً زمین باز/باغ یا بنای ثبت‌نشده).' };
    if (cov < 20) return { t: 'کم‌تراکم', c: 'ok', d: 'سطح اشغال پایین — کاندید جدی تخریب و نوسازی.' };
    if (cov < 40) return { t: 'تراکم متوسط', c: '', d: 'سطح اشغال متعارف — قابل بررسی برای مشارکت.' };
    if (cov < 60) return { t: 'نیمه‌سنگین', c: 'warn', d: 'نیمی از قطعه ساخته شده — هزینه تخریب قابل توجه.' };
    return { t: 'بنای سنگین', c: 'bad', d: 'سطح اشغال بالا — تخریب پرهزینه است.' };
  }
  function defaultCalc(i) {
    var a = P.attr;
    var rule = CORE.zoningRules[a.zc[i]];
    var hood = CORE.hoodDict[a.hood[i]];
    var tier = CORE.marketTier[hood] == null ? 60 : CORE.marketTier[hood];
    var ref = mpForHood(hood);
    var price = ref ? mpStat(ref, mpMode()) : clamp(ZS.priceDefault(tier), PRICE_MIN, PRICE_MAX);
    return { area: a.area[i], ownerShare: 60, occ: rule.occ == null ? 40 : rule.occ, floors: rule.floors == null ? 3 : rule.floors, cost: 35, price: price, eff: 0.85, ruleFixed: rule.fixed !== false,
      mpPrimary: ref ? ref.key : null, mpRef: ref ? ref.key : null, mpOverride: false };
  }
  function getCalc(i) {
    if (state.calcParcel !== i || !state.calc) { state.calc = defaultCalc(i); state.calcParcel = i; }
    return state.calc;
  }
  function subbarRow(w, v) {
    var col = w.color;
    return '<div class="subbar" title="' + esc(w.desc) + ' (وزن ' + fmt(w.weight) + '٪)">' +
      '<span class="subbar-lbl">' + w.label + ' <small style="opacity:.6">' + fmt(w.weight) + '٪</small></span>' +
      '<span class="subbar-track"><span class="subbar-fill" style="width:' + clamp(v, 0, 100) + '%;background:' + col + '"></span></span>' +
      '<span class="subbar-val">' + fmt(v) + '</span></div>';
  }
  function rangeRow(id, label, min, max, step, val) {
    return '<div class="calc-row"><div class="calc-row-head"><label class="calc-lbl" for="' + id + '">' + label + '</label>' +
      '<span class="calc-val" id="' + id + '-val"></span></div>' +
      '<input id="' + id + '" type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></div>';
  }

  /* ------------------------------------------------------------------ *
   * v6.2 — نوار مرجع قیمت در ماشین‌حساب + هم‌گام‌سازی اسلایدر و خروجی
   * ------------------------------------------------------------------ */
  function mpStripInner(p, calc, hood) {
    var ix = mpIndex(); if (!ix) return '';
    var mode = mpMode();
    var primary = calc.mpPrimary ? ix.byKey[calc.mpPrimary] : null;
    var ref = calc.mpRef ? ix.byKey[calc.mpRef] : null;
    var h = '';
    h += '<div class="mp-head"><span class="mp-title">مرجع نوساز ۱۵۰م+ (دی ۱۴۰۵)</span>' +
      '<span class="mp-toggle" role="group" aria-label="انتخاب آماره مرجع (میانه یا میانگین)">' +
      '<button type="button" class="mp-tg' + (mode === 'median' ? ' on' : '') + '" data-mp-mode="median" aria-pressed="' + (mode === 'median') + '">میانه</button>' +
      '<button type="button" class="mp-tg' + (mode === 'mean' ? ' on' : '') + '" data-mp-mode="mean" aria-pressed="' + (mode === 'mean') + '">میانگین</button>' +
      '</span></div>';
    if (ref) {
      var isSub = !!(primary && ref.key !== primary.key);
      h += '<div class="mp-ref' + (calc.mpOverride ? ' over' : '') + '' + (isSub ? ' issub' : '') + '">' +
        '<div class="mp-ref-l1">' + (isSub ? '<span class="mp-tag">زیرمحور</span> ' : '') +
        '<b>' + esc(ref.name) + ':</b> میانه <b class="mp-v' + (mode === 'median' ? ' on' : '') + '">' + fmt(ref.median) + '</b> م/م² · میانگین <b class="mp-v' + (mode === 'mean' ? ' on' : '') + '">' + fmt(ref.mean) + '</b> (' + FMT.count(ref.count) + ' آگهی)' +
        (ref.noteShort ? ' <span class="mp-note">· ' + esc(ref.noteShort) + '</span>' : '') + '</div>';
      if (isSub && primary) {
        h += '<div class="mp-subline">مرجع محله رسمی (' + esc(primary.name) + '): ' + mpModeWord(mode) + ' ' + FMT.rate(mpStat(primary, mode)) +
          ' <button type="button" class="mp-link" data-mp-chip="__primary">بازگشت به ' + mpModeWord(mode) + ' ' + esc(primary.name) + '</button></div>';
      }
      if (calc.mpOverride) {
        h += '<div class="mp-ovline"><span>قیمت فعلی دستی: <b>' + FMT.rate(calc.price) + '</b> (خارج از مرجع)</span>' +
          ' <button type="button" class="mp-reset" data-mp-reset>بازگشت به ' + mpModeWord(mode) + ' محله</button></div>';
      }
      h += '</div>';
    } else {
      h += '<div class="mp-miss">مرجع دی ۱۴۰۵ برای این محله ثبت نشده — نرخ دستی/فرضی</div>' +
        '<div class="mp-hint">برای «' + esc(hood) + '» در فهرست ۱۲ محله مرجع عددی ثبت نشده است؛ اسلایدر قیمت را دستی تنظیم کنید. عدد فعلی فقط فرض پیش‌فرض اسلایدر است.</div>';
    }
    var chips = [];
    if (primary && ref && ref.key !== primary.key) chips.push({ key: '__primary', e: primary, active: false });
    mpChipsForHood(hood).forEach(function (e2) { chips.push({ key: e2.key, e: e2, active: !!(ref && ref.key === e2.key) }); });
    if (chips.length) {
      h += '<div class="mp-chips"><span class="mp-chips-lbl">زیرمحور/هم‌جوار:</span>';
      chips.forEach(function (ch) {
        h += '<button type="button" class="mp-chip' + (ch.active ? ' on' : '') + '" data-mp-chip="' + ch.key + '">' +
          esc(ch.e.name) + ': ' + fmt(mpStat(ch.e, mode)) + '</button>';
      });
      h += '</div>';
    }
    return h;
  }
  function mpStripHtml(p, calc, hood) {
    return '<div class="mp-strip" id="' + p + '-mp-strip" role="group" aria-label="مرجع قیمت نوساز ۱۵۰م+ (دی ۱۴۰۵)">' +
      mpStripInner(p, calc, hood) + '</div>';
  }
  /* پس از هر تغییر (آماره/زیرمحور/اسلایدر/بازگشت) هر دو نمایش هم‌گام می‌شوند */
  function mpSyncCalcUi(kind, hood) {
    var isAgg = kind === 'agg' || kind === 'aggregation';
    var c = isAgg ? state.aggCalc : state.calc; if (!c) return;
    var slider = $(isAgg ? 'ac-price' : 'c-price');
    if (slider) slider.value = c.price;
    var strip = $(isAgg ? 'ac-mp-strip' : 'c-mp-strip');
    if (strip) strip.innerHTML = mpStripInner(isAgg ? 'ac' : 'c', c, hood);
    if (isAgg) { updateAggCalcLabels(); renderAggCalcOut(); }
    else { updateCalcLabels(); renderCalcOut(); }
  }
  function mpApplyRef(kind, hood, key) {
    var isAgg = kind === 'agg' || kind === 'aggregation';
    var c = isAgg ? state.aggCalc : state.calc; if (!c) return;
    c.mpRef = key; c.mpOverride = false;
    var e = mpEntryByKey(key);
    if (e) c.price = mpStat(e, mpMode());
    mpSyncCalcUi(kind, hood);
  }
  function mpStripClick(e, kind, hood) {
    var isAgg = kind === 'agg' || kind === 'aggregation';
    var c = isAgg ? state.aggCalc : state.calc; if (!c) return;
    var tg = e.target.closest('[data-mp-mode]');
    if (tg) {
      state.priceMode = tg.getAttribute('data-mp-mode') === 'mean' ? 'mean' : 'median';
      var ref = c.mpRef ? mpEntryByKey(c.mpRef) : null;
      if (ref && !c.mpOverride) c.price = mpStat(ref, mpMode());
      mpSyncCalcUi(kind, hood);
      return;
    }
    var ch = e.target.closest('[data-mp-chip]');
    if (ch) {
      var key = ch.getAttribute('data-mp-chip');
      mpApplyRef(kind, hood, key === '__primary' ? c.mpPrimary : key);
      return;
    }
    var rs = e.target.closest('[data-mp-reset]');
    if (rs) {
      if (c.mpPrimary) mpApplyRef(kind, hood, c.mpPrimary);
      else { c.mpOverride = false; c.price = clamp(c.price, PRICE_MIN, PRICE_MAX); mpSyncCalcUi(kind, hood); }
      return;
    }
  }

  /* ------------------------------------------------------------------ *
   * v6 — ضوابط رسمی طرح تفصیلی یکپارچه تهران (اصلاحی شهریور ۱۳۹۸)
   *    مبنای جداول ۱ تا ۴: نسخه اصلاحی شهریور ۱۳۹۸ (جانشین قانونی جدول‌های فصل اول
   *    نسخه اردیبهشت ۱۳۹۱)؛ قواعد فصل دوم (بخش ۹ تا ۱۴) از نسخه اردیبهشت ۱۳۹۱.
   * ------------------------------------------------------------------ */
  var RULE_ALT = {
    G111: { occ: '۳٪ شهری · ۷٪ محله‌ای', floors: '۲', far: '۶–۱۰٪ شهری · ۱۱–۱۴٪ محله‌ای', minArea: '۱۰ هکتار شهری · ۱ هکتار محله‌ای' }
  };
  var DIFF_1391 = {
    R251: 'در نسخه اردیبهشت ۱۳۹۱ حداقل قطعه ۳۰۰ م² و عرض معبر ۱۲ م بود؛ اصلاحی شهریور ۱۳۹۸ آن را به ۲۰۰ م² و ۱۰ م کاهش داد (جنوب محور انقلاب ۱۵۰ م² / ۸ م — پاورقی ۳ جدول ۱). تراکم ۲۵۰٪ در ۵ طبقه در هر دو نسخه یکسان است.',
    R241: 'در نسخه اردیبهشت ۱۳۹۱: تراکم ۱۲۰٪ در ۴ طبقه با سطح اشغال ۳۰٪؛ اصلاحی شهریور ۱۳۹۸ این اعداد را حذف و به «دستورالعمل اصلاحی ماده ۱۴ قانون زمین شهری (۱۳۹۸/۰۴/۰۳)» ارجاع داد.',
    M115: 'ردیف M115 (۲۴۰٪، ۴ طبقه، ۶۰٪) در نسخه اردیبهشت ۱۳۹۱ نبود؛ طبق پاورقی ۸ جدول ۳ در اصلاحی شهریور ۱۳۹۸ و به‌استناد نقشه‌های ابلاغی اضافه شد.',
    G322: 'در نسخه اردیبهشت ۱۳۹۱ ساخت‌وساز مطلقاً ممنوع بود؛ اصلاحی شهریور ۱۳۹۸ احداث جایگاه سوخت با الزامات زیست‌محیطی/پدافند و مصوبه موردی ماده پنج (مصوبه ۱۳۹۸/۰۲/۳۰) را افزود.',
    G323: 'در نسخه ۱۳۹۱: «بند ۲ صورتجلسه ۵۸۵»؛ اصلاحی ۱۳۹۸: «بند یک صورتجلسه ۵۸۵ کمیسیون ماده پنج».',
    G111: 'ارقام ۳٪/۷٪ سطح اشغال و ۶–۱۰٪/۱۱–۱۴٪ تراکم در ۲ طبقه در نسخه ۱۳۹۱ نیز آمده بود؛ ۱۳۹۸ اندازه قطعه ۱۰ هکتار شهری / ۱ هکتار محله‌ای را صریح کرد.'
  };
  function ruleOfficialBadge(rule) {
    return '<div class="rule-official"><span class="ro-badge">ضابطه رسمی طرح تفصیلی · شهریور ۱۳۹۸</span>' +
      '<span class="ro-cit">' + esc(rule.cit || '') + (rule.row ? ' · ' + esc(rule.row) : '') + '</span></div>';
  }
  function rulePillsHtml(rule) {
    var alt = RULE_ALT[rule.code] || {};
    function p(label, val) { return '<div class="zpill"><span>' + label + '</span><b>' + val + '</b></div>'; }
    var occTxt = alt.occ || (rule.occ == null ? '—' : fmt(rule.occ) + '٪');
    if (!alt.occ && rule.occLow != null) {
      occTxt += ' <small>· پایین: ' + fmt(rule.occLow) + '٪' + (rule.occLowFloors ? ' (تا ' + fmt(rule.occLowFloors) + ' طبقه)' : ' (همکف)') + '</small>';
    }
    var flTxt = alt.floors || (rule.floors == null ? 'شرطی' : fmt(rule.floors) + ' طبقه');
    var farTxt = alt.far || (rule.far == null ? 'شرطی' : fmt(rule.far * 100) + '٪');
    var maTxt = alt.minArea || (rule.minArea == null ? '—' : fmt(rule.minArea) + ' م²');
    var mrTxt = rule.minRoad == null ? '—' : fmt(rule.minRoad) + ' م';
    var h = '<div class="zpills zpills-6">' +
      p('حداکثر سطح اشغال', occTxt) +
      p('حداکثر تعداد طبقات', flTxt) +
      p('حداکثر تراکم (FAR)', farTxt) +
      p('حداقل اندازه قطعه', maTxt) +
      p('حداقل عرض معبر', mrTxt);
    if (rule.minResi != null) h += p('حداقل ضریب سکونت', fmt(rule.minResi) + '٪');
    h += '</div>';
    return h;
  }
  function ruleNotesHtml(rule) {
    var h = '';
    if (rule.cond) h += '<div class="rule-cond"><b>شرط/تبصره رسمی:</b> ' + esc(rule.cond) + '</div>';
    if (DIFF_1391[rule.code]) h += '<div class="rule-diff"><b>تفاوت با نسخه اردیبهشت ۱۳۹۱:</b> ' + esc(DIFF_1391[rule.code]) + '</div>';
    h += '<div class="rule-hr">آستانه بلندمرتبه‌سازی: ۱۲ طبقه و بیشتر — بند ۲-۹ (سکونت) و بخش ۱۰ فصل دوم (اردیبهشت ۱۳۹۱)؛ طبقه همکف کاملاً پیلوت/مشاعات جزو طبقات شمرده نمی‌شود (بند ۲-۹).</div>';
    return h;
  }
  function ruleComplianceHtml(rule, area, dim, kind, nParcels) {
    var chips = [];
    var grp = rule.group;
    var clause = grp === 'R' ? 'بند ۲-۱۴' : (grp === 'S' ? 'بند ۳-۵' : (grp === 'M' ? 'بند ۴-۱۰' : 'بند ۵-۱'));
    if (rule.fixed === false) {
      chips.push({ c: 'warn', t: (rule.legacy ? 'این کد در جدول ۴ سند ۱۳۹۸ نیامده؛ ' : '') + 'این زیرپهنه در جدول ' + fmt(rule.tbl) + ' عدد ثابت تراکم/طبقه ندارد — تعیین تکلیف با طرح مصوب/مصوبه کمیسیون ماده پنج است' });
    }
    if (rule.minArea != null) {
      if (grp === 'G') chips.push({ c: 'muted', t: 'حداقل اندازه قطعه جدول ۴: ' + fmt(rule.minArea) + ' م²' + (rule.code === 'G111' ? ' (شهری) / ۱٬۰۰۰ م² (محله‌ای)' : '') + ' — پهنه حفاظت؛ ساخت‌وساز مسکونی محدود/ممنوع' });
      else if (area >= rule.minArea) chips.push({ c: 'ok', t: 'مساحت بالای حدنصاب قطعه (حداقل ' + fmt(rule.minArea) + ' م²)' });
      else chips.push({ c: 'warn', t: 'مساحت زیر حدنصاب قطعه (حداقل ' + fmt(rule.minArea) + ' م²) ⇒ احتمال کسر ۱ طبقه طبق ' + clause + ' (اگر هر دو شرط مساحت و معبر نقض شود ۲ طبقه؛ کف ۳ طبقه روی پیلوت — تبصره ۱ بند ۲-۱۴)' });
    }
    if (rule.minRoad != null) chips.push({ c: 'warn', t: 'عرض گذر از داده‌های مکانی معلوم نیست — حداقل رسمی ' + fmt(rule.minRoad) + ' م؛ نیازمند بررسی عرض گذر در دستور نقشه' });
    if (grp === 'R' && /^R1/.test(rule.code)) {
      if (rule.minArea != null) {
        var thr5 = 5 * rule.minArea;
        if (area >= thr5) chips.push({ c: 'gold', t: '★ واجد شرط +۱ طبقه تشویقی — بند ۲-۵ (مساحت ≥ ۵× حداقل قطعه = ' + fmt(thr5) + ' م²؛ مشمول باغات نیست)' });
        else chips.push({ c: 'muted', t: 'شرط +۱ طبقه تشویقی بند ۲-۵: مساحت ≥ ۵× حداقل قطعه = ' + fmt(thr5) + ' م² (فعلی ' + fmt(area) + ' م²)' });
      } else {
        chips.push({ c: 'muted', t: 'بند ۲-۵: حداقل اندازه قطعه در جدول ۱ برای ' + rule.code + ' تعیین نشده (—)؛ شرط ۵ برابر قابل سنجش نیست' });
      }
      if ((area >= 180) || (dim && dim >= 25)) chips.push({ c: 'ok', t: 'پیشروی طولی تا ۲ متر مجاز — بند ۲-۶ (مساحت ≥۱۸۰ م² یا طول ≥۲۵ م)؛ ۱ متر اضافه فقط در طبقه همکف برای پارکینگ' });
      else chips.push({ c: 'muted', t: 'پیشروی طولی ۲ متر (بند ۲-۶) نیازمند مساحت ≥۱۸۰ م² یا طول ≥۲۵ م' });
    } else if (grp === 'R' && /^R2/.test(rule.code)) {
      chips.push({ c: 'muted', t: 'طبقه تشویقی بند ۲-۵ مخصوص پهنه R1 است؛ ' + rule.code + ' در R2 (ویژه) ⇒ مشمول نیست' });
    } else if (grp === 'S' && /^S[12]/.test(rule.code)) {
      if (rule.minArea != null) {
        var thr3 = 3 * rule.minArea;
        if (area >= thr3) chips.push({ c: 'gold', t: '★ واجد شرط +۱ طبقه تشویقی — بند ۳-۶ (مساحت ≥ ۳× حداقل قطعه = ' + fmt(thr3) + ' م²؛ به‌جز باغات)' });
        else chips.push({ c: 'muted', t: 'شرط +۱ طبقه تشویقی بند ۳-۶: مساحت ≥ ۳× حداقل قطعه = ' + fmt(thr3) + ' م² (فعلی ' + fmt(area) + ' م²)' });
      } else {
        chips.push({ c: 'muted', t: 'بند ۳-۶: در S1/S2 با ≥۳× حداقل قطعه +۱ طبقه تشویقی (به‌جز باغات) — حداقل قطعه این کد در جدول نیامده' });
      }
    } else if (grp === 'M' && /^M1/.test(rule.code)) {
      if (rule.minArea != null) {
        var thrM5 = 5 * rule.minArea, thrM3 = 3 * rule.minArea;
        if (area >= thrM5) chips.push({ c: 'gold', t: '★ واجد شرط +۱ طبقه تشویقی (کاربری مسکونی) — بند ۴-۱۱ (≥۵× = ' + fmt(thrM5) + ' م²؛ غیرمسکونی ≥۳× = ' + fmt(thrM3) + ' م²)' });
        else if (area >= thrM3) chips.push({ c: 'muted', t: 'بند ۴-۱۱: ≥۳× حداقل قطعه (' + fmt(thrM3) + ' م²) برای استفاده غیرمسکونی +۱ طبقه؛ برای مسکونی ≥۵× (' + fmt(thrM5) + ' م²)' });
        else chips.push({ c: 'muted', t: 'شرط +۱ طبقه تشویقی بند ۴-۱۱: ≥۳× (' + fmt(thrM3) + ' م²) غیرمسکونی / ≥۵× (' + fmt(thrM5) + ' م²) مسکونی' });
      }
    }
    if (kind === 'agg' && nParcels > 1) {
      chips.push({ c: 'gold', t: '★ تجمیع ' + fmt(nParcels) + ' پلاک ⇒ +' + fmt((nParcels - 1) * 20) + '٪ تراکم تشویقی (سقف افزایش ۱ طبقه) — بند ۹-۶ فصل دوم (اردیبهشت ۱۳۹۱)' });
      chips.push({ c: 'muted', t: 'حداقل نصاب قطعه حاصل از تجمیع: ۳۰۰ م² تا پایان ۱۴۰۵ و ۵۰۰ م² از ۱۴۰۶ — بند ۹-۵ فصل دوم' });
    }
    var h = '';
    chips.forEach(function (ch) { h += '<div class="comply-chip ' + ch.c + '">' + esc(ch.t) + '</div>'; });
    return h;
  }
  function ruleIncentive(rule, area) {
    if (!rule || rule.minArea == null) return { ok: false, clause: '', thr: null };
    if (rule.group === 'R' && /^R1/.test(rule.code)) return { ok: area >= 5 * rule.minArea, clause: 'بند ۲-۵', thr: 5 * rule.minArea };
    if (rule.group === 'S' && /^S[12]/.test(rule.code)) return { ok: area >= 3 * rule.minArea, clause: 'بند ۳-۶', thr: 3 * rule.minArea };
    if (rule.group === 'M' && /^M1/.test(rule.code)) return { ok: area >= 5 * rule.minArea, clause: 'بند ۴-۱۱', thr: 5 * rule.minArea };
    return { ok: false, clause: '', thr: null };
  }
  function renderParcelInspector(i) {
    var a = P.attr;
    var jv = a.jv[i], rule = CORE.zoningRules[a.zc[i]];
    var hood = CORE.hoodDict[a.hood[i]] || '—';
    var usage = CORE.usageDict[a.usage[i]] || '—';
    var code = parcelCode(i);
    var rating = ZS.jvRating(jv), band = ZS.jvBand(jv);
    var cov = a.coverage[i], tg = usageTag(cov);
    var roadNm = (RAW.parcels.roadNameDict[a.roadNm[i]] || '').trim();
    var flags = a.flags[i];
    var zcol = state.zcColors[a.zc[i]];
    var tier = CORE.marketTier[hood] == null ? 60 : CORE.marketTier[hood];
    var R = 40, C = 2 * Math.PI * R;
    var subbars = ZS.JV_WEIGHTS.map(function (w) { return subbarRow(w, a[w.key][i]); }).join('');
    var calc = getCalc(i);

    var h = '';
    /* --- کارت امتیاز --- */
    h += '<div class="score-card">' +
      '<div class="gauge"><svg width="92" height="92" viewBox="0 0 92 92">' +
      '<circle cx="46" cy="46" r="' + R + '" fill="none" class="gauge-track" stroke-width="7"/>' +
      '<circle cx="46" cy="46" r="' + R + '" fill="none" stroke="' + band.color + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (C * jv / 100).toFixed(1) + ' ' + C.toFixed(1) + '"/>' +
      '</svg><div class="gauge-val"><b>' + FMT.score(jv) + '</b><span>از ۱۰۰</span></div></div>' +
      '<div class="score-side"><div class="rating-row"><span class="rating-chip ' + rating.cls + '">' + rating.label + '</span>' +
      '<span class="rating-hint">امتیاز مشارکت (JV Score)</span></div>' +
      '<div class="subbars">' + subbars + '</div></div></div>';

    /* --- پرچم‌ها / هشدارها --- */
    if (flags & 2) h += '<div class="note warn"><b>خارج از محدوده رسمی:</b> این قطعه در محدوده لایه parcel1 قرار ندارد؛ امتیاز سقف‌گذاری شده (۲۲) و باید جداگانه بررسی شود.</div>';
    if (flags & 1) h += '<div class="note">پهنه ۱۴۰۰ فقط بر اساس نزدیک‌ترین ناحیه پهنه‌بندی به این قطعه نسبت داده شده است — مرز پهنه را بررسی کنید.</div>';

    /* --- سنجه‌های کلیدی --- */
    h += '<div class="sec"><div class="sec-title">سنجه‌های کلیدی قطعه<small>محاسبه ساخت‌یافته (UTM 39N)</small></div><div class="kv-grid">' +
      '<div class="kv hl"><span>مساحت قطعه (parcel1)</span><b>' + FMT.area(a.area[i]) + ' <small>م²</small></b></div>' +
      '<div class="kv"><span>کد پلاک GIS (parcel1)</span><b dir="ltr" class="num" style="font-size:12px">' + code + '</b></div>' +
      '<div class="kv"><span>بر × عمق (تقریبی)</span><b><span dir="ltr">' + fmt(a.width[i]) + ' × ' + fmt(a.depth[i]) + '</span> <small>م</small></b></div>' +
      '<div class="kv"><span>فشردگی هندسه</span><b>' + fmt(a.compact[i]) + '<small>٪</small></b></div>' +
      '<div class="kv"><span>پوشش بنای فعلی</span><b>' + FMT.pct(cov) + '</b></div>' +
      '<div class="kv"><span>فاصله تا معبر اصلی</span><b>' + fmt(a.roadDist[i]) + ' <small>م</small></b></div>' +
      '<div class="kv"><span>کاربری / محله</span><b style="font-size:11.5px">' + esc(usage) + ' · ' + esc(hood) + '</b></div>' +
      '</div>' +
      '<div class="note ' + (tg.c === 'bad' ? 'warn' : (tg.c === 'ok' ? 'emerald' : '')) + '"><b>وضعیت بنای فعلی — ' + tg.t + ':</b> ' + tg.d +
      (roadNm ? ' <br>نزدیک‌ترین معبر اصلی: <b>' + esc(roadNm) + '</b> (' + fmt(a.roadDist[i]) + ' متر).' : '') +
      ' <br>سطح بازار محله (تیر): <b>' + FMT.score(tier) + ' از ۱۰۰</b>.</div></div>';

    /* --- پهنه ۱۴۰۰ — v6: ضوابط رسمی شهریور ۱۳۹۸ --- */
    h += '<div class="sec"><div class="sec-title">پهنه‌بندی رسمی ۱۴۰۰<small>تطبیق مکانی با zoning1400 · ضابطه شهریور ۱۳۹۸</small></div>' +
      '<div class="zcard"><div class="zcard-head"><span class="zcode-badge" style="background:' + zcol + '">' + esc(rule.code) + '</span>' +
      '<span class="zcard-name">' + esc(rule.desc) + '</span><span class="tag">' + esc(rule.groupLabel) + '</span></div>' +
      ruleOfficialBadge(rule) +
      '<div class="zcard-desc">' + esc(rule.main) + ' — ' + esc(rule.note) + '</div>' +
      rulePillsHtml(rule) +
      '<div class="rule-comply">' + ruleComplianceHtml(rule, a.area[i], Math.max(a.width[i], a.depth[i]), 'parcel') + '</div>' +
      ruleNotesHtml(rule) +
      '<div class="note gold" style="margin-top:8px"><b>مبنای ضابطه:</b> دفترچه طرح تفصیلی یکپارچه شهر تهران (اصلاحی شهریور ۱۳۹۸، جدول ' + fmt(rule.tbl) + ' ص ' + fmt(rule.page) + ')؛ برای معامله قطعی، استعلام مصوبات جدیدتر و «دستور نقشه» شهرداری تهران الزامی است. این ارقام مجوز ساختمانی نیستند.</div>' +
      '<div class="btn-row" style="margin-top:8px"><button type="button" class="btn sm" id="btn-focus-zone">نمایش محدوده این کد پهنه روی نقشه</button></div>' +
      '</div></div>';

    /* --- v5: شاخص سهولت معامله --- */
    h += dealEaseSectionHtml(parcelDealEase(i), {
      ownersNote: 'یک پلاک parcel1 → حداقل ۱ مالک/معامله (فرض پایه؛ مالکیت واقعی نیازمند استعلام ثبتی است)',
      roadNote: roadNm ? ('نزدیک‌ترین معبر اصلی: ' + roadNm + ' (' + fmt(a.roadDist[i]) + ' متر)') : (fmt(a.roadDist[i]) + ' متر تا نزدیک‌ترین معبر اصلی')
    });

    /* --- v5: شبیه‌سازی ساخت سه‌بعدی --- */
    h += simSectionHtml();

    /* --- ماشین‌حساب مشارکت --- */
    h += '<div class="sec"><div class="sec-title">ماشین‌حساب مشارکت در ساخت<small>محاسبه زنده</small></div>' +
      '<div class="calc"><span class="calc-badge">فرض قابل ویرایش کاربر — قیمت رسمی نیست</span>' +
      rangeRow('c-owner', 'سهم مالک (سازنده: مکمل)', 30, 80, 1, calc.ownerShare) +
      rangeRow('c-floors', 'طبقات مفروض', 2, 25, 1, calc.floors) +
      rangeRow('c-occ', 'سطح اشغال مفروض', 20, 70, 1, calc.occ) +
      rangeRow('c-cost', 'هزینه ساخت (میلیون تومان بر م²)', 15, 80, 1, calc.cost) +
      rangeRow('c-price', 'قیمت فروش (میلیون تومان بر م²)', PRICE_MIN, PRICE_MAX, PRICE_STEP, calc.price) +
      mpStripHtml('c', calc, hood) +
      '<div class="calc-out-grid" id="calc-out"></div>' +
      '<div class="calc-foot">فرمول: زیربنای ناخالص = مساحت × سطح اشغال × طبقات · قابل‌فروش = ناخالص × ۸۵٪ · ارزش فروش = قابل‌فروش × قیمت · هزینه = ناخالص × هزینه ساخت + ۸٪ عوارض/نظارت · سهم مالک و سازنده بر اساس سهم توافقی. ارقام بر حسب میلیارد/میلیون تومان و صرفاً برآورد است.</div>' +
      '</div></div>';

    /* --- اقدام‌ها --- */
    var starred = state.sl.parcels.indexOf(i) >= 0;
    h += '<div class="btn-row" style="margin-bottom:8px">' +
      '<button type="button" class="btn primary grow" id="btn-copy">' +
      '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg>' +
      'کپی خلاصه برای مالک/سرمایه‌گذار</button>' +
      '<button type="button" class="btn ' + (starred ? 'on' : '') + '" id="btn-star">' + (starred ? '✓ در سبد بررسی' : '☆ سبد بررسی') + '</button></div>' +
      '<div class="btn-row">' +
      '<a class="btn grow" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + P.cy[i].toFixed(6) + ',' + P.cx[i].toFixed(6) + '">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M12 21s7-5.6 7-11a7 7 0 10-14 0c0 5.4 7 11 7 11zm0-8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z"/></svg>' +
      'گوگل مپس</a>' +
      '<button type="button" class="btn ' + (state.orbit ? 'on' : '') + '" id="btn-orbit-p">چرخش دور قطعه</button></div>' +
      '<div class="note" style="margin-top:10px">مختصات مرکز قطعه: <span dir="ltr" class="num">' + P.cy[i].toFixed(6) + ', ' + P.cx[i].toFixed(6) + '</span> — کد پلاک GIS (parcel1) ۱۱ رقمی: <span dir="ltr" class="num">' + code + '</span></div>';

    $('insp-kind').textContent = 'قطعه';
    $('insp-kind').className = 'kind-badge gold';
    $('insp-title').textContent = code;
    var bstat = ZS.BUILT_BANDS[P.bs[i]], ib = $('insp-bs');
    if (ib) {
      ib.hidden = false;
      ib.className = 'bs-badge ' + bstat.key;
      ib.title = ZS.BUILT_CAVEAT;
      ib.innerHTML = '<i class="bs-dot" style="background:' + bstat.color + '"></i>' + bstat.tag + ' (' + FMT.pct(cov) + ')';
    }
    $('insp-body').innerHTML = h;
    setShareButton('parcel', i, 'قطعه ' + code);
    setPitchButton('parcel', i, 'قطعه ' + code);
    wireParcelInspector(i);
  }

  function updateCalcLabels() {
    var c = state.calc;
    var set = function (id, txt) { var e = $(id); if (e) e.textContent = txt; };
    set('c-owner-val', fmt(c.ownerShare) + '٪ مالک · ' + fmt(100 - c.ownerShare) + '٪ سازنده');
    set('c-floors-val', fmt(c.floors) + ' طبقه');
    set('c-occ-val', fmt(c.occ) + '٪');
    set('c-cost-val', fmt(c.cost));
    set('c-price-val', fmt(c.price));
  }
  function renderCalcOut() {
    var el = $('calc-out'); if (!el) return;
    var c = state.calc, o = ZS.calcJV(c);
    el.innerHTML =
      '<div class="out"><span>زیربنای ناخالص</span><b>' + FMT.area(o.gross) + ' <small>م²</small></b></div>' +
      '<div class="out"><span>زیربنای قابل‌فروش (۸۵٪)</span><b>' + FMT.area(o.sellable) + ' <small>م²</small></b></div>' +
      '<div class="out"><span>ارزش فروش برآوردی</span><b>' + fmtMoney(o.value) + '</b></div>' +
      '<div class="out"><span>هزینه ساخت + عوارض (۸٪)</span><b>' + fmtMoney(o.totalCost) + '</b></div>' +
      '<div class="out gold"><span>سهم مالک (' + fmt(c.ownerShare) + '٪)</span><b>' + fmtMoney(o.ownerValue) + '</b><span>≈ ' + FMT.area(o.ownerArea) + ' م²</span></div>' +
      '<div class="out"><span>سهم سازنده (' + fmt(100 - c.ownerShare) + '٪)</span><b>' + fmtMoney(o.builderValue) + '</b></div>' +
      '<div class="out ' + (o.builderProfit < 0 ? 'neg' : 'emerald') + '"><span>سود سازنده</span><b>' + fmtMoney(o.builderProfit) + '</b><span>بازده به هزینه: ' + fmt(o.builderRoi) + '٪</span></div>' +
      '<div class="out ' + (o.builderProfit < 0 ? 'neg' : '') + '"><span>حاشیه سود سازنده</span><b>' + fmt(o.builderMargin, 1) + '٪</b><span>از ارزش فروش</span></div>';
  }
  function wireParcelInspector(i) {
    var c = state.calc;
    var hood = CORE.hoodDict[P.attr.hood[i]] || '—';
    updateCalcLabels(); renderCalcOut();
    wireSim();
    var bind = function (id, key) {
      var el = $(id); if (!el) return;
      el.addEventListener('input', function () {
        c[key] = +el.value;
        updateCalcLabels(); renderCalcOut();
      });
    };
    bind('c-owner', 'ownerShare'); bind('c-floors', 'floors'); bind('c-occ', 'occ'); bind('c-cost', 'cost');
    /* v6.2 — تغییر دستی اسلایدر قیمت = نرخ دستی/فرضی برای این نشست */
    var pel = $('c-price');
    if (pel) pel.addEventListener('input', function () { c.price = +pel.value; c.mpOverride = true; mpSyncCalcUi('parcel', hood); });
    var strip = $('c-mp-strip');
    if (strip) strip.addEventListener('click', function (ev) { mpStripClick(ev, 'parcel', hood); });
    var copyBtn = $('btn-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      copyText(buildParcelSummary(i)).then(function (ok) { toast(ok ? 'خلاصه کپی شد — آماده ارسال در واتس‌اپ/تلگرام' : 'کپی ناموفق بود'); });
    });
    var starBtn = $('btn-star');
    if (starBtn) starBtn.addEventListener('click', function () { toggleStar('parcel', i); refreshStarBtn(starBtn, 'parcel', i); });
    var orbBtn = $('btn-orbit-p');
    if (orbBtn) orbBtn.addEventListener('click', function () { setOrbit(!state.orbit); orbBtn.classList.toggle('on', state.orbit); });
    var fz = $('btn-focus-zone');
    if (fz) fz.addEventListener('click', function () {
      var zc = P.attr.zc[i], px = P.cx[i], py = P.cy[i];
      var best = -1, bd = 1e9;
      ZONING.features.forEach(function (f, zi) {
        if (f.properties.zc !== zc) return;
        var cc = state.zoneCenters[zi];
        var d = (cc[0] - px) * (cc[0] - px) + (cc[1] - py) * (cc[1] - py);
        if (d < bd) { bd = d; best = zi; }
      });
      if (best >= 0) selectZoning(best, { fly: true, from: state.cameFrom });
    });
  }
  function refreshStarBtn(btn, type, id) {
    var on = slArr(type).indexOf(id) >= 0;
    btn.classList.toggle('on', on);
    btn.textContent = on ? '✓ در سبد بررسی' : '☆ سبد بررسی';
  }

  function buildParcelSummary(i) {
    var a = P.attr, jv = a.jv[i], rule = CORE.zoningRules[a.zc[i]];
    var hood = CORE.hoodDict[a.hood[i]] || '—', usage = CORE.usageDict[a.usage[i]] || '—';
    var cov = a.coverage[i], tg = usageTag(cov);
    var roadNm = (RAW.parcels.roadNameDict[a.roadNm[i]] || '').trim();
    var calc = (state.calcParcel === i && state.calc) ? state.calc : defaultCalc(i);
    var o = ZS.calcJV(calc);
    var rating = ZS.jvRating(jv);
    var lines = [];
    lines.push('🏗️ زیلو ۳ بعدی — خلاصه فرصت مشارکت در ساخت');
    lines.push('📍 پلاک: ' + parcelCode(i) + ' | محله: ' + hood + ' | کاربری: ' + usage);
    lines.push('🗺️ پهنه ۱۴۰۰: ' + rule.code + ' — ' + rule.desc + ' (' + rule.groupLabel + ')');
    lines.push('📜 ضابطه رسمی (شهریور ۱۳۹۸ · ' + (rule.cit || '') + '): ' + (rule.fixed === false ? 'شرطی طبق طرح مصوب/ماده پنج' : (rule.floors != null ? rule.floors + ' طبقه · ' : '') + (rule.occ != null ? rule.occ + '٪ اشغال · ' : '') + (rule.far != null ? 'تراکم ' + fmt(rule.far * 100, 0) + '٪' : '')) + (rule.minArea != null ? ' · حداقل قطعه ' + fmt(rule.minArea) + ' م²' : '') + (rule.minRoad != null ? ' · حداقل معبر ' + fmt(rule.minRoad) + ' م' : ''));
    lines.push('📐 مساحت (UTM): ' + FMT.area(a.area[i]) + ' م² | بر×عمق: ' + fmt(a.width[i]) + '×' + fmt(a.depth[i]) + ' م | فشردگی: ' + fmt(a.compact[i]) + '٪');
    if (rule.minArea != null) lines.push('📏 حدنصاب مساحت: ' + (a.area[i] >= rule.minArea ? 'بالای حدنصاب (' + fmt(rule.minArea) + ' م²)' : 'زیر حدنصاب (' + fmt(rule.minArea) + ' م²) ⇒ احتمال کسر ۱ طبقه ' + (rule.group === 'R' ? 'بند ۲-۱۴' : (rule.group === 'S' ? 'بند ۳-۵' : 'بند ۴-۱۰'))));
    if (rule.minRoad != null) lines.push('🛣️ حداقل عرض معبر رسمی: ' + fmt(rule.minRoad) + ' م — عرض گذر نیازمند بررسی در دستور نقشه');
    lines.push('⭐ امتیاز مشارکت: ' + FMT.score(jv) + ' از ۱۰۰ — ' + rating.label);
    lines.push('   ' + ZS.JV_WEIGHTS.map(function (w) { return w.label + ': ' + fmt(a[w.key][i]); }).join(' | '));
    lines.push('🏢 پوشش بنای فعلی: ' + FMT.pct(cov) + ' (' + tg.t + ')');
    if (roadNm) lines.push('🛣️ نزدیک‌ترین معبر اصلی: ' + roadNm + ' — ' + fmt(a.roadDist[i]) + ' متر');
    lines.push('💰 برآورد مشارکت (فرض قابل ویرایش، قیمت رسمی نیست):');
    lines.push('   • ' + mpSourceLine(calc));
    lines.push('   • زیربنای قابل‌فروش: ' + FMT.area(o.sellable) + ' م² × ' + FMT.pricePerM2(calc.price) + ' → ارزش فروش ≈ ' + FMT.money(o.value));
    lines.push('   • سهم مالک (' + fmt(calc.ownerShare) + '٪): ≈ ' + fmtMoney(o.ownerValue) + ' (≈ ' + FMT.area(o.ownerArea) + ' م²)');
    lines.push('   • سود سازنده: ≈ ' + fmtMoney(o.builderProfit) + ' (حاشیه ' + fmt(o.builderMargin, 1) + '٪)');
    lines.push('⚠️ ضوابط از جدول‌های دفترچه طرح تفصیلی یکپارچه شهر تهران (اصلاحی شهریور ۱۳۹۸) استخراج شده؛ ارقام قطعه‌محور تحلیلی و نیازمند تأیید دستور نقشه شهرداری تهران است.');
    lines.push('🧭 مختصات: ' + P.cy[i].toFixed(6) + ', ' + P.cx[i].toFixed(6));
    lines.push('🗺️ گوگل مپس: https://www.google.com/maps?q=' + P.cy[i].toFixed(6) + ',' + P.cx[i].toFixed(6));
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ *
   * 9) بازرس — برج شاخص
   * ------------------------------------------------------------------ */
  var STATUS_LABEL = { completed: 'تکمیل‌شده', building: 'در حال ساخت', unknown: 'نامشخص در منابع' };
  function renderLandmarkInspector(i) {
    var l = CORE.landmarks[i];
    var starred = state.sl.landmarks.indexOf(i) >= 0;
    var accTag = l.accuracy === 'exact' ? '<span class="tag ok">مختصات دقیق</span>' : '<span class="tag warn">مختصات تقریبی</span>';
    var stTag = l.statusCat === 'completed' ? '<span class="tag ok">' + STATUS_LABEL.completed + '</span>' : (l.statusCat === 'building' ? '<span class="tag warn">' + STATUS_LABEL.building + '</span>' : '<span class="tag">' + STATUS_LABEL.unknown + '</span>');
    var h = '';
    h += '<div class="lm-hero">' +
      '<div class="kv hl"><span>ارتفاع نمایشی (تخمینی)</span><b>' + fmt(l.height) + ' <small>متر</small></b></div>' +
      '<div class="kv"><span>تعداد طبقات (منبع)</span><b>' + (l.floorsN ? fmt(l.floorsN) + ' <small>طبقه</small>' : 'نامشخص') + '</b></div>' +
      '</div>';
    h += '<div class="note gold" style="margin-bottom:10px"><b>برج شاخص · ' + esc(l.locality) + '</b> ' + stTag + ' ' + accTag +
      '<br>' + esc(l.usage || 'کاربری نامشخص') + '</div>';
    var facts = [];
    facts.push(['نشانی', l.address || '—']);
    if (l.latin) facts.push(['نام لاتین', '<span dir="ltr">' + esc(l.latin) + '</span>']);
    facts.push(['وضعیت', l.status || '—']);
    if (l.year) facts.push(['سال', l.year]);
    facts.push(['طبقات (شرح)', l.floors || '—']);
    if (l.units_total) facts.push(['مجموع واحدها', l.units_total]);
    if (l.units_per_floor) facts.push(['واحد در هر طبقه', l.units_per_floor]);
    if (l.unit_sizes) facts.push(['متراژ واحدها', l.unit_sizes]);
    if (l.land) facts.push(['زمین / زیربنا', l.land]);
    if (l.architect) facts.push(['معمار', l.architect]);
    if (l.developer) facts.push(['سازنده / توسعه‌دهنده', l.developer]);
    if (l.amenities) facts.push(['امکانات', l.amenities]);
    if (l.price) facts.push(['قیمت (منبع)', l.price]);
    facts.push(['دقت مختصات', l.coord_src || '—']);
    if (l.notes) facts.push(['توضیحات', l.notes]);
    h += '<div class="facts">' + facts.map(function (f) { return '<div class="fact"><dt>' + f[0] + '</dt><dd>' + esc(f[1]).replace(/&lt;span dir=&quot;ltr&quot;&gt;/g, '<span dir="ltr">').replace(/&lt;\/span&gt;/g, '</span>') + '</dd></div>'; }).join('') + '</div>';
    if (l.sources && l.sources.length) {
      h += '<div class="sec" style="margin-top:10px"><div class="sec-title">منابع عمومی<small>' + fmt(l.sources.length) + ' منبع</small></div><div class="src-list">' +
        l.sources.map(function (s) { return '<a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(s) + '</a>'; }).join('') + '</div></div>';
    }
    h += '<div class="note">ارتفاع سه‌بعدی برج نمایشی است و از تعداد طبقات اعلام‌شده در منابع عمومی محاسبه شده است (هر طبقه ≈ ۳٫۴ متر + ۲ متر؛ برای ' + fmt(CORE.meta.lmHsrc.unknown || 0) + ' برجِ «طبقات نامشخص»، ۱۶ متر نمادین). بدنه و پلان برج نمادین (هشت‌ضلعی) است، نه محدوده واقعی بنا.</div>';
    h += '<div class="btn-row" style="margin-top:11px">' +
      '<a class="btn primary grow" target="_blank" rel="noopener" href="' + esc(l.gmap) + '">گوگل مپس</a>' +
      '<button type="button" class="btn ' + (starred ? 'on' : '') + '" id="btn-star-lm">' + (starred ? '✓ در سبد بررسی' : '☆ سبد بررسی') + '</button>' +
      '<button type="button" class="btn ' + (state.orbit ? 'on' : '') + '" id="btn-orbit-lm">چرخش</button></div>';

    $('insp-kind').textContent = 'برج شاخص';
    $('insp-kind').className = 'kind-badge sky';
    $('insp-title').textContent = l.name;
    $('insp-body').innerHTML = h;
    setShareButton('landmark', i, 'برج ' + l.name);
    var sb = $('btn-star-lm');
    if (sb) sb.addEventListener('click', function () { toggleStar('landmark', i); refreshStarBtn(sb, 'landmark', i); });
    var ob = $('btn-orbit-lm');
    if (ob) ob.addEventListener('click', function () { setOrbit(!state.orbit); ob.classList.toggle('on', state.orbit); });
  }

  /* ------------------------------------------------------------------ *
   * 10) بازرس — ساختمان / پهنه / محله
   * ------------------------------------------------------------------ */
  var BLD_TYPES = { '': 'ساختمان', apartments: 'آپارتمان', residential: 'مسکونی', house: 'خانه / ویلا', commercial: 'تجاری', retail: 'خرده‌فروشی', hotel: 'هتل', university: 'دانشگاه', college: 'آموزش عالی', museum: 'موزه', school: 'مدرسه', hospital: 'بیمارستان', mosque: 'مسجد', place_of_worship: 'محل عبادت', dormitory: 'خوابگاه', restaurant: 'رستوران' };
  function buildingTypeLabel(t) { return BLD_TYPES[t] || t || 'ساختمان'; }
  function renderBuildingInspector(i) {
    var a = B.attr;
    var nm = (RAW.buildings.nameDict[a.name[i]] || '').trim();
    var ty = RAW.buildings.typeDict[a.type[i]] || '';
    var hood = RAW.buildings.hoodDict[a.hood[i]] || '—';
    var typeTxt = buildingTypeLabel(ty);
    var bArea = a.area[i], bFloors = a.floors[i], bH = a.height[i];
    var lon = a.clon[i], lat = a.clat[i];
    var gmap = 'https://www.google.com/maps?q=' + lat.toFixed(6) + ',' + lon.toFixed(6);

    /* v6.1: پلاک parcel1 زیر بنا — از همان نقطه کلیک/هندسه، نه حدس */
    var link = (state.bldParcel && state.bldParcel.bld === i) ? state.bldParcel : null;
    if (!link) { try { link = parcelUnderPoint(lon, lat, null); if (link) link.bld = i; } catch (e) { link = null; } }
    var a2 = P ? P.attr : null;
    var pid = (link && link.id != null && a2 && link.id >= 0 && link.id < P.n) ? link.id : null;

    var h = '';
    /* --- کارت جمع‌وجور بنا (بدون فضای خالی) --- */
    h += '<div class="kv-grid bld-kv">' +
      '<div class="kv hl"><span>مساحت اشغال بنا (۱۴۰۲)</span><b>' + FMT.area(bArea) + ' <small>م²</small></b></div>' +
      '<div class="kv"><span>ارتفاع تخمینی</span><b>' + fmt(bH, 1) + ' <small>متر</small></b></div>' +
      '<div class="kv"><span>طبقات تخمینی</span><b>' + FMT.floors(bFloors) + '</b></div>' +
      '<div class="kv"><span>محله · نوع بنا</span><b style="font-size:12px">' + esc(hood) + ' · ' + esc(typeTxt) + '</b></div>' +
      '</div>';
    if (nm) h += '<div class="note"><b>نام ثبت‌شده بنا:</b> ' + esc(nm) + '</div>';
    h += '<div class="note gold"><b>تخمینی است:</b> لایه ساختمان‌های ۱۴۰۲ ارتفاع یا تعداد طبقات ندارد؛ این دو عدد از مساحت بنا و سطح اشغال/طبقات متعارف پهنه ۱۴۰۰ تخمین زده شده و مبنای جواز ساخت نیست. «مساحت اشغال بنا» با «مساحت پلاک» یکی نیست.</div>';

    if (pid != null) {
      var rule = CORE.zoningRules[a2.zc[pid]];
      var pArea = a2.area[pid], pJv = a2.jv[pid], pCode = parcelCode(pid);
      var share = pArea > 0 ? (bArea / pArea * 100) : null;
      var dF = (rule.floors == null) ? null : (bFloors - rule.floors);
      var dChip;
      if (rule.fixed === false || rule.floors == null) {
        dChip = '<span class="comply-chip muted">ضابطه این کد پهنه عدد ثابت طبقه ندارد (شرطی طبق طرح مصوب/ماده پنج) — سنجش طبقات با دستور نقشه</span>';
      } else if (dF > 0) {
        dChip = '<span class="comply-chip gold">★ بنا ' + FMT.floors(bFloors) + ' در برابر سقف رسمی ' + FMT.floors(rule.floors) + ' — ' + fmt(dF) + ' طبقه بیشتر: پتانسیل بازسازی با ضابطه شهریور ۱۳۹۸ روی این پلاک</span>';
      } else if (dF === 0) {
        dChip = '<span class="comply-chip ok">بنا در سقف رسمی پهنه است (' + FMT.floors(rule.floors) + ') — پتانسیل افزایش طبقه ندارد</span>';
      } else {
        dChip = '<span class="comply-chip warn">بنا ' + fmt(bFloors) + ' طبقه و ' + fmt(Math.abs(dF)) + ' طبقه زیر سقف رسمی (' + FMT.floors(rule.floors) + ') — فضای توسعه/افزون‌طبقه</span>';
      }
      h += '<div class="sec bld-parcel"><div class="sec-title">پلاک زیرین (parcel1)<small>' +
        (link.exact ? 'تطبیق مکانی دقیق' : 'نزدیک‌ترین پلاک — تطبیق تقریبی (' + fmt(Math.round(link.dist || 0)) + ' متر)') + '</small></div>' +
        '<div class="kv-grid">' +
        '<div class="kv hl"><span>مساحت پلاک (parcel1)</span><b>' + FMT.area(pArea) + ' <small>م²</small></b></div>' +
        '<div class="kv"><span>کد پلاک GIS</span><b dir="ltr" class="num" style="font-size:12px">' + pCode + '</b></div>' +
        '<div class="kv"><span>پهنه ۱۴۰۰ · سقف رسمی</span><b style="font-size:12px"><bdi dir="ltr">' + esc(rule.code) + '</bdi> · ' + (rule.fixed === false || rule.floors == null ? 'شرطی' : FMT.floors(rule.floors)) + '</b></div>' +
        '<div class="kv"><span>امتیاز مشارکت</span><b>' + FMT.score(pJv) + ' <small>از ۱۰۰</small></b></div>' +
        '</div>' +
        '<div class="rule-comply" style="margin-top:7px">' + dChip + '</div>' +
        (share != null ? '<div class="note"><b>سهم بنا از پلاک:</b> ' + FMT.area(bArea) + ' از ' + FMT.area(pArea) + ' م² (≈ ' + FMT.pct(share) + ' از سطح پلاک)' +
          (share > 100 ? ' — بیش از مساحت پلاک است؛ یعنی بنا بخشی از پلاک/مشاعات مجاور را می‌گیرد یا هندسه دو لایه دقیقاً روی هم منطبق نیست.' : '.') + '</div>' : '') +
        '<div class="btn-row" style="margin-top:8px"><button type="button" class="btn primary grow" id="btn-bld-parcel">تحلیل کامل پلاک و شبیه‌ساز سه‌بعدی</button></div>' +
        '<div class="btn-row" style="margin-top:6px">' +
        '<button type="button" class="btn" id="btn-bld-copy">کپی لینک پلاک</button>' +
        '<a class="btn" target="_blank" rel="noopener" href="' + gmap + '">گوگل مپس</a>' +
        '</div></div>';
    } else {
      h += '<div class="note warn"><b>پلاک parcel1 زیر این بنا پیدا نشد.</b> این بنا در محدوده‌ای است که لایه parcel1 قطعه ندارد (اقدسیه و ازگل بدون پوشش‌اند) یا بیرون محدوده رسمی است — پس متراژ پلاک، پهنه و امتیاز مشارکت برای آن قابل ارائه نیست.</div>';
      h += '<div class="kv-grid" style="margin-top:8px">' +
        '<div class="kv"><span>مختصات بنا</span><b dir="ltr" class="num" style="font-size:12px">' + lat.toFixed(6) + ', ' + lon.toFixed(6) + '</b></div>' +
        '<div class="kv"><span>محله (داده ۱۴۰۲)</span><b style="font-size:12px">' + esc(hood) + '</b></div>' +
        '</div>';
      h += '<div class="btn-row" style="margin-top:8px"><a class="btn primary grow" target="_blank" rel="noopener" href="' + gmap + '">مسیریابی در گوگل مپس</a>' +
        '<button type="button" class="btn" id="btn-bld-near">نزدیک‌ترین پلاک روی نقشه</button></div>';
    }

    $('insp-kind').textContent = 'ساختمان ۱۴۰۲';
    $('insp-kind').className = 'kind-badge violet';
    $('insp-title').textContent = (nm || typeTxt) + ' · ' + hood;
    $('insp-body').innerHTML = h;
    setShareButton(null);
    var ib = $('insp-bs'); if (ib) ib.hidden = true;

    var goBtn = $('btn-bld-parcel');
    if (goBtn) goBtn.addEventListener('click', function () {
      if (pid == null) return;
      selectParcel(pid, { fly: true, from: state.cameFrom });
      toast('پلاک ' + parcelCode(pid) + ' انتخاب شد — شبیه‌ساز سه‌بعدی در بازرس پلاک آماده است');
    });
    var cpBtn = $('btn-bld-copy');
    if (cpBtn) cpBtn.addEventListener('click', function () {
      if (pid == null) return;
      var u = buildShareUrl('parcel', pid);
      copyText(u).then(function (ok) { toast(ok ? 'لینک پلاک ' + parcelCode(pid) + ' کپی شد' : 'کپی ناموفق بود'); });
    });
    var nbBtn = $('btn-bld-near');
    if (nbBtn) nbBtn.addEventListener('click', function () {
      var cands = nearestParcels(lon, lat, 120);
      if (!cands.length) { toast('در شعاع ۱۲۰ متری پلاکی در لایه parcel1 نیست'); return; }
      selectParcel(cands[0].i, { fly: true, from: state.cameFrom });
      toast('نزدیک‌ترین پلاک (' + fmt(Math.round(cands[0].d)) + ' متر) انتخاب شد');
    });
  }
  function renderZoningInspector(zi) {
    var f = ZONING.features[zi], p = f.properties;
    var rule = CORE.zoningRules[p.zc];
    var zcol = state.zcColors[p.zc];
    var h = '';
    h += '<div class="zcard" style="margin-bottom:10px"><div class="zcard-head"><span class="zcode-badge" style="background:' + zcol + '">' + esc(p.code) + '</span>' +
      '<span class="zcard-name">' + esc(p.desc) + '</span><span class="tag">' + esc(rule.groupLabel) + '</span></div>' +
      '<div class="zcard-desc">' + esc(p.main) + ' — ' + esc(rule.note) + '</div>' +
      ruleOfficialBadge(rule) + rulePillsHtml(rule) + ruleNotesHtml(rule) +
      '</div>';
    h += '<div class="kv-grid"><div class="kv"><span>مساحت ناحیه پهنه</span><b>' + fmt(p.ah, 1) + ' <small>هکتار</small></b></div>' +
      '<div class="kv"><span>محله (داده منبع)</span><b style="font-size:12px">' + esc(p.hood || '—') + '</b></div></div>';
    h += '<div class="note gold" style="margin-top:9px">ضابطه از دفترچه طرح تفصیلی یکپارچه شهر تهران (اصلاحی شهریور ۱۳۹۸، ' + esc(rule.cit || '') + ') — نیازمند استعلام دستور نقشه شهرداری تهران. این ناحیه یکی از ' + fmt(rule.n) + ' ناحیه با کد ' + esc(p.code) + ' در منطقه ۱ است.</div>';
    $('insp-kind').textContent = 'پهنه ۱۴۰۰';
    $('insp-kind').className = 'kind-badge emerald';
    $('insp-title').textContent = p.code + ' — ' + p.desc;
    $('insp-body').innerHTML = h;
    setShareButton(null);
  }
  function renderCommunityInspector(ci) {
    var f = CORE.communities.features[ci], p = f.properties, st = p.stats || {};
    var h = '';
    if (p.name === 'اقدسیه' || p.name === 'ازگل') {
      h += '<div class="note warn"><b>پوشش داده parcel1 صفر است:</b> محله «' + esc(p.name) + '» در لایه قطعات parcel1 هیچ قطعه‌ای ندارد؛ بنابراین نقشه حرارتی و امتیاز مشارکت برای آن نمایش داده نمی‌شود (این محدودیت در داده منبع است، نه خطای برنامه).</div>';
    }
    h += '<div class="kv-grid" style="margin-top:8px">' +
      '<div class="kv"><span>مساحت محله</span><b>' + fmt(p.area_ha, 1) + ' <small>هکتار</small></b></div>' +
      '<div class="kv"><span>جمعیت (۱۳۹۵)</span><b>' + fmt(p.pop95) + '</b></div>' +
      '<div class="kv"><span>خانوار (۱۳۹۵)</span><b>' + fmt(p.hh95) + '</b></div>' +
      '<div class="kv"><span>قطعات parcel1</span><b>' + fmt(p.parcels_n) + '</b></div>' +
      '<div class="kv"><span>ساختمان‌های ثبت‌شده</span><b>' + fmt(p.buildings_n) + '</b></div>' +
      '<div class="kv"><span>ساختمان نام‌دار</span><b>' + fmt(p.buildings_named) + '</b></div>' +
      '<div class="kv"><span>میانگین مساحت قطعه</span><b>' + (p.parcels_mean_m2 != null ? fmt(p.parcels_mean_m2) + ' <small>م²</small>' : '—') + '</b></div>' +
      '<div class="kv hl"><span>میانگین امتیاز مشارکت (واجد شرایط)</span><b>' + (st.meanJv != null ? fmt(st.meanJv) + ' <small>از ۱۰۰</small>' : '—') + '</b></div>' +
      '<div class="kv"><span>بیشترین امتیاز مشارکت</span><b>' + (st.maxJv != null ? fmt(st.maxJv) : '—') + '</b></div>' +
      '<div class="kv"><span>فرصت‌های ۷۰+</span><b>' + fmt(st.topN || 0) + '</b></div>' +
      '</div>';
    h += '<div class="note" style="margin-top:9px"><b>پهنه غالب:</b> ' + esc(p.dominant_zone || '—') + ' — ' + esc(p.dominant_desc || '—') + ' (' + fmt(p.dominant_share, 1) + '٪) · ' + esc(p.top_zones || '') + '<br><b>معابر:</b> ' + fmt(p.roads_n) + ' قطعه، ' + fmt(p.roads_len_km, 1) + ' کیلومتر</div>';
    if (st.eligN) h += '<div class="btn-row" style="margin-top:10px"><button type="button" class="btn primary grow" id="btn-hood-opps">نمایش برترین فرصت‌های ' + esc(p.name) + '</button></div>';
    $('insp-kind').textContent = 'محله';
    $('insp-kind').className = 'kind-badge emerald';
    $('insp-title').textContent = p.name;
    $('insp-body').innerHTML = h;
    setShareButton(null);
    var b = $('btn-hood-opps');
    if (b) b.addEventListener('click', function () {
      state.opps.hood = p.name; $('of-hood').value = p.name; state.opps.limit = 80;
      state.drawer = null; openOpps();
    });
  }
  function renderInspector(kind, id) {
    if (kind === 'parcel') renderParcelInspector(id);
    else if (kind === 'landmark') renderLandmarkInspector(id);
    else if (kind === 'building') renderBuildingInspector(id);
    else if (kind === 'zoning') renderZoningInspector(id);
    else if (kind === 'community') renderCommunityInspector(id);
    else if (kind === 'aggregation') { if (AGG) renderAggregationInspector(id); }
  }


  /* ------------------------------------------------------------------ *
   * 10.5) v3 — بسته‌های تجمیعی (Aggregation Inspector)
   * ------------------------------------------------------------------ */
  function aggScoreBand(sc) {
    if (sc >= 88) return { color: '#fbbf24', label: 'بسته طلایی' };
    if (sc >= 82) return { color: '#2dd4a7', label: 'بسته ممتاز' };
    if (sc >= 76) return { color: '#38bdf8', label: 'بسته مستعد' };
    return { color: '#94a3b8', label: 'بسته قابل بررسی' };
  }
  function flyToAgg(ci) {
    var c = AGG.clusters[ci]; if (!c) return;
    var pad = viewPadding();
    var cam = map.cameraForBounds([[c.bbox[0], c.bbox[1]], [c.bbox[2], c.bbox[3]]], { padding: pad, bearing: map.getBearing() + 18 });
    var z = cam ? clamp(cam.zoom + 0.55, 15.75, 16.9) : 16.3;
    var center = cam ? cam.center : { lng: c.lon, lat: c.lat };
    map.flyTo({ center: center, zoom: z, pitch: 58, bearing: map.getBearing() + 24, padding: pad, speed: 0.82, curve: 1.4, essential: true });
  }
  function selectAgg(ci, opts) {
    opts = opts || {};
    if (!AGG) return;
    var c = AGG.clusters[ci]; if (!c) return;
    clearSelState(); clearBeacon();
    if (state.tour) exitTour(true);
    if (!state.layers.agg) setLayer('agg', true);
    state.sel = { type: 'aggregation', id: ci, members: c.members };
    setFS('aggregation', ci, { selected: true });
    c.members.forEach(function (m) { setFS('parcel', m, { selected: true }); });
    placeBeacon(c.lon, c.lat, c.id + ' · ' + FMT.areaTxt(c.area));
    state.aggCalcId = -1; state.calcParcel = -1;
    openInspector('aggregation', ci, opts.from);
    if (opts.fly !== false) flyToAgg(ci);
    if (state.aggListEl) scheduleLabelLayout();
    syncUrl();
  }
  function defaultAggCalc(ci) {
    var c = AGG.clusters[ci];
    var zcIdx = -1, a = P.attr;
    // dominant zone code among members (use first member's zoning rule; codes are compatible)
    for (var k = 0; k < c.members.length; k++) {
      var m = c.members[k];
      var code = CORE.zoningRules[a.zc[m]].code;
      if (code === c.zcode) { zcIdx = a.zc[m]; break; }
    }
    if (zcIdx < 0) zcIdx = a.zc[c.members[0]];
    var rule = CORE.zoningRules[zcIdx];
    var tier = CORE.marketTier[c.hood] == null ? 60 : CORE.marketTier[c.hood];
    var ref = mpForHood(c.hood);
    var price = ref ? mpStat(ref, mpMode()) : clamp(ZS.priceDefault(tier), PRICE_MIN, PRICE_MAX);
    return { area: c.area, ownerShare: 60, occ: rule.occ == null ? 40 : rule.occ, floors: rule.floors == null ? 3 : rule.floors, cost: 35, price: price, eff: 0.85, zcIdx: zcIdx,
      mpPrimary: ref ? ref.key : null, mpRef: ref ? ref.key : null, mpOverride: false };
  }
  function getAggCalc(ci) {
    if (state.aggCalcId !== ci || !state.aggCalc) { state.aggCalc = defaultAggCalc(ci); state.aggCalcId = ci; }
    return state.aggCalc;
  }
  function aggSubbar(label, val, color, hint) {
    return '<div class="subbar" title="' + esc(hint || '') + '">' +
      '<span class="subbar-lbl">' + label + '</span>' +
      '<span class="subbar-track"><span class="subbar-fill" style="width:' + clamp(val, 0, 100) + '%;background:' + color + '"></span></span>' +
      '<span class="subbar-val">' + fmt(val) + '</span></div>';
  }
  function renderAggregationInspector(ci) {
    var c = AGG.clusters[ci]; if (!c) return;
    var a = P.attr, rule = CORE.zoningRules[a.zc[c.members[0]]];
    var band = aggScoreBand(c.score);
    var zrule = null;
    for (var m0 = 0; m0 < c.members.length; m0++) { if (CORE.zoningRules[a.zc[c.members[m0]]].code === c.zcode) { zrule = CORE.zoningRules[a.zc[c.members[m0]]]; break; } }
    if (!zrule) zrule = rule;
    var tier = CORE.marketTier[c.hood] == null ? 60 : CORE.marketTier[c.hood];
    var calc = getAggCalc(ci);
    var aggStarred = state.sl.aggs.indexOf(ci) >= 0;
    var v = state.zcColors[calc.zcIdx == null ? a.zc[c.members[0]] : calc.zcIdx];
    var R = 40, C = 2 * Math.PI * R;
    var up = c.uplift, upTxt = (up >= 0 ? '+' : '−') + fmt(Math.abs(up), 1);
    var subbars = aggSubbar('مقیاس و مساحت', c.sub.scale, '#fbbf24', 'بازه بهینه ۱٬۰۰۰ تا ۴٬۵۰۰ م²')
      + aggSubbar('پهنه و ساخت', c.sub.zoning, '#2dd4a7', 'میانگین وزنی قابلیت ساخت پهنه اعضا')
      + aggSubbar('سهولت مالکیت', c.sub.owners, '#38bdf8', '۲ مالک: ۱۰۰ · ۳ مالک: ۷۲ · ۴ مالک: ۵۰')
      + aggSubbar('نظم و هندسه', c.sub.regular, '#a78bfa', 'فشردگی، پرشدگی مستطیل محیطی و جبهه')
      + aggSubbar('پتانسیل تخریب', c.sub.teardown, '#fb7185', 'میانگین وزنی سطح اشغال پایین‌تر = بهتر')
      + aggSubbar('دسترسی به معبر', c.sub.access, '#f59e0b', 'بر اساس نزدیک‌ترین معبر اصلی اعضا')
      + aggSubbar('بازار محله', c.sub.market, '#fde047', 'تیر بازار محله');

    var h = '';
    /* --- کارت امتیاز --- */
    h += '<div class="score-card agg-score-card">' +
      '<div class="gauge"><svg width="92" height="92" viewBox="0 0 92 92">' +
      '<circle cx="46" cy="46" r="' + R + '" fill="none" class="gauge-track" stroke-width="7"/>' +
      '<circle cx="46" cy="46" r="' + R + '" fill="none" stroke="' + band.color + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (C * c.score / 100).toFixed(1) + ' ' + C.toFixed(1) + '"/>' +
      '</svg><div class="gauge-val"><b>' + FMT.score(c.score) + '</b><span>امتیاز تجمیع</span></div></div>' +
      '<div class="score-side"><div class="rating-row"><span class="rating-chip gold" style="background:' + band.color + '22;color:' + band.color + '">' + band.label + '</span>' +
      '<span class="rating-hint">امتیاز جذابیت بسته تجمیعی (۰–۱۰۰)</span></div>' +
      '<div class="subbars">' + subbars + '</div></div></div>';

    /* --- ارتقای مقیاس --- */
    h += '<div class="note ' + (up >= 0 ? 'emerald' : 'warn') + ' agg-uplift"><b>ارتقای مقیاس: ' + upTxt + ' امتیاز</b> نسبت به میانگین وزنی تک‌پلاک‌ها · ' +
      '<span class="agg-jv-inline">امتیاز مشارکت ترکیبی <b>' + FMT.score(c.jv) + '</b> از ۱۰۰</span> (تک‌پلاک‌ها: ' + FMT.score(c.jvStand) + ')' +
      '<br>یکپارچه‌سازی ' + fmt(c.n) + ' پلاک، قطعه‌ای با امتیاز مقیاس ' + fmt(c.sA) + ' می‌سازد؛ «تعداد مالکان» = حداقل ' + fmt(c.owners) + ' مالک/معامله (فرض: هر پلاک یک مالک).</div>';

    /* --- سنجه‌های کلیدی --- */
    h += '<div class="sec"><div class="sec-title">سنجه‌های بسته تجمیعی<small>محاسبه ساخت‌یافته (UTM 39N)</small></div><div class="kv-grid">' +
      '<div class="kv hl"><span>مساحت کل تجمیعی</span><b>' + FMT.area(c.area) + ' <small>م²</small></b></div>' +
      '<div class="kv"><span>تعداد قطعات / مالکان</span><b>' + fmt(c.n) + ' <small>پلاک</small> · ' + fmt(c.owners) + ' <small>مالک</small></b></div>' +
      '<div class="kv"><span>جبهه خیابانی تقریبی</span><b>' + fmt(c.frontage) + ' <small>م</small></b></div>' +
      '<div class="kv"><span>بر × عمق مستطیل محیطی</span><b><span dir="ltr">' + fmt(c.width) + ' × ' + fmt(c.depth) + '</span> <small>م</small></b></div>' +
      '<div class="kv"><span>فشردگی / پرشدگی</span><b>' + fmt(c.compact) + '<small>٪</small> · ' + fmt(c.rectFill) + '<small>٪</small></b></div>' +
      '<div class="kv"><span>مرز مشترک اعضا</span><b>' + fmt(c.sharedBoundary) + ' <small>م</small></b></div>' +
      '</div>' +
      '<div class="note"><b>محله:</b> ' + esc(c.hood) + ' · <b>پهنه:</b> <bdi dir="ltr">' + esc(c.zcodes.join(' / ')) + '</bdi>' + (c.mixed ? ' (ترکیب سازگار)' : '') +
      (c.roadName ? ' · <b>معبر نزدیک:</b> ' + esc(c.roadName) : '') +
      ' <br>وضعیت ساخت بسته: <b>' + aggBuiltStatus(c).text + '</b> · سطح بازار محله: <b>' + FMT.score(tier) + ' از ۱۰۰</b> · جانمایی: <span dir="ltr" class="num">' + c.lat.toFixed(6) + ', ' + c.lon.toFixed(6) + '</span></div></div>';

    /* --- v5: شاخص سهولت معامله --- */
    h += dealEaseSectionHtml(aggDealEase(ci), {
      ownersNote: fmt(c.n) + ' پلاک هم‌مرز → حداقل ' + fmt(c.owners) + ' مالک/معامله لازم است (فرض هر پلاک یک مالک؛ مالکیت واقعی نیازمند استعلام ثبتی است)',
      roadNote: (c.roadName ? ('معبر نزدیک: ' + c.roadName + ' · جبهه تقریبی ' + fmt(c.frontage) + ' متر') : ('جبهه خیابانی تقریبی ' + fmt(c.frontage) + ' متر'))
    });

    /* --- کارت اعضای بسته --- */
    h += '<div class="sec"><div class="sec-title">قطعات عضو بسته<small>برای بازرسی هر پلاک کلیک کنید</small></div><div class="agg-members">';
    c.members.forEach(function (mi, k) {
      var jv = a.jv[mi], bnd = ZS.jvBand(jv);
      h += '<button type="button" class="agg-member" data-p="' + mi + '">' +
        '<span class="agg-member-score" style="background:' + bnd.color + ';color:#0b1220">' + FMT.score(jv) + '</span>' +
        '<span class="agg-member-main"><b dir="ltr">' + parcelCode(mi) + '</b>' +
        '<span>' + FMT.areaTxt(a.area[mi]) + ' · ' + esc(CORE.zoningRules[a.zc[mi]].code) + ' · ' + bsChipHtml(mi) + '</span></span>' +
        '<span class="agg-member-go" aria-hidden="true">‹</span></button>';
    });
    h += '</div><div class="note">تشخیص هندسی مبتنی بر هم‌مرزی قطعات <bdi dir="ltr">parcel1</bdi> — بدون اطلاع از وضعیت مالکیت/تفکیک واقعی. مرز مشترک هر جفت عضو ≥ ۴ متر است (تماس گوشه‌ای رد شده). پیش از هرگونه پیشنهاد، وضعیت ثبتی و مالکیت هر پلاک استعلام شود.</div></div>';

    /* --- پهنه (v6: ضابطه رسمی شهریور ۱۳۹۸) --- */
    h += '<div class="sec"><div class="sec-title">پهنه‌بندی رسمی ۱۴۰۰<small>تطبیق مکانی با zoning1400 · ضابطه شهریور ۱۳۹۸</small></div>' +
      '<div class="zcard"><div class="zcard-head"><span class="zcode-badge" style="background:' + v + '">' + esc(zrule.code) + '</span>' +
      '<span class="zcard-name">' + esc(zrule.desc) + '</span><span class="tag">' + esc(zrule.groupLabel) + '</span></div>' +
      ruleOfficialBadge(zrule) +
      '<div class="zcard-desc">' + esc(zrule.main) + ' — ' + esc(zrule.note) + '</div>' +
      rulePillsHtml(zrule) +
      '<div class="rule-comply">' + ruleComplianceHtml(zrule, c.area, Math.max(c.width, c.depth), 'agg', c.n) + '</div>' +
      ruleNotesHtml(zrule) +
      '<div class="note gold" style="margin-top:8px"><b>مبنای ضابطه:</b> دفترچه طرح تفصیلی یکپارچه شهر تهران (اصلاحی شهریور ۱۳۹۸، جدول ' + fmt(zrule.tbl) + ' ص ' + fmt(zrule.page) + ')؛ برای معامله قطعی، استعلام مصوبات جدیدتر و «دستور نقشه» شهرداری تهران الزامی است.</div></div></div>';

    /* --- v5: شبیه‌سازی ساخت سه‌بعدی --- */
    h += simSectionHtml();

    /* --- ماشین‌حساب تجمیعی --- */
    h += '<div class="sec"><div class="sec-title">ماشین‌حساب مشارکت بسته تجمیعی<small>محاسبه زنده</small></div>' +
      '<div class="calc"><span class="calc-badge">فرض قابل ویرایش کاربر — قیمت رسمی نیست</span>' +
      rangeRow('ac-owner', 'سهم مالک (سازنده: مکمل)', 30, 80, 1, calc.ownerShare) +
      rangeRow('ac-floors', 'طبقات مفروض', 2, 25, 1, calc.floors) +
      rangeRow('ac-occ', 'سطح اشغال مفروض', 20, 70, 1, calc.occ) +
      rangeRow('ac-cost', 'هزینه ساخت (میلیون تومان بر م²)', 15, 80, 1, calc.cost) +
      rangeRow('ac-price', 'قیمت فروش (میلیون تومان بر م²)', PRICE_MIN, PRICE_MAX, PRICE_STEP, calc.price) +
      mpStripHtml('ac', calc, c.hood) +
      '<div class="note" style="margin-top:2px"><b>نکته تعداد مالکان:</b> این بسته ' + fmt(c.n) + ' پلاک دارد → حداقل ' + fmt(c.owners) + ' مالک/معامله لازم است. سهم مالک (' + fmt(calc.ownerShare) + '٪) سهم کل مالکان از ساختمان جدید است و باید بین آن‌ها تقسیم شود؛ هر پلاک کوچک‌تر سهم کمتری می‌گیرد. ماشین‌حساب کل بسته را یکجا برآورد می‌کند.</div>' +
      '<div class="calc-out-grid" id="agg-calc-out"></div>' +
      '<div class="calc-foot">فرمول یکسان با بازرس تک‌پلاک: زیربنای ناخالص = مساحت کل × سطح اشغال × طبقات · قابل‌فروش = ناخالص × ۸۵٪ · ارزش فروش = قابل‌فروش × قیمت · هزینه = ناخالص × هزینه ساخت + ۸٪ عوارض/نظارت. صرفاً برآورد تحلیلی است.</div>' +
      '</div></div>';

    /* --- اقدام‌ها --- */
    h += '<div class="btn-row" style="margin-bottom:8px">' +
      '<button type="button" class="btn primary grow" id="btn-ag-copy">' +
      '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg>' +
      'کپی خلاصه بسته تجمیعی</button>' +
      '<button type="button" class="btn ' + (aggStarred ? 'on' : '') + '" id="btn-ag-star">' + (aggStarred ? '✓ در سبد بررسی' : '☆ سبد بررسی') + '</button>' +
      '<button type="button" class="btn" id="btn-ag-zoom">بزرگ‌نمایی</button></div>' +
      '<div class="btn-row">' +
      '<a class="btn grow" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + c.lat.toFixed(6) + ',' + c.lon.toFixed(6) + '">گوگل مپس</a>' +
      '<button type="button" class="btn" id="btn-ag-agg-list">بازگشت به فهرست بسته‌ها</button></div>' +
      '<div class="note" style="margin-top:10px">مختصات نماینده بسته: <span dir="ltr" class="num">' + c.lat.toFixed(6) + ', ' + c.lon.toFixed(6) + '</span> · شناسه بسته: <span dir="ltr" class="num">' + c.id + '</span></div>';

    $('insp-kind').textContent = 'بسته تجمیعی';
    $('insp-kind').className = 'kind-badge emerald';
    $('insp-title').textContent = c.id + ' · ' + c.hood + ' — ' + FMT.areaTxt(c.area);
    var abst = aggBuiltStatus(c), aib = $('insp-bs');
    if (aib) {
      aib.hidden = false;
      aib.className = 'bs-badge ' + abst.key;
      aib.title = ZS.BUILT_CAVEAT;
      aib.innerHTML = '<i class="bs-dot" style="background:' + abst.color + '"></i>' + abst.text;
    }
    $('insp-body').innerHTML = h;
    setShareButton('aggregation', ci, 'بسته ' + c.id);
    setPitchButton('aggregation', ci, 'بسته ' + c.id);
    wireAggInspector(ci);
    scheduleLabelLayout();
  }
  function updateAggCalcLabels() {
    var c = state.aggCalc; if (!c) return;
    var set = function (id, txt) { var e = $(id); if (e) e.textContent = txt; };
    set('ac-owner-val', fmt(c.ownerShare) + '٪ مالک · ' + fmt(100 - c.ownerShare) + '٪ سازنده');
    set('ac-floors-val', fmt(c.floors) + ' طبقه');
    set('ac-occ-val', fmt(c.occ) + '٪');
    set('ac-cost-val', fmt(c.cost));
    set('ac-price-val', fmt(c.price));
  }
  function renderAggCalcOut() {
    var el = $('agg-calc-out'); if (!el) return;
    var c = state.aggCalc, o = ZS.calcJV(c);
    el.innerHTML =
      '<div class="out"><span>زیربنای ناخالص</span><b>' + FMT.area(o.gross) + ' <small>م²</small></b></div>' +
      '<div class="out"><span>زیربنای قابل‌فروش (۸۵٪)</span><b>' + FMT.area(o.sellable) + ' <small>م²</small></b></div>' +
      '<div class="out"><span>ارزش فروش برآوردی</span><b>' + fmtMoney(o.value) + '</b></div>' +
      '<div class="out"><span>هزینه ساخت + عوارض (۸٪)</span><b>' + fmtMoney(o.totalCost) + '</b></div>' +
      '<div class="out gold"><span>سهم کل مالکان (' + fmt(c.ownerShare) + '٪)</span><b>' + fmtMoney(o.ownerValue) + '</b><span>≈ ' + FMT.area(o.ownerArea) + ' م²</span></div>' +
      '<div class="out"><span>سهم سازنده (' + fmt(100 - c.ownerShare) + '٪)</span><b>' + fmtMoney(o.builderValue) + '</b></div>' +
      '<div class="out ' + (o.builderProfit < 0 ? 'neg' : 'emerald') + '"><span>سود سازنده</span><b>' + fmtMoney(o.builderProfit) + '</b><span>بازده به هزینه: ' + fmt(o.builderRoi) + '٪</span></div>' +
      '<div class="out ' + (o.builderProfit < 0 ? 'neg' : '') + '"><span>حاشیه سود سازنده</span><b>' + fmt(o.builderMargin, 1) + '٪</b><span>از ارزش فروش</span></div>';
  }
  function buildAggSummary(ci) {
    var c = AGG.clusters[ci], a = P.attr;
    var zrule = clusterDominantRule(c);
    var calc = (state.aggCalcId === ci && state.aggCalc) ? state.aggCalc : defaultAggCalc(ci);
    var o = ZS.calcJV(calc);
    var lines = [];
    lines.push('🏗️ زیلو ۳ بعدی — خلاصه بسته تجمیعی ' + c.id);
    lines.push('📍 محله: ' + c.hood + ' · پهنه: ' + c.zcodes.join('/') + ' · ' + c.n + ' پلاک → حداقل ' + c.owners + ' مالک/معامله (فرض: هر پلاک یک مالک)');
    lines.push('📜 ضابطه رسمی (شهریور ۱۳۹۸ · ' + (zrule.cit || '') + '): ' + zrule.code + ' — ' + zrule.desc + ' | ' + (zrule.fixed === false ? 'شرطی طبق طرح مصوب/ماده پنج' : (zrule.floors != null ? zrule.floors + ' طبقه · ' : '') + (zrule.occ != null ? zrule.occ + '٪ اشغال' : '') + (zrule.far != null ? ' · تراکم ' + fmt(zrule.far * 100, 0) + '٪' : '')) + (zrule.minArea != null ? ' · حداقل قطعه ' + fmt(zrule.minArea) + ' م²' : '') + (zrule.minRoad != null ? ' · حداقل معبر ' + fmt(zrule.minRoad) + ' م' : '') + ' | تجمیع ' + c.n + ' پلاک: +' + fmt((c.n - 1) * 20) + '٪ تراکم تشویقی (سقف ۱ طبقه) — بند ۹-۶');
    lines.push('📐 مساحت کل تجمیعی: ' + FMT.area(c.area) + ' م² · جبهه خیابانی تقریبی: ' + fmt(c.frontage) + ' م · فشردگی: ' + fmt(c.compact) + '٪');
    lines.push('⭐ امتیاز جذابیت تجمیع: ' + FMT.score(c.score) + ' از ۱۰۰ · امتیاز مشارکت ترکیبی: ' + FMT.score(c.jv) + ' از ۱۰۰ (میانگین وزنی تک‌پلاک‌ها: ' + fmt(c.jvStand, 1) + ')');
    lines.push('📈 ارتقای مقیاس: ' + (c.uplift >= 0 ? '+' : '−') + fmt(Math.abs(c.uplift), 1) + ' امتیاز');
    lines.push('🧩 اعضای بسته:');
    c.members.forEach(function (mi, k) {
      lines.push('   ' + (k + 1) + ') پلاک ' + parcelCode(mi) + ' | ' + FMT.area(a.area[mi]) + ' م² | امتیاز ' + FMT.score(a.jv[mi]) + ' | پوشش ' + FMT.pct(a.coverage[mi]) + ' | ' + CORE.zoningRules[a.zc[mi]].code);
    });
    lines.push('💰 برآورد مشارکت کل بسته (فرض قابل ویرایش، قیمت رسمی نیست):');
    lines.push('   • ' + mpSourceLine(calc));
    lines.push('   • زیربنای قابل‌فروش: ' + FMT.area(o.sellable) + ' م² × ' + FMT.pricePerM2(calc.price) + ' → ارزش فروش ≈ ' + FMT.money(o.value));
    lines.push('   • سهم کل مالکان (' + fmt(calc.ownerShare) + '٪): ≈ ' + fmtMoney(o.ownerValue) + ' (≈ ' + FMT.area(o.ownerArea) + ' م²)');
    lines.push('   • سود سازنده: ≈ ' + fmtMoney(o.builderProfit) + ' (حاشیه ' + fmt(o.builderMargin, 1) + '٪)');
    lines.push('⚠️ تشخیص هندسی مبتنی بر هم‌مرزی قطعات parcel1 — بدون اطلاع از وضعیت مالکیت/تفکیک واقعی؛ ارقام برآورد تحلیلی و نیازمند استعلام دستور نقشه و بررسی ثبتی است.');
    lines.push('🧭 مختصات: ' + c.lat.toFixed(6) + ', ' + c.lon.toFixed(6));
    lines.push('🗺️ گوگل مپس: https://www.google.com/maps?q=' + c.lat.toFixed(6) + ',' + c.lon.toFixed(6));
    return lines.join('\n');
  }
  function wireAggInspector(ci) {
    var c = state.aggCalc;
    var hood = AGG.clusters[ci].hood;
    updateAggCalcLabels(); renderAggCalcOut();
    wireSim();
    var stb = $('btn-ag-star'); if (stb) stb.addEventListener('click', function () { toggleStar('aggregation', ci); refreshStarBtn(stb, 'aggregation', ci); });
    var bind = function (id, key) { var el = $(id); if (!el) return; el.addEventListener('input', function () { c[key] = +el.value; updateAggCalcLabels(); renderAggCalcOut(); }); };
    bind('ac-owner', 'ownerShare'); bind('ac-floors', 'floors'); bind('ac-occ', 'occ'); bind('ac-cost', 'cost');
    /* v6.2 — تغییر دستی اسلایدر قیمت = نرخ دستی/فرضی برای این نشست */
    var pel = $('ac-price');
    if (pel) pel.addEventListener('input', function () { c.price = +pel.value; c.mpOverride = true; mpSyncCalcUi('agg', hood); });
    var strip = $('ac-mp-strip');
    if (strip) strip.addEventListener('click', function (ev) { mpStripClick(ev, 'agg', hood); });
    var cp = $('btn-ag-copy'); if (cp) cp.addEventListener('click', function () {
      copyText(buildAggSummary(ci)).then(function (ok) { toast(ok ? 'خلاصه بسته تجمیعی کپی شد — آماده ارسال' : 'کپی ناموفق بود'); });
    });
    var zm = $('btn-ag-zoom'); if (zm) zm.addEventListener('click', function () { flyToAgg(ci); });
    var al = $('btn-ag-agg-list'); if (al) al.addEventListener('click', function () {
      state.oppsTab = 'agg'; state.drawer = null; openOpps();
    });
    document.querySelectorAll('#insp-body .agg-member').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mi = +btn.dataset.p;
        state.cameFromAgg = ci;
        selectParcel(mi, { fly: true, from: 'agg' });
      });
    });
    var body = $('insp-body'); if (body) body.scrollTop = 0;
  }

  /* ------------------------------------------------------------------ *
   * 11) برترین فرصت‌های مشارکت
   * ------------------------------------------------------------------ */
  function initOpps() {
    // v3: tabs تک‌پلاک / بسته‌های تجمیعی
    var tabs = $('opp-tabs');
    if (tabs) tabs.addEventListener('click', function (e) {
      var b = e.target.closest('.opp-tab'); if (!b) return;
      setOppsTab(b.dataset.tab);
    });
    var afh = $('af-hood');
    if (afh) afh.addEventListener('change', function () { state.agg.hood = afh.value; state.agg.limit = 80; renderAggs(); });
    var afa = $('af-area'); if (afa) afa.addEventListener('change', function () { state.agg.area = +afa.value; state.agg.limit = 80; renderAggs(); });
    var afo = $('af-owners'); if (afo) afo.addEventListener('change', function () { state.agg.owners = +afo.value; state.agg.limit = 80; renderAggs(); });
    var afb = $('af-built'); if (afb) afb.addEventListener('change', function () { state.agg.built = afb.value; state.agg.limit = 80; renderAggs(); });
    var agl = $('agg-list');
    if (agl) agl.addEventListener('click', function (e) {
      var item = e.target.closest('.agg-item');
      if (item && item.dataset.c != null) selectAgg(+item.dataset.c, { from: 'opps', fly: true });
      else if (e.target.closest('#agg-more')) { state.agg.limit += 80; renderAggs(true); }
    });
    state.aggListEl = agl;

    var sel = $('of-hood');
    if (sel) sel.addEventListener('change', function () { state.opps.hood = sel.value; state.opps.limit = 80; renderOpps(); });
    $('of-area').addEventListener('change', function () { state.opps.area = +this.value; state.opps.limit = 80; renderOpps(); });
    $('of-group').addEventListener('change', function () { state.opps.group = this.value; state.opps.limit = 80; renderOpps(); });
    var ofb = $('of-built'); if (ofb) ofb.addEventListener('change', function () { state.opps.built = ofb.value; state.opps.limit = 80; renderOpps(); });
    var sc = $('of-score');
    sc.addEventListener('input', function () { state.opps.score = +this.value; $('of-score-val').textContent = fmt(this.value); state.opps.limit = 80; renderOpps(); });
    $('opps-list').addEventListener('click', function (e) {
      var item = e.target.closest('.opp-item');
      if (item && item.dataset.i != null) selectParcel(+item.dataset.i, { from: 'opps', fly: true });
      else if (e.target.closest('#opps-more')) { state.opps.limit += 80; renderOpps(true); }
    });
    populateOppFilters();
    populateAggFilters();
  }

  /* v4: پرکردن گزینه‌های فیلتر فرصت‌ها بعد از رسیدن داده parcel1 (موج ۲) */
  function populateOppFilters() {
    if (!P || state._oppFiltersDone) return;
    state._oppFiltersDone = true;
    var hoods = {};
    CORE.topOpp.forEach(function (i) { var h = CORE.hoodDict[P.attr.hood[i]]; hoods[h] = (hoods[h] || 0) + 1; });
    var sel = $('of-hood'); if (!sel) return;
    Object.keys(hoods).sort(function (a, b) { return hoods[b] - hoods[a]; }).forEach(function (h) {
      var o = document.createElement('option'); o.value = h; o.textContent = h + ' (' + fmt(hoods[h]) + ')'; sel.appendChild(o);
    });
  }
  function populateAggFilters() {
    if (!AGG || state._aggFiltersDone) return;
    state._aggFiltersDone = true;
    var aggHoods = {};
    AGG.clusters.forEach(function (c) { aggHoods[c.hood] = (aggHoods[c.hood] || 0) + 1; });
    var afh = $('af-hood');
    if (afh) {
      Object.keys(aggHoods).sort(function (a, b) { return aggHoods[b] - aggHoods[a]; }).forEach(function (hName) {
        var o = document.createElement('option'); o.value = hName; o.textContent = hName + ' (' + fmt(aggHoods[hName]) + ')'; afh.appendChild(o);
      });
    }
    var tc = $('agg-tab-count'); if (tc) tc.textContent = fmt(AGG.clusters.length);
    var cn = $('cnt-agg'); if (cn) cn.textContent = fmt(AGG.clusters.length);
  }

  function filteredOpps() {
    if (!P || !P.attr) return [];
    var o = state.opps, a = P.attr;
    return CORE.topOpp.filter(function (i) {
      if (a.jv[i] < o.score) return false;
      if (o.area && a.area[i] < o.area) return false;
      if (o.hood && CORE.hoodDict[a.hood[i]] !== o.hood) return false;
      if (state.rmOnly && a.zg[i] > 1) return false;
      if (o.group === 'R' && a.zg[i] !== 0) return false;
      if (o.group === 'M' && a.zg[i] !== 1) return false;
      if (o.group === 'RM' && a.zg[i] > 1) return false;
      if (o.built && o.built !== 'all' && P.bs[i] !== builtFilterIndex(o.built)) return false;
      return true;
    });
  }
  function oppItemHtml(i, rank) {
    var a = P.attr, jv = a.jv[i], band = ZS.jvBand(jv);
    var rule = CORE.zoningRules[a.zc[i]];
    var hood = CORE.hoodDict[a.hood[i]];
    var selCls = state.sel && state.sel.type === 'parcel' && state.sel.id === i ? ' sel' : '';
    var fg = '#0b1220';
    return '<button type="button" class="opp-item' + selCls + '" data-i="' + i + '">' +
      '<span class="opp-rank">' + fmt(rank) + '</span>' +
      '<span class="opp-score" style="background:' + band.color + ';color:' + fg + '"><span dir="ltr">' + FMT.score(jv) + '<small>/۱۰۰</small></span></span>' +
      '<span class="opp-main"><span class="opp-code">' + parcelCode(i) + '</span>' +
      '<span class="opp-sub">' + bsChipHtml(i) + ' · ' + esc(hood) + ' · <bdi dir="ltr">' + esc(rule.code) + '</bdi></span></span>' +
      '<span class="opp-metrics"><b>' + FMT.areaTxt(a.area[i]) + '</b><span dir="ltr">' + fmt(a.width[i]) + '×' + fmt(a.depth[i]) + ' م</span></span></button>';
  }
  function setOppsTab(tab) {
    state.oppsTab = tab === 'agg' ? 'agg' : 'single';
    document.querySelectorAll('#opp-tabs .opp-tab').forEach(function (b) {
      var on = b.dataset.tab === state.oppsTab;
      b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('opps-single-filters').hidden = state.oppsTab !== 'single';
    $('agg-filters').hidden = state.oppsTab !== 'agg';
    $('opps-list').hidden = state.oppsTab !== 'single';
    $('agg-list').hidden = state.oppsTab !== 'agg';
    if (state.oppsTab === 'agg') { if (!state.layers.agg) setLayer('agg', true); renderAggs(); }
    else renderOpps();
  }
  function filteredAggs() {
    if (!AGG) return [];
    var o = state.agg;
    return AGG.clusters.filter(function (c) {
      if (o.hood && c.hood !== o.hood) return false;
      if (o.area && c.area < o.area) return false;
      if (o.owners === 2 && c.owners !== 2) return false;
      if (o.owners === 3 && c.owners > 3) return false;
      if (o.built && o.built !== 'all' && aggBuiltStatus(c).key !== o.built) return false;
      return true;
    });
  }
  function aggItemHtml(c, idx, rank) {
    var band = aggScoreBand(c.score);
    var selCls = state.sel && state.sel.type === 'aggregation' && state.sel.id === idx ? ' sel' : '';
    return '<button type="button" class="opp-item agg-item' + selCls + '" data-c="' + idx + '">' +
      '<span class="opp-rank">' + fmt(rank) + '</span>' +
      '<span class="opp-score" style="background:' + band.color + ';color:#0b1220"><span dir="ltr">' + FMT.score(c.score) + '<small>/۱۰۰</small></span></span>' +
      '<span class="opp-main"><span class="opp-code">' + esc(c.id) + ' · ' + esc(c.hood) + '</span>' +
      '<span class="opp-sub">' + aggChipHtml(c) + ' · ' + fmt(c.n) + ' پلاک · ' + fmt(c.owners) + ' مالک · <bdi dir="ltr">' + esc(c.zcode) + '</bdi> · جبهه ' + fmt(c.frontage) + ' م</span></span>' +
      '<span class="opp-metrics"><b>' + FMT.areaTxt(c.area) + '</b><span dir="ltr">JV ' + FMT.score(c.jv) + ' · ' + FMT.delta(c.uplift) + '</span></span></button>';
  }
  function renderAggs(keepScroll) {
    var listEl = $('agg-list'); if (!listEl) return;
    if (!AGG) { listEl.innerHTML = '<div class="opps-empty">در حال بارگذاری بسته‌های تجمیعی…</div>'; return; }
    var sc = keepScroll ? listEl.scrollTop : 0;
    var list = filteredAggs();
    state.agg.filtered = list;
    var cnt = $('agg-count');
    if (cnt) cnt.textContent = fmt(list.length) + ' بسته از ' + fmt(AGG.clusters.length) + ' بسته منتخب (از ' + fmt(AGG.meta.stats.candidateClusters) + ' ترکیب هندسی ممکن)';
    if (!list.length) {
      listEl.innerHTML = '<div class="opps-empty">با این فیلترها بسته‌ای یافت نشد.<br>حداقل مساحت یا تعداد مالک را تغییر دهید.</div>';
      return;
    }
    var lim = Math.min(list.length, state.agg.limit), h = '';
    for (var k = 0; k < lim; k++) {
      var c = list[k];
      h += aggItemHtml(c, AGG.clusters.indexOf(c), k + 1);
    }
    if (lim < list.length) h += '<button type="button" class="btn opp-more" id="agg-more">نمایش ' + fmt(Math.min(80, list.length - lim)) + ' بسته بعدی</button>';
    h += '<div class="opps-foot-note">هر بسته = ۲ تا ۴ پلاک مسکونی هم‌مرز (مرز مشترک ≥ ۴ متر) در یک محله با پهنه سازگار؛ مجموع ۱٬۰۰۰ تا ۵٬۲۰۰ م². «تعداد مالکان» حداقل تعداد پلاک/معامله با فرض یک مالک برای هر پلاک است. تشخیص هندسی مبتنی بر هم‌مرزی قطعات parcel1 — بدون اطلاع از وضعیت مالکیت/تفکیک واقعی.</div>';
    listEl.innerHTML = h;
    listEl.scrollTop = sc;
  }
  function renderOpps(keepScroll) {
    var listEl = $('opps-list');
    if (!P) { listEl.innerHTML = '<div class="opps-empty">در حال بارگذاری داده‌های قطعات…</div>'; return; }
    var sc = keepScroll ? listEl.scrollTop : 0;
    var list = filteredOpps();
    state.opps.filtered = list;
    $('opps-count').textContent = fmt(list.length) + ' فرصت از ' + fmt(CORE.topOpp.length) + ' قطعه منتخب (از ' + fmt(CORE.meta.counts.eligibleParcels) + ' قطعه مسکونی R/M)';
    if (!list.length) {
      listEl.innerHTML = '<div class="opps-empty">با این فیلترها فرصتی یافت نشد.<br>حداقل امتیاز یا حداقل مساحت را کاهش دهید.</div>';
      return;
    }
    var lim = Math.min(list.length, state.opps.limit);
    var h = '';
    for (var k = 0; k < lim; k++) h += oppItemHtml(list[k], k + 1);
    if (lim < list.length) h += '<button type="button" class="btn opp-more" id="opps-more">نمایش ' + fmt(Math.min(80, list.length - lim)) + ' مورد بعدی</button>';
    h += '<div class="opps-foot-note">امتیازها «برآورد تحلیلی» از داده‌های parcel1، zoning1400، buildings_1402 و فاصله معابر است — پیش از مذاکره، دستور نقشه شهرداری استعلام شود. محله‌های اقدسیه و ازگل در parcel1 قطعه ندارند.</div>';
    listEl.innerHTML = h;
    listEl.scrollTop = sc;
  }

  /* ------------------------------------------------------------------ *
   * 12) سبد بررسی و مقایسه
   * ------------------------------------------------------------------ */
  function loadShortlist() {
    try {
      var j = JSON.parse(localStorage.getItem('zd2_sl') || '{}');
      state.sl.parcels = (Array.isArray(j.parcels) ? j.parcels : []).filter(function (i) { return typeof i === 'number' && i >= 0 && i < P.n; });
      state.sl.aggs = (Array.isArray(j.aggs) ? j.aggs : []).filter(function (i) { return typeof i === 'number' && i >= 0; });
      state.sl.landmarks = (Array.isArray(j.landmarks) ? j.landmarks : []).filter(function (i) { return typeof i === 'number' && i >= 0 && i < CORE.landmarks.length; });
    } catch (e) { state.sl = { parcels: [], aggs: [], landmarks: [] }; }
    updateSlBadge();
  }
  function saveShortlist() { try { localStorage.setItem('zd2_sl', JSON.stringify(state.sl)); } catch (e) { } updateSlBadge(); }
  function slArr(type) {
    return type === 'parcel' ? state.sl.parcels : (type === 'aggregation' ? state.sl.aggs : state.sl.landmarks);
  }
  function updateSlBadge() {
    var n = state.sl.parcels.length + state.sl.aggs.length + state.sl.landmarks.length;
    ['shortlist-count', 'shortlist-count-m'].forEach(function (id) { var el = $(id); if (el) { el.textContent = fmt(n); el.hidden = n === 0; } });
  }
  function toggleStar(type, id) {
    var arr = slArr(type);
    var k = arr.indexOf(id);
    if (k >= 0) { arr.splice(k, 1); toast('از سبد بررسی حذف شد'); }
    else {
      arr.push(id);
      toast(type === 'parcel' ? 'قطعه به سبد بررسی اضافه شد' : (type === 'aggregation' ? 'بسته تجمیعی به سبد بررسی اضافه شد — در جدول «مقایسه کنار هم» قابل مقایسه است' : 'برج به سبد بررسی اضافه شد'));
    }
    saveShortlist();
    if (state.drawer === 'shortlist') renderShortlist();
    if (state.drawer === 'opps') { if (state.oppsTab === 'agg') renderAggs(true); else renderOpps(true); }
  }
  function shortlistParcelItem(i) {
    var a = P.attr, band = ZS.jvBand(a.jv[i]);
    return '<div class="sl-item" data-p="' + i + '">' +
      '<span class="opp-score" style="background:' + band.color + ';color:#0b1220">' + FMT.score(a.jv[i]) + '</span>' +
      '<span class="sl-item-main" data-act="view"><b dir="ltr">' + parcelCode(i) + '</b><span>' + esc(CORE.hoodDict[a.hood[i]]) + ' · ' + FMT.areaTxt(a.area[i]) + ' · ' + esc(CORE.zoningRules[a.zc[i]].code) + '</span></span>' +
      '<span class="sl-item-actions"><button type="button" class="btn sm" data-act="view">نمایش</button><button type="button" class="sl-x" data-act="rm" aria-label="حذف">×</button></span></div>';
  }
  function shortlistAggItem(ci) {
    var c = AGG.clusters[ci], band = aggScoreBand(c.score);
    return '<div class="sl-item" data-c="' + ci + '">' +
      '<span class="opp-score" style="background:' + band.color + ';color:#0b1220">' + FMT.score(c.score) + '</span>' +
      '<span class="sl-item-main" data-act="view"><b><span dir="ltr">' + esc(c.id) + '</span> · ' + esc(c.hood) + '</b><span>' + FMT.areaTxt(c.area) + ' · ' + fmt(c.n) + ' پلاک · ' + fmt(c.owners) + ' مالک · <bdi dir="ltr">' + esc(c.zcode) + '</bdi></span></span>' +
      '<span class="sl-item-actions"><button type="button" class="btn sm" data-act="view">نمایش</button><button type="button" class="sl-x" data-act="rm" aria-label="حذف">×</button></span></div>';
  }
  /* v5: آیتم یکپارچه برای جدول «مقایسه کنار هم» — قطعه یا بسته تجمیعی */
  function cmpItem(type, id) {
    if (type === 'parcel') {
      var a = P.attr, rule = CORE.zoningRules[a.zc[id]];
      var o = ZS.calcJV(defaultCalc(id));
      var de = parcelDealEase(id);
      return {
        type: 'parcel', id: id, code: parcelCode(id), hood: CORE.hoodDict[a.hood[id]] || '—', kindLabel: 'تک‌پلاک',
        area: a.area[id], frontage: a.width[id], zone: rule.code,
        jv: a.jv[id], built: ZS.BUILT_BANDS[P.bs[id]].tag + ' (' + FMT.pct(a.coverage[id]) + ')',
        owners: 1, gross: o.gross, ease: de.score, easeParts: de.parts, value: o.value, ownerValue: o.ownerValue
      };
    }
    var c = AGG.clusters[id], zrule = clusterDominantRule(c);
    var o2 = ZS.calcJV(defaultAggCalc(id));
    var de2 = aggDealEase(id), st = aggBuiltStatus(c);
    return {
      type: 'aggregation', id: id, code: c.id, hood: c.hood, kindLabel: 'بسته ' + fmt(c.n) + ' پلاکی',
      area: c.area, frontage: c.frontage, zone: c.zcode,
      jv: c.jv, built: st.text.split(' · ')[0],
      owners: c.owners, gross: o2.gross, ease: de2.score, easeParts: de2.parts, value: o2.value, ownerValue: o2.ownerValue
    };
  }
  function cmpHeaderCells(cols) {
    var h = '<th>مقایسه کنار هم</th>';
    cols.forEach(function (c) {
      var code = c.type === 'parcel' ? c.code : c.code;
      h += '<th><span class="cmp-code" dir="ltr">' + esc(code) + '</span><span class="cmp-kind">' + esc(c.kindLabel) + ' · ' + esc(c.hood) + '</span></th>';
    });
    return h;
  }
  function cmpRowsDef() {
    return [
      { l: 'مساحت (م²)', get: function (c) { return c.area; }, fmt: function (v) { return FMT.area(v); }, best: 'max' },
      { l: 'بر / جبهه خیابانی (م)', get: function (c) { return c.frontage; }, fmt: function (v) { return fmt(v); }, best: 'max' },
      { l: 'کد پهنه ۱۴۰۰', get: function (c) { return c.zone; }, raw: true },
      { l: 'امتیاز مشارکت', get: function (c) { return c.jv; }, fmt: function (v) { return FMT.score(v); }, best: 'max' },
      { l: 'وضعیت ساخت', get: function (c) { return c.built; }, raw: true },
      { l: 'تعداد مالک احتمالی', get: function (c) { return c.owners; }, fmt: function (v) { return fmt(v); }, best: 'min' },
      { l: 'زیربنای برآوردی (م²)*', get: function (c) { return c.gross; }, fmt: function (v) { return FMT.area(v); }, best: 'max' },
      { l: 'شاخص سهولت معامله', get: function (c) { return c.ease; }, fmt: function (v) { return FMT.score(v); }, best: 'max' }
    ];
  }
  function compareTable(items) {
    var cols = items.slice(0, 3).map(function (it) { return cmpItem(it.type, it.id); });
    var rows = cmpRowsDef();
    var h = '<div class="cmp-wrap"><table class="cmp-table"><thead><tr>' + cmpHeaderCells(cols) + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var vals = cols.map(function (c) { return r.get(c); });
      var bestIdx = [];
      if (r.best && !r.raw) {
        var bv = r.best === 'max' ? -1e18 : 1e18;
        vals.forEach(function (v) { if (r.best === 'max' ? v > bv : v < bv) bv = v; });
        vals.forEach(function (v, k) { if (Math.abs(v - bv) < 1e-9) bestIdx.push(k); });
        if (bestIdx.length === vals.length) bestIdx = []; // همه مساوی → بدون برنده
      }
      h += '<tr><td>' + r.l + '</td>';
      vals.forEach(function (v, k) {
        var isBest = bestIdx.indexOf(k) >= 0;
        h += '<td class="' + (isBest ? 'best' : '') + '">' + (isBest ? '<span class="win-star" title="برترین مقدار این ردیف">★</span>' : '') + (r.raw ? esc(v) : r.fmt(v)) + '</td>';
      });
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="cmp-legend">★ <b>هایلایت زمردی = برترین مقدار هر ردیف</b> (برای مساحت، جبهه، امتیاز مشارکت و زیربنا بیشترین؛ برای تعداد مالک و شاخص سهولت معامله بهترین = موانع کمتر). اگر همه مقادیر یک ردیف مساوی باشند برنده‌ای نشان داده نمی‌شود.<br>* زیربنای برآوردی = مساحت × سطح اشغال × طبقات پایه پهنه (فرض پیش‌فرض) — برآورد تحلیلی، نه مجوز ساخت.</div>';
    h += '<div class="cmp-ease-strip"><b>ضریب شاخص سهولت معامله:</b> ۰٫۳۵×سهولت مالکیت + ۰٫۲۰×دسترسی به معبر + ۰٫۲۰×نظم هندسه + ۰٫۲۵×سهولت تخریب/وضعیت ساخت<br>' +
      cols.map(function (c) {
        return '<span class="cmp-ease-item"><i></i><b dir="ltr">' + esc(c.code) + '</b> ' + fmt(c.ease, 1) +
          ' <span style="color:var(--faint)">(مالکیت ' + fmt(c.easeParts.own) + ' · دسترسی ' + fmt(c.easeParts.access) + ' · هندسه ' + fmt(c.easeParts.geom) + ' · تخریب ' + fmt(c.easeParts.built) + ')</span></span>';
      }).join('') + '</div>';
    if (items.length > cols.length) h += '<div class="of-hint" style="margin:-4px 2px 10px">حداکثر ۳ مورد هم‌زمان در جدول «مقایسه کنار هم» نشان داده می‌شود؛ ' + fmt(items.length - cols.length) + ' مورد دیگر در سبد باقی مانده است (برای مقایسه، مورد دیگری را از سبد حذف کنید).</div>';
    return h;
  }
  function renderShortlist() {
    var sl = state.sl, h = '';
    var aggItems = sl.aggs.filter(function (i) { return AGG && AGG.clusters[i]; });
    var cmpItems = [];
    sl.parcels.forEach(function (i) { cmpItems.push({ type: 'parcel', id: i }); });
    aggItems.forEach(function (i) { cmpItems.push({ type: 'aggregation', id: i }); });
    h += '<div class="sl-sec-title">قطعات منتخب <span>' + fmt(sl.parcels.length) + ' مورد</span></div>';
    if (!sl.parcels.length) h += '<div class="sl-empty">هنوز قطعه‌ای نشان نکرده‌اید.<br>در بازرس هر قطعه روی «☆ سبد بررسی» بزنید تا اینجا کنار هم مقایسه شوند.</div>';
    else h += sl.parcels.map(shortlistParcelItem).join('');
    h += '<div class="sl-sec-title" style="margin-top:10px">بسته‌های تجمیعی منتخب <span>' + fmt(aggItems.length) + ' مورد</span></div>';
    if (!aggItems.length) h += '<div class="sl-empty">بسته تجمیعی در سبد نیست.<br>در بازرس هر بسته (مثل AGG-001) روی «☆ سبد بررسی» بزنید تا کنار قطعات یا بسته‌های دیگر مقایسه شود.</div>';
    else h += aggItems.map(shortlistAggItem).join('');
    if (cmpItems.length >= 2) {
      h += '<div class="sl-sec-title" style="margin-top:12px">مقایسه کنار هم <span>' + fmt(Math.min(cmpItems.length, 3)) + ' مورد' + (cmpItems.length > 3 ? ' از ' + fmt(cmpItems.length) : '') + '</span></div>';
      h += compareTable(cmpItems);
    } else if (cmpItems.length === 1) {
      h += '<div class="of-hint" style="margin:2px 2px 10px">برای فعال‌شدن جدول «مقایسه کنار هم»، دست‌کم یک قطعه یا بسته تجمیعی دیگر به سبد اضافه کنید.</div>';
    }
    if (sl.parcels.length || aggItems.length) {
      h += '<div class="btn-row" style="margin-bottom:6px">' + (cmpItems.length >= 2 ? '<button type="button" class="btn sm" id="btn-copy-compare">کپی جدول مقایسه</button>' : '') +
        '<button type="button" class="btn sm ghost" id="btn-clear-sl">پاک‌کردن سبد</button></div>';
    }
    h += '<div class="sl-sec-title" style="margin-top:16px">برج‌های شاخص منتخب <span>' + fmt(sl.landmarks.length) + ' مورد</span></div>';
    if (!sl.landmarks.length) h += '<div class="sl-empty">برجی در سبد نیست. در بازرس هر برج شاخص روی «☆ سبد بررسی» بزنید.</div>';
    else {
      h += sl.landmarks.map(function (i) {
        var l = CORE.landmarks[i];
        return '<div class="sl-item" data-l="' + i + '">' +
          '<span class="opp-score" style="background:#f59e0b;color:#1c1300">' + (l.floorsN ? fmt(l.floorsN) : '—') + '</span>' +
          '<span class="sl-item-main" data-act="view"><b>' + esc(l.name) + '</b><span>' + esc(l.locality) + ' · ' + fmt(l.height) + ' متر (نمایشی)</span></span>' +
          '<span class="sl-item-actions"><button type="button" class="btn sm" data-act="view">نمایش</button><button type="button" class="sl-x" data-act="rm" aria-label="حذف">×</button></span></div>';
      }).join('');
    }
    $('shortlist-body').innerHTML = h;
    $('shortlist-body').onclick = function (e) {
      var act = e.target.closest('[data-act]'); if (!act) return;
      var item = act.closest('.sl-item'); if (!item) return;
      var p = item.dataset.p, l = item.dataset.l, c = item.dataset.c;
      if (act.dataset.act === 'view') {
        if (p != null) selectParcel(+p, { from: 'shortlist', fly: true });
        else if (c != null) selectAgg(+c, { from: 'shortlist', fly: true });
        else if (l != null) selectLandmark(+l, { from: 'shortlist', fly: true });
      } else if (act.dataset.act === 'rm') {
        if (p != null) { toggleStar('parcel', +p); }
        else if (c != null) { toggleStar('aggregation', +c); }
        else if (l != null) { toggleStar('landmark', +l); }
      }
    };
    var cc = $('btn-copy-compare');
    if (cc) cc.addEventListener('click', function () {
      var cols = cmpItems.slice(0, 3).map(function (it) { return cmpItem(it.type, it.id); });
      var lines = ['📊 مقایسه کنار هم — زیلو ۳ بعدی منطقه ۱'];
      cols.forEach(function (c, k) {
        lines.push((k + 1) + ') ' + (c.type === 'parcel' ? 'پلاک ' + c.code : 'بسته ' + c.code) + ' | ' + c.hood + ' | پهنه ' + c.zone + ' | مساحت ' + FMT.area(c.area) + ' م² | بر/جبهه ' + fmt(c.frontage) + ' م');
        lines.push('   امتیاز مشارکت ' + FMT.score(c.jv) + ' | وضعیت ساخت ' + c.built + ' | تعداد مالک احتمالی ' + fmt(c.owners) + ' | زیربنای برآوردی ' + FMT.area(c.gross) + ' م²');
        lines.push('   شاخص سهولت معامله ' + fmt(c.ease, 1) + ' (مالکیت ' + fmt(c.easeParts.own) + ' · دسترسی ' + fmt(c.easeParts.access) + ' · هندسه ' + fmt(c.easeParts.geom) + ' · تخریب ' + fmt(c.easeParts.built) + ') | ارزش فروش برآوردی ' + fmtMoney(c.value) + ' | سهم مالک ۶۰٪ ' + fmtMoney(c.ownerValue));
      });
      lines.push('⚠️ برآورد تحلیلی — شاخص سهولت معامله = ۰٫۳۵×مالکیت + ۰٫۲۰×دسترسی + ۰٫۲۰×هندسه + ۰٫۲۵×تخریب؛ نیازمند تأیید دستور نقشه شهرداری تهران و استعلام ثبتی.');
      copyText(lines.join('\n')).then(function (ok) { toast(ok ? 'جدول مقایسه کپی شد' : 'کپی ناموفق بود'); });
    });
    var cl = $('btn-clear-sl');
    if (cl) cl.addEventListener('click', function () { state.sl = { parcels: [], aggs: [], landmarks: [] }; saveShortlist(); renderShortlist(); toast('سبد بررسی پاک شد'); });
  }

  /* ------------------------------------------------------------------ *
   * 13) جستجو
   * ------------------------------------------------------------------ */
  var SEARCH = { items: [] };
  function buildSearch() {
    var items = [];
    CORE.communities.features.forEach(function (f, ci) {
      var p = f.properties;
      items.push({ t: 'comm', title: p.name, sub: 'محله · ' + fmt(p.parcels_n) + ' قطعه · ' + fmt(p.area_ha, 1) + ' هکتار', key: norm(p.name + ' ' + (p.name_en || '')), lat: +p.lat, lon: +p.lon, ref: ci });
    });
    CORE.landmarks.forEach(function (l, i) {
      items.push({ t: 'landmark', title: l.name, sub: 'برج شاخص · ' + l.locality + (l.floorsN ? ' · ' + fmt(l.floorsN) + ' طبقه' : ''), key: norm(l.name + ' ' + l.latin + ' ' + l.locality), lat: l.lat, lon: l.lon, ref: i });
    });
    CORE.roadIndex.forEach(function (r, ri) {
      items.push({ t: 'road', title: r[0], sub: 'معبر · ' + (r[5] || 'منطقه ۱'), key: norm(r[0]), lat: r[1], lon: r[2], ref: ri });
    });
    CORE.bldIndex.forEach(function (b) {
      items.push({ t: 'bld', title: b[0], sub: 'ساختمان · ' + (b[4] || ''), key: norm(b[0]), lat: b[1], lon: b[2], ref: b[6] });
    });
    SEARCH.items = items;
  }
  function searchAll(q) {
    var nq = norm(q);
    var res = [];
    if (!nq) return res;
    // کد پلاک (۱۱ رقمی)، کد بلوک (۸ رقمی)، شناسه
    var qd = toAsciiDigits(q).replace(/[^\d]/g, '');
    if (qd.length >= 4) {
      if (qd.length === 11 && P.byLp.has(qd)) {
        var i0 = P.byLp.get(qd);
        res.push({ t: 'parcel', title: parcelCode(i0), sub: 'قطعه · ' + CORE.hoodDict[P.attr.hood[i0]] + ' · ' + FMT.areaTxt(P.attr.area[i0]) + ' · امتیاز ' + FMT.score(P.attr.jv[i0]), lat: P.cy[i0], lon: P.cx[i0], ref: i0 });
      } else {
        var n = 0;
        for (var i = 0; i < P.n && n < 6; i++) {
          if (P.lpCodes[i].indexOf(qd) === 0 || (qd.length <= 8 && P.bdCodes[i].indexOf(qd) === 0)) {
            res.push({ t: 'parcel', title: parcelCode(i), sub: 'قطعه · ' + CORE.hoodDict[P.attr.hood[i]] + ' · ' + FMT.areaTxt(P.attr.area[i]) + ' · امتیاز ' + FMT.score(P.attr.jv[i]), lat: P.cy[i], lon: P.cx[i], ref: i });
            n++;
          }
        }
        if (!res.length && qd.length >= 5 && P.idMap.has(+qd)) {
          var ii = P.idMap.get(+qd);
          res.push({ t: 'parcel', title: parcelCode(ii), sub: 'قطعه (شناسه ' + qd + ') · ' + CORE.hoodDict[P.attr.hood[ii]], lat: P.cy[ii], lon: P.cx[ii], ref: ii });
        }
      }
    }
    var scored = [];
    for (var k = 0; k < SEARCH.items.length; k++) {
      var it = SEARCH.items[k];
      if (!it.key) continue;
      var pos = it.key.indexOf(nq);
      if (pos < 0) continue;
      var sc = pos === 0 ? 0 : 1;
      if (it.key === nq) sc = -2;
      else if (it.title && norm(it.title) === nq) sc = -1;
      scored.push([sc, k, it]);
    }
    scored.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    for (var s = 0; s < scored.length && res.length < 14; s++) res.push(scored[s][2]);
    return res.slice(0, 14);
  }
  function renderSearch() {
    var q = $('search-input').value;
    var box = $('search-results');
    var res = searchAll(q);
    state.search.results = res; state.search.active = -1;
    if (!q.trim()) { box.hidden = true; $('search-input').setAttribute('aria-expanded', 'false'); return; }
    var ico = { parcel: 'پلاک', comm: 'محله', landmark: 'برج', road: 'معبر', bld: 'بنا' };
    if (!res.length) box.innerHTML = '<div class="sr-empty">نتیجه‌ای یافت نشد — نام محله، برج، خیابان یا کد ۱۱ رقمی پلاک را امتحان کنید.</div>';
    else box.innerHTML = res.map(function (r, k) {
      return '<button type="button" class="sr-item" data-k="' + k + '"><span class="sr-ico t-' + r.t + '">' + ico[r.t] + '</span>' +
        '<span class="sr-main"><span class="sr-title">' + esc(r.title) + '</span><span class="sr-sub">' + esc(r.sub) + '</span></span></button>';
    }).join('');
    box.hidden = false;
    $('search-input').setAttribute('aria-expanded', 'true');
  }
  function pickSearchResult(k) {
    var r = state.search.results[k];
    if (!r) return;
    $('search-results').hidden = true;
    $('search-input').value = r.t === 'parcel' ? r.title : r.title;
    $('search-input').blur();
    if (r.t === 'parcel') selectParcel(r.ref, { fly: true });
    else if (r.t === 'comm') selectCommunity(r.ref, { fly: true });
    else if (r.t === 'landmark') selectLandmark(r.ref, { fly: true });
    else if (r.t === 'bld') selectBuilding(r.ref, { fly: true });
    else if (r.t === 'road') {
      map.flyTo({ center: [r.lon, r.lat], zoom: Math.max(15.2, Math.min(map.getZoom(), 15.8)), pitch: 42, bearing: map.getBearing(), padding: viewPadding(), speed: 0.9, essential: true });
      toast('معبر: ' + r.title);
    }
  }
  function initSearchEvents() {
    var inp = $('search-input'), box = $('search-results');
    inp.addEventListener('input', debounce(function () { renderSearch(); }, 90));
    inp.addEventListener('focus', function () { if (inp.value.trim()) renderSearch(); });
    inp.addEventListener('keydown', function (e) {
      var res = state.search.results;
      if (e.key === 'ArrowDown' && res.length) { e.preventDefault(); state.search.active = (state.search.active + 1) % res.length; highlightSearch(); }
      else if (e.key === 'ArrowUp' && res.length) { e.preventDefault(); state.search.active = (state.search.active - 1 + res.length) % res.length; highlightSearch(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (state.search.active >= 0) pickSearchResult(state.search.active); else if (res.length) pickSearchResult(0); }
      else if (e.key === 'Escape') { box.hidden = true; inp.blur(); }
    });
    box.addEventListener('mousedown', function (e) {
      var it = e.target.closest('.sr-item'); if (!it) return;
      e.preventDefault();
      pickSearchResult(+it.dataset.k);
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.search-wrap')) box.hidden = true;
    });
  }
  function highlightSearch() {
    var items = $('search-results').querySelectorAll('.sr-item');
    items.forEach(function (el, k) { el.classList.toggle('sr-active', k === state.search.active); });
    if (state.search.active >= 0 && items[state.search.active]) items[state.search.active].scrollIntoView({ block: 'nearest' });
  }

  /* ------------------------------------------------------------------ *
   * 14) راهنمای شناور (Hover)
   * ------------------------------------------------------------------ */
  function queryTop(pt) {
    var z = map.getZoom();
    if (state.layers.agg && AGG && map.getLayer('agg-hit') && z >= 13.0) {
      var fa = map.queryRenderedFeatures(pt, { layers: ['agg-hit'] });
      if (fa.length) return { type: 'aggregation', id: fa[0].id };
    }
    if (state.layers.towers) {
      var f = map.queryRenderedFeatures(pt, { layers: ['towers-3d'] });
      if (f.length) return { type: 'landmark', id: f[0].id };
    }
    if (state.layers.buildings && B && state.tilesReady.buildings && z >= 12.6) {
      var fb = map.queryRenderedFeatures(pt, { layers: ['buildings-3d'] });
      if (fb.length) return { type: 'building', id: fb[0].id };
    }
    if (state.layers.parcels && P && z >= 12.6) {
      var fp = map.queryRenderedFeatures(pt, { layers: ['parcels-fill'] });
      if (fp.length) {
        if (state.builtFilter !== 'all' || state.rmOnly) {
          var bidx = builtFilterIndex(state.builtFilter);
          fp = fp.filter(function (f) {
            if (bidx >= 0 && P.bs[f.id] !== bidx) return false;
            if (state.rmOnly && P.attr.zg[f.id] > 1) return false;
            return true;
          });
        }
        if (fp.length) return { type: 'parcel', id: fp[0].id };
      }
    }
    if (state.layers.zoning && ZONING) {
      var fz = map.queryRenderedFeatures(pt, { layers: ['zoning-fill'] });
      if (fz.length) return { type: 'zoning', id: fz[0].id };
    }
    return null;
  }
  function hoverSource(type) {
    return type === 'parcel' ? 'parcels' : (type === 'landmark' ? 'towers' : (type === 'building' ? 'buildings' : (type === 'zoning' ? 'zoning' : (type === 'community' ? 'communities' : null))));
  }
  function clearHover() {
    if (state.hover) {
      setFS(state.hover.type, state.hover.id, { hover: false });
      state.hover = null;
    }
    var tip = $('tip'); if (tip) tip.hidden = true;
    try { map.getCanvas().style.cursor = ''; } catch (e) { }
  }
  function setHoverState(type, id) {
    if (state.hover && (state.hover.type !== type || state.hover.id !== id)) {
      setFS(state.hover.type, state.hover.id, { hover: false });
    }
    state.hover = { type: type, id: id };
    setFS(type, id, { hover: true });
  }
  function tooltipHtml(type, id) {
    var a = P.attr;
    if (type === 'parcel') {
      var jv = a.jv[id], band = ZS.jvBand(jv), rule = CORE.zoningRules[a.zc[id]];
      return '<div class="tip-head"><span class="tip-score" style="background:' + band.color + ';color:#0b1220">' + FMT.score(jv) + ' / ۱۰۰</span>' +
        '<span class="tip-title" dir="ltr">' + parcelCode(id) + '</span></div>' +
        '<div class="tip-sub">کد پلاک GIS (parcel1) · ' + esc(CORE.hoodDict[a.hood[id]]) + ' · پهنه ' + esc(rule.code) + ' · ' + FMT.areaTxt(a.area[id]) + '</div>' +
        '<div class="tip-bs">' + bsChipHtml(id) + '</div>' +
        '<div class="tip-sub">پوشش ' + FMT.pct(a.coverage[id]) + ' · بر×عمق <span dir="ltr">' + fmt(a.width[id]) + '×' + fmt(a.depth[id]) + '</span> م · معبر ' + fmt(a.roadDist[id]) + ' م</div>' +
        '<div class="tip-bar"><i style="width:' + jv + '%"></i></div>';
    }
    if (type === 'aggregation') {
      var c = AGG.clusters[id]; if (!c) return '';
      return '<div class="tip-head"><span class="tip-score" style="background:#fbbf24;color:#1c1300">' + FMT.score(c.score) + ' / ۱۰۰</span>' +
        '<span class="tip-title">بسته ' + esc(c.id) + '</span></div>' +
        '<div class="tip-sub">' + esc(c.hood) + ' · ' + fmt(c.n) + ' پلاک · ' + FMT.areaTxt(c.area) + ' · ' + fmt(c.owners) + ' مالک</div>' +
        '<div class="tip-bs">' + aggChipHtml(c) + '</div>' +
        '<div class="tip-sub">امتیاز مشارکت ترکیبی ' + FMT.score(c.jv) + ' · جبهه ' + fmt(c.frontage) + ' م</div>' +
        '<div class="tip-bar"><i style="width:' + c.score + '%"></i></div>';
    }
    if (type === 'landmark') {
      var l = CORE.landmarks[id];
      return '<div class="tip-head"><span class="tip-score">' + (l.floorsN ? fmt(l.floorsN) + ' طبقه' : 'برج شاخص') + '</span><span class="tip-title">' + esc(l.name) + '</span></div>' +
        '<div class="tip-sub">' + esc(l.locality) + ' · ' + STATUS_LABEL[l.statusCat] + ' · ارتفاع نمایشی ' + fmt(l.height) + ' م</div>';
    }
    if (type === 'building') {
      var ba = B.attr, nm = (RAW.buildings.nameDict[ba.name[id]] || '').trim();
      return '<div class="tip-head"><span class="tip-title">' + esc(nm || buildingTypeLabel(RAW.buildings.typeDict[ba.type[id]])) + '</span></div>' +
        '<div class="tip-sub">' + esc(RAW.buildings.hoodDict[ba.hood[id]] || '') + ' · مساحت اشغال بنا ' + FMT.areaTxt(ba.area[id]) + '</div>' +
        '<div class="tip-sub">ارتفاع تخمینی ' + fmt(ba.height[id]) + ' م · ' + fmt(ba.floors[id]) + ' طبقه (نمایشی)</div>';
    }
    if (type === 'zoning') {
      var zp = ZONING.features[id].properties;
      return '<div class="tip-head"><span class="tip-score" style="background:' + state.zcColors[zp.zc] + ';color:#fff">' + esc(zp.code) + '</span><span class="tip-title">' + esc(zp.desc) + '</span></div>' +
        '<div class="tip-sub">' + esc(zp.main) + ' · ' + fmt(zp.ah, 1) + ' هکتار</div>';
    }
    return '';
  }
  function positionTip(pt) {
    var tip = $('tip');
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var x = pt.x + 18, y = pt.y + 18;
    if (x + w > window.innerWidth - 8) x = pt.x - w - 14;
    if (y + h > window.innerHeight - 8) y = pt.y - h - 14;
    tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px';
  }
  function processHover() {
    state.hoverRaf = 0;
    var pt = state.lastPoint;
    if (!pt || !state.ready) return;
    var hit = queryTop(pt);
    var tip = $('tip');
    if (!hit) { clearHover(); return; }
    setHoverState(hit.type, hit.id);
    tip.innerHTML = tooltipHtml(hit.type, hit.id);
    tip.hidden = false;
    positionTip(pt);
    try { map.getCanvas().style.cursor = 'pointer'; } catch (e) { }
  }
  function initMapEvents() {
    map.on('mousemove', function (e) {
      state.lastPoint = e.point;
      if (!state.hoverRaf) state.hoverRaf = requestAnimationFrame(processHover);
    });
    map.getCanvas().addEventListener('mouseleave', function () { state.lastPoint = null; clearHover(); });
    map.on('click', function (e) {
      var hit = queryTop(e.point);
      if (!hit) return;
      if (hit.type === 'aggregation') selectAgg(hit.id, { fly: false });
      else if (hit.type === 'landmark') selectLandmark(hit.id, { fly: false });
      else if (hit.type === 'building') {
        // v6.1: پلاک زیر همان نقطه کلیک (پیش از هر تطبیق تقریبی) — برای پنل ساختمان خاکستری
        var cpu = null;
        try {
          if (map.getLayer('parcels-fill')) {
            var fps = map.queryRenderedFeatures(e.point, { layers: ['parcels-fill'] });
            if (fps && fps.length && fps[0].id != null) cpu = fps[0].id;
          }
        } catch (err) { }
        selectBuilding(hit.id, { fly: false, parcel: cpu });
      }
      else if (hit.type === 'parcel') selectParcel(hit.id, { fly: false });
      else if (hit.type === 'zoning') selectZoning(hit.id, { fly: false });
    });
    map.on('move', updateCompass);
    map.on('zoom', onZoomUi);
    map.on('zoomend', function () { onZoomUi(); scheduleLabelLayout(); v51ScheduleOverlay(); });
    map.on('moveend', function () { scheduleLabelLayout(); });
    map.on('idle', function () { scheduleLabelLayout(); tryUpgradeSimPolygon(); v51UpgradeSelOverlay(); v51ScheduleOverlay(); });
    map.on('click', function (e) { if (state.drawer === 'opps') renderOpps(true); });
  }
  var lastZoomClass = '';
  function onZoomUi() {
    if (!map) return;
    var z = map.getZoom();
    v51OnView(z);
    var cls = (z >= 13.2 ? 'L' : '') + (z >= 15.0 ? 'A' : '') + (z >= 13.4 ? 'R' : '');
    if (cls === lastZoomClass) return;
    lastZoomClass = cls;
    document.body.classList.toggle('lm-labels', z >= 13.4);
    document.body.classList.toggle('lm-labels-all', z >= 16.2);
    document.body.classList.toggle('road-labels', z >= 13.6);
  }

  /* ------------------------------------------------------------------ *
   * 15) نشانگرهای DOM (برج‌ها، محله‌ها، معابر)
   * ------------------------------------------------------------------ */
  function addDomMarkers() {
    // برج‌های شاخص
    var hs = CORE.landmarks.map(function (l) { return l.height; }).sort(function (a, b) { return a - b; });
    var medH = hs[Math.floor(hs.length / 2)];
    CORE.landmarks.forEach(function (l, i) {
      var el = document.createElement('div');
      el.className = 'lm-marker' + (l.accuracy !== 'exact' ? ' approx' : '') + (l.statusCat === 'building' ? ' building' : '') + (l.height < medH ? ' minor' : '');
      el.innerHTML = '<span class="lm-label">' + esc(l.name) + '</span><span class="lm-dot"></span>';
      el.addEventListener('click', function (ev) { ev.stopPropagation(); selectLandmark(i, { fly: true }); });
      new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([l.lon, l.lat]).addTo(map);
      state.lmMarkers[i] = el;
    });
    // برچسب محله‌ها
    CORE.communities.features.forEach(function (f, ci) {
      var p = f.properties;
      var lat = +p.lat, lon = +p.lon;
      if (isNaN(lat) || isNaN(lon)) { var c = bboxCenterGeom(f.geometry); lat = c[0]; lon = c[1]; }
      var el = document.createElement('div');
      el.className = 'comm-label';
      el.textContent = p.name;
      el.title = 'محله ' + p.name;
      var mTier = CORE.marketTier[p.name] == null ? 60 : CORE.marketTier[p.name];
      el.dataset.prio = String(Math.min(420, Math.round(mTier * 1.6 + (+p.parcels_n || 0) / 60 + (+p.area_ha || 0) / 12)));
      el.addEventListener('click', function (ev) { ev.stopPropagation(); selectCommunity(ci, { fly: true }); });
      new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([lon, lat]).addTo(map);
    });
    // v5.1: برچسب معابر (کلاس ۰ تا ۶ از roads_1402) به موتور برچسب DOM بخش ۱۷.۹ منتقل شد
    // تا نام خیابان‌ها و کوچه‌ها در زوم نزدیک با شکل‌دهی صحیح فارسی و مدیریت تداخل نمایش داده شود.
    scheduleLabelLayout();
  }

  /* ------------------------------------------------------------------ *
   * 16) مودال روش‌شناسی
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ *
   * v6.2 — جدول و متن مرجع قیمت نوساز ۱۵۰م+ (دی ۱۴۰۵) برای داشبورد و روش‌شناسی
   * ------------------------------------------------------------------ */
  function mpInfoHtml() {
    var ix = mpIndex(); if (!ix) return '';
    var d = ix.data;
    function row(e) {
      var diff = e.mean - e.median, dp = e.median ? diff / e.median * 100 : 0;
      var gisTxt = (e.gis && e.gis.length) ? e.gis.join('، ') : ('زیرمحور/هم‌جوار ' + ((e.hosts || []).join('، ') || '—'));
      return '<tr><td><b>' + esc(e.name) + '</b></td><td>' + esc(e.side) + '</td>' +
        '<td class="num">' + fmt(e.median) + '</td><td class="num">' + fmt(e.mean) + '</td>' +
        '<td class="num">' + FMT.count(e.count) + '</td>' +
        '<td class="num">' + FMT.delta(diff) + ' (' + FMT.delta(dp, '٪') + ')</td>' +
        '<td>' + esc(e.note || '—') + '</td><td>' + esc(gisTxt) + '</td></tr>';
    }
    var h = '<h3>۳‑الف) مرجع قیمت نوساز ۱۵۰متر+ — فهرست کاربر (دی ۱۴۰۵)</h3>' +
      '<div class="w-disclaimer"><b>مرجع قیمت نوساز ۱۵۰متر+ · فهرست کاربر (دی ۱۴۰۵) — میانه پیشنهادی، نه قیمت قطعی معامله</b></div>' +
      '<p><b>معیار فهرست:</b> ' + esc(d.criteria) + ' · <b>واحد:</b> ' + esc(d.unitLong) + ' (' + esc(d.unit) + '). «میانه» به‌عنوان آماره پیش‌فرض ماشین‌حساب و کارت ارائه استفاده می‌شود؛ «میانگین» فقط وقتی جای آن را می‌گیرد که کاربر کلید «میانه / میانگین» را عوض کند. این اعداد «مرجع قیمتی» برای برآورد اولیه‌اند، نه قیمت قطعی معامله.</p>' +
      '<div class="table-wrap"><table class="zrule-table mp-info-table"><thead><tr><th>محله</th><th>سمت</th><th>میانه</th><th>میانگین</th><th>تعداد آگهی</th><th>اختلاف میانگین/میانه</th><th>یادداشت نمونه</th><th>اتصال به لایه GIS</th></tr></thead><tbody>' +
      d.entries.map(row).join('') + '</tbody></table></div>' +
      '<ul>' +
      '<li><b>اتصال محله‌های اصلی:</b> الهیه، زعفرانیه، ولنجک، نیاوران، قیطریه، دارآباد و فرمانیه مستقیماً به پلیگون رسمی communities.shp وصل‌اند (فرمانیه ↔ «دیباجی - فرمانیه»). «اقدسیه» و «ازگل» در parcel1 قطعه ندارند و فقط در مرز محله دیده می‌شوند.</li>' +
      '<li><b>زیرمحورها (چیپ انتخابی، بدون جایگزینی خودکار):</b> فرشته (روی الهیه)، اندرزگو (روی قیطریه، دزاشیب - حکمت، چیذر)، بلوار ارتش (روی ازگل، سوهانک، اقدسیه) و کامرانیه (روی فرمانیه/نیاوران) پلیگون رسمی GIS ندارند؛ بنابراین هرگز مرجع محله را خودکار عوض نمی‌کنند و فقط به‌عنوان چیپ زیرمحور در ماشین‌حساب قابل انتخاب‌اند.</li>' +
      '<li><b>محله‌های ثبت‌نشده:</b> برای سایر محله‌های منطقه ۱ (مانند محمودیه، باغ فردوس، تجریش، جماران، کاشانک، اوین، درکه، دربند، گلابدره، امامزاده قاسم، شهرک محلاتی، شهرک غرب، شهرک نفت (گلها)، دزاشیب - حکمت، چیذر، سوهانک و ازگل) هیچ عددی ساخته یا حدس زده نمی‌شود؛ lookup مقدار null برمی‌گرداند و ماشین‌حساب نشان «مرجع دی ۱۴۰۵ برای این محله ثبت نشده — نرخ دستی/فرضی» را با اسلایدر قابل تنظیم نشان می‌دهد.</li>' +
      '<li><b>بازه اسلایدر قیمت:</b> ' + fmt(PRICE_MIN) + ' تا ' + fmt(PRICE_MAX) + ' میلیون تومان بر مترمربع (گام ' + fmt(PRICE_STEP) + ') — همه ۱۲ میانگین و میانه (بیشینه میانگین ۱٬۷۴۱ زعفرانیه) با فاصله درون اسلایدر جا می‌شوند.</li></ul>';
    return h;
  }
  function mpDashHtml() {
    var ix = mpIndex(); if (!ix) return '';
    var d = ix.data;
    var h = '<div class="mp-block" id="mp-block">' +
      '<div class="mp-block-head"><h3>قیمت روز نوساز ۱۵۰م+ (دی ۱۴۰۵) — شرق و غرب</h3>' +
      '<span class="mp-block-sub">فهرست کاربر · واحد: میلیون تومان بر مترمربع (م/م²) · فیلتر: نوساز، ۱۵۰ متر به بالا · «میانه» آماره پیشنهادی (نه قیمت قطعی معامله)</span></div>' +
      '<div class="mp-tbl-wrap"><table class="mp-table"><thead><tr>' +
      '<th>محله</th><th>میانه (م/م²)</th><th>میانگین (م/م²)</th><th>اختلاف میانگین/میانه</th><th>تعداد آگهی</th><th>یادداشت نمونه</th></tr></thead><tbody>';
    ['شرق', 'غرب'].forEach(function (side) {
      h += '<tr class="mp-group-row"><td colspan="6">' + (side === 'شرق' ? 'شرق منطقه یک' : 'غرب منطقه یک') + '</td></tr>';
      d.entries.filter(function (e) { return e.side === side; }).forEach(function (e) {
        var diff = e.mean - e.median, dp = e.median ? diff / e.median * 100 : 0;
        var mapTxt = (e.gis && e.gis.length) ? ('GIS: ' + e.gis.join('، ')) : (e.name === 'کامرانیه' ? 'زیرمحور هم‌جوار فرمانیه/نیاوران' : ('زیرمحور ' + (e.hosts || []).join('، ')));
        h += '<tr data-mp="' + e.key + '" data-median="' + e.median + '" data-mean="' + e.mean + '" data-count="' + e.count + '">' +
          '<td class="mp-name-cell" data-label="محله"><b>' + esc(e.name) + '</b><small>' + esc(mapTxt) + '</small></td>' +
          '<td class="num mp-med" data-label="میانه (م/م²)"><b>' + fmt(e.median) + '</b></td>' +
          '<td class="num mp-mean" data-label="میانگین (م/م²)">' + fmt(e.mean) + '</td>' +
          '<td class="num" data-label="اختلاف میانگین/میانه">' + FMT.delta(diff) + ' <small>' + FMT.delta(dp, '٪') + '</small></td>' +
          '<td class="num mp-cnt" data-label="تعداد آگهی">' + FMT.count(e.count) + '</td>' +
          '<td class="mp-note-cell" data-label="یادداشت نمونه">' + esc(e.noteShort || e.note || '—') + '</td></tr>';
      });
    });
    h += '</tbody></table></div>' +
      '<div class="mp-block-foot">' + esc(d.source) + ' · فیلتر: ' + esc(d.criteria) + '. برای محله‌های بیرون از این فهرست ۱۲تایی مرجعی ثبت نشده و ماشین‌حساب «نرخ دستی/فرضی» نشان می‌دهد. اتصال GIS: فرمانیه ↔ «دیباجی - فرمانیه»؛ فرشته، اندرزگو، بلوار ارتش و کامرانیه پلیگون رسمی ندارند و فقط چیپ زیرمحور/هم‌جوار در ماشین‌حساب‌اند.</div></div>';
    return h;
  }
  function renderInfo() {
    var m = CORE.meta, c = m.counts;
    var bc = (P && P.builtCounts) ? P.builtCounts : [null, null, null, null];
    var h = '';
    h += '<div class="w-disclaimer"><b>خلاصه:</b> «زیلو ۳ بعدی» یک ابزار تحلیل اولیه و پیش‌غربالگری (Screening) برای فرصت‌های مشارکت در ساخت در منطقه ۱ تهران است. هیچ‌یک از ارقام ارتفاع ساختمان‌ها، قواعد پهنه، یا خروجی ماشین‌حساب، مجوز یا سند رسمی نیستند و باید با «دستور نقشه» شهرداری تهران و استعلام مالیاتی/بازار تعدیل شوند.</div>';
    h += '<h3>۱) داده‌های به‌کاررفته (همه محلی — بدون ارسال به سرور)</h3><ul>' +
      '<li><b>parcel1.geojson</b> — ' + fmt(c.parcels) + ' قطعه (لایه قطعات طرح تفصیلی)؛ ' + fmt(m.parcelAreaHa) + ' هکتار. <b>اقدسیه و ازگل در این لایه قطعه‌ای ندارند.</b></li>' +
      '<li><b>zoning1400.geojson</b> — ' + fmt(c.zoning) + ' ناحیه پهنه‌بندی (۳۴ کد در ۴ گروه R/M/S/G).</li>' +
      '<li><b>buildings_1402.geojson</b> — ' + fmt(c.buildings) + ' اثر بنا (بدون فیلد ارتفاع/طبقات).</li>' +
      '<li><b>roads_1402.geojson</b> — ' + fmt(c.roads) + ' قطعه معبر (برای دسترسی و برچسب معابر).</li>' +
      '<li><b>parks_metro_historic.geojson</b> — ' + fmt(c.parks) + ' عارضه پارک/مترو/میراث.</li>' +
      '<li><b>پروفایل ۲۲۴ برج شاخص</b> (منابع عمومی وب + OSM + بانک‌های املاک) — طبقات و ارتفاع از روی متن پروفایل استخراج شده است.</li></ul>';
    h += '<h3>۲) امتیاز مشارکت (JV Score 0–100)</h3><p>ترکیب وزن‌دار ۶ زیرشاخه که هرکدام به ۰ تا ۱۰۰ نرمال شده‌اند:</p><ul>' +
      ZS.JV_WEIGHTS.map(function (w) {
        return '<li><b>' + w.label + ' — وزن ' + fmt(w.weight) + '٪</b>: ' + w.desc + '</li>';
      }).join('') +
      '</ul><p>سپس ضریب کاربری (مسکونی ۱٫۰؛ تجاری/اداری ۰٫۹؛ سایر ۰٫۷۲؛ کاربری‌های عمومی ۰٫۵۵؛ فضای سبز/تاسیسات ۰٫۳۰) اعمال می‌شود. پهنه‌های G سقف ۱۲، خارج از محدوده رسمی سقف ۲۲ و کاربری‌های غیرسودساز سقف ۴۲ می‌گیرند. قطعه‌ای «واجد شرایط برترین فرصت» است که کاربری مسکونی/تجاری/اداری، پهنه R یا M، مساحت ۳۰۰ تا ۹٬۰۰۰ م² و امتیاز ≥ ۵۰ داشته باشد؛ ۵۰۰ قطعه برتر در فهرست «فرصت‌ها» قرار گرفته‌اند.</p>';
    var ast = (typeof AGG !== 'undefined' && AGG && AGG.meta) ? AGG.meta.stats : null;
    h += '<h3>۲‑الف) نسخه ۳ — بسته‌های تجمیعی (کشف هندسی هم‌مرزی)</h3>' +
      '<p><b>روش:</b> موتور تجمیع روی ' + (ast ? fmt(ast.candidateParcels) : '۲۱٬۲۷۵') + ' قطعه مسکونی نامزد (کاربری مسکونی، پهنه R/M، داخل محدوده رسمی، هر قطعه ۱۳۰ تا ۹۵۰ م²) گراف هم‌مرزی ساخت. دو قطعه فقط وقتی «هم‌مرز» شمرده می‌شوند که طول مرز مشترک آن‌ها <b>≥ ۴ متر</b> باشد؛ تماس گوشه‌ای رد می‌شود (' + (ast ? fmt(427) : '۴۲۷') + ' جفت گوشه‌ای/کوتاه حذف شد). سپس همه خوشه‌های متصل ۲ تا ۴ قطعه‌ای در یک محله با پهنه سازگار و مساحت مجموع ۱٬۰۰۰ تا ۵٬۲۰۰ م² شمارش شدند (' + (ast ? fmt(ast.candidateClusters) : '۱۴٬۲۴۷') + ' خوشه).</p>' +
      '<p><b>امتیاز جذابیت تجمیع (۰–۱۰۰):</b> ۴۵٪ امتیاز مشارکت ترکیبی قطعه یکپارچه (همان فرمول JV) + ۲۰٪ امتیاز بازه بهینه مساحت (اوج ۲٬۰۰۰–۳٬۵۰۰ م²) + ۱۵٪ سهولت مالکیت (۲ مالک ۱۰۰، ۳ مالک ۷۲، ۴ مالک ۵۰) + ۸٪ نظم هندسی اتحاد + ۸٪ پتانسیل تخریب + ۴٪ بازار محله. «ارتقای مقیاس» = اختلاف امتیاز مشارکت قطعه یکپارچه با میانگین وزنی امتیاز تک‌پلاک‌های اعضا. ' + (ast ? fmt(ast.exportedClusters) : '۲۲۰') + ' بسته برتر (در ' + (ast ? fmt(ast.hoodsCovered) : '۱۹') + ' محله) صادر شده‌اند.</p>' +
      '<div class="w-disclaimer"><b>محدودیت صریح:</b> تشخیص بسته‌ها صرفاً هندسی و مبتنی بر هم‌مرزی قطعات parcel1 است — بدون اطلاع از وضعیت مالکیت، تفکیک ثبتی، رابطه مالکان یا امکان معامله. «تعداد مالکان» حداقل تعداد پلاک/معامله با فرض یک مالک برای هر پلاک است و «جبهه خیابانی» طول مرز اتحاد در بافر ۱۲ متری معابر اصلی است. هرگونه مذاکره نیازمند استعلام ثبتی و دستور نقشه است.</div>';
    h += '<h3>۳) ماشین‌حساب مشارکت در ساخت</h3><p>زیربنای ناخالص = مساحت × سطح اشغال × طبقات مفروض · زیربنای قابل‌فروش = ناخالص × ۸۵٪ · ارزش فروش = قابل‌فروش × قیمت فروش · هزینه ساخت = ناخالص × هزینه بر م² + ۸٪ عوارض/نظارت · سهم مالک/سازنده بر اساس درصد توافقی. <b>همه ارقام «فرض قابل ویرایش کاربر» است و قیمت رسمی نیست.</b> در نسخه ۶.۲ قیمت فروش پیش‌فرض از مرجع نوساز ۱۵۰م+ (دی ۱۴۰۵) محله می‌آید؛ جزئیات در بخش ۳‑الف.</p>';
    h += mpInfoHtml();
    h += '<h3>۴) ضوابط رسمی کدهای پهنه ۱۴۰۰ — طرح تفصیلی یکپارچه تهران (اصلاحی شهریور ۱۳۹۸)</h3>' +
      '<div class="w-disclaimer"><b>داده مرجع ضوابط:</b> ضوابط بر اساس دفترچه طرح تفصیلی یکپارچه شهر تهران (اصلاحی شهریور ۱۳۹۸، ارسالی کاربر) — جداول ۱ تا ۴ فصل اول — است؛ نسخه اصلاحی شهریور ۱۳۹۸ طبق مقدمه خودش جانشین قانونی فصل اول نسخه اردیبهشت ۱۳۹۱ است. قواعد فصل دوم (تفکیک و تجمیع، بلندمرتبه‌سازی، پارکینگ، باغات) از نسخه اردیبهشت ۱۳۹۱ (فصل دوم، بخش‌های ۹ تا ۱۴) نقل شده است. <b>برای معاملات قطعی، استعلام مصوبات جدیدتر و دستور نقشه شهرداری الزامی است.</b></div>' +
      '<p>ستون «سطح اشغال» سقف طبقات بالاست؛ در پهنه‌های S و M ستون جداگانه «طبقات پایین» (حداکثر سطح اشغال و تعداد طبقه) در جدول‌های ۲ و ۳ آمده است. زیرشاخص «قابلیت ساخت» (۰–۱۰۰) مشتق از حداکثر تراکم رسمی است: build = ۱۰۰ × (۱ − e^(−FAR / 2.2))؛ برای زیرپهنه‌های شرطی (بدون عدد ثابت) فرض محافظه‌کارانه تحلیلی است، نه عدد رسمی.</p>' +
      '<div class="table-wrap"><table class="zrule-table v6-rule-table"><thead><tr><th>کد</th><th>شرح پهنه (۱۳۹۸)</th><th>سطح اشغال طبقات بالا</th><th>طبقات پایین</th><th>حداکثر تعداد طبقات</th><th>حداکثر تراکم</th><th>حداقل قطعه</th><th>حداقل معبر</th><th>ضریب سکونت</th><th>ارجاع سند</th><th>زیرشاخص ساخت</th><th>نواحی</th></tr></thead><tbody>' +
      CORE.zoningRules.map(function (r) {
        var col = ZS.GROUP_COLORS[r.group];
        var alt = RULE_ALT[r.code] || {};
        function c(v, suf) { return v == null ? '—' : fmt(v) + (suf || ''); }
        return '<tr' + (r.fixed === false ? ' class="cond-row"' : '') + ' title="' + esc(r.cond || '') + '">' +
          '<td><span class="zchip" style="background:' + col + '"></span><b dir="ltr">' + esc(r.code) + '</b></td>' +
          '<td>' + esc(r.desc) + (r.fixed === false ? ' <span class="cond-tag">شرطی</span>' : '') + '</td>' +
          '<td class="num">' + esc(alt.occ || c(r.occ, '٪')) + '</td>' +
          '<td class="num">' + (r.occLow != null ? fmt(r.occLow) + '٪' + (r.occLowFloors ? ' / ' + fmt(r.occLowFloors) + ' طبقه' : ' / همکف') : '—') + '</td>' +
          '<td class="num">' + esc(alt.floors || (r.floors == null ? 'شرطی' : fmt(r.floors))) + '</td>' +
          '<td class="num">' + esc(alt.far || (r.far == null ? 'شرطی' : fmt(r.far * 100) + '٪')) + '</td>' +
          '<td class="num">' + esc(alt.minArea || c(r.minArea, ' م²')) + '</td>' +
          '<td class="num">' + c(r.minRoad, ' م') + '</td>' +
          '<td class="num">' + (r.minResi != null ? fmt(r.minResi) + '٪' : '—') + '</td>' +
          '<td class="num" dir="ltr">' + esc(r.cit || '') + '</td>' +
          '<td class="num">' + fmt(r.build) + '</td>' +
          '<td class="num">' + fmt(r.n) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<h3>۴‑الف) تفاوت اصلاحی شهریور ۱۳۹۸ با نسخه اردیبهشت ۱۳۹۱ (جدول‌های ۱ تا ۴)</h3>' +
      '<div class="table-wrap"><table class="zrule-table v6-rule-table"><thead><tr><th>کد</th><th>نسخه اردیبهشت ۱۳۹۱</th><th>نسخه اصلاحی شهریور ۱۳۹۸ (مبنای محاسبه)</th></tr></thead><tbody>' +
      '<tr><td><b dir="ltr">R241</b></td><td>۱۲۰٪ تراکم، ۴ طبقه، سطح اشغال ۳۰٪</td><td>حذف اعداد و ارجاع به دستورالعمل اصلاحی ماده ۱۴ قانون زمین شهری (۱۳۹۸/۰۴/۰۳) — شرطی</td></tr>' +
      '<tr><td><b dir="ltr">R251</b></td><td>۲۵۰٪، ۵ طبقه، ۵۰٪؛ حداقل قطعه ۳۰۰ م² و معبر ۱۲ م</td><td>۲۵۰٪، ۵ طبقه، ۵۰٪؛ حداقل قطعه ۲۰۰ م² و معبر ۱۰ م (جنوب انقلاب ۱۵۰ م² / ۸ م — پاورقی ۳)</td></tr>' +
      '<tr><td><b dir="ltr">R263</b> (در منطقه ۱ وجود ندارد)</td><td>۶۰۰٪، ۱۲+ طبقه، ۳۰٪؛ حداقل ۳٬۰۰۰ م²</td><td>حداقل ۵٬۰۰۰ م² (بند ۲-۱۶)؛ سایر ارقام همان</td></tr>' +
      '<tr><td><b dir="ltr">M115</b></td><td>وجود نداشت</td><td>اضافه شد (پاورقی ۸): ۲۴۰٪، ۴ طبقه، سطح اشغال پایین ۶۰٪ (همکف) / بالا ۶۰٪، ضریب سکونت ۵۰٪، حداقل ۳۰۰ م²، معبر ۱۲ م</td></tr>' +
      '<tr><td><b dir="ltr">S126</b> (در منطقه ۱ وجود ندارد)</td><td>وجود نداشت</td><td>اضافه شد (پاورقی ۶): ۲۶۰٪، ۴ طبقه، حداقل ۵۰۰ م²، معبر ۲۰ م</td></tr>' +
      '<tr><td><b dir="ltr">G322</b></td><td>ساخت‌وساز مطلقاً ممنوع</td><td>ممنوع + استثنای جایگاه سوخت با الزامات زیست‌محیطی و مصوبه موردی ماده پنج (۱۳۹۸/۰۲/۳۰)</td></tr>' +
      '<tr><td><b dir="ltr">G323</b></td><td>«بند ۲ صورتجلسه ۵۸۵»</td><td>«بند یک صورتجلسه ۵۸۵ کمیسیون ماده پنج»</td></tr>' +
      '<tr><td><b dir="ltr">G111</b></td><td>۳٪/۷٪ اشغال، ۶–۱۰٪/۱۱–۱۴٪ تراکم، ۲ طبقه</td><td>همان ارقام + تفکیک صریح اندازه قطعه ۱۰ هکتار (شهری) / ۱ هکتار (محله‌ای)</td></tr>' +
      '<tr><td colspan="3">سایر کدهای موجود در منطقه ۱ در دو نسخه یکسان‌اند: R112، R122، R131، R211، R212، R231، R261، M111، M112، M113، M114، M121، M211، M212، S111، S122، S212، S213، S214، S221، S222، S311، G112، G113 (در جدول ۴ نیامده)، G212، G311، G312، G321.</td></tr>' +
      '</tbody></table></div>' +
      '<h3>۴‑ب) قواعد کلیدی فصل دوم (نسخه اردیبهشت ۱۳۹۱ — بخش‌های ۷ تا ۱۴) که در بازرس اعمال می‌شود</h3><ul>' +
      '<li><b>تفکیک، افراز و تجمیع (فصل دوم، بخش ۹، ص ۲۷–۳۰):</b> تفکیک در پهنه مسکونی زیر ۱٬۰۰۰ م² و در سایر پهنه‌ها زیر ۲٬۰۰۰ م² ممنوع؛ حداقل قطعه حاصل ۵۰۰ م² (مسکونی) / ۱٬۰۰۰ م² (سایر)؛ حداقل عرض تفکیکی ۱۰ م (مسکونی، طول/عرض ≤ ۵) و ۱۵ م (فعالیت/مختلط، طول/عرض ≤ ۶). به ازای هر قطعه مازاد بر یک، ۱۰٪ از تراکم مجاز کسر می‌شود (تبصره ۳ بند ۹-۱). <b>حداقل نصاب تجمیع (بند ۹-۵):</b> تا پایان ۱۳۹۵: ۲۰۰ م²؛ تا پایان ۱۴۰۰: ۲۵۰ م²؛ تا پایان ۱۴۰۵: ۳۰۰ م²؛ از ۱۴۰۶: ۵۰۰ م². <b>تشویقی تجمیع (بند ۹-۶):</b> به ازای هر قطعه مازاد بر یک ۲۰٪ به تراکم مجاز افزوده می‌شود (۲ قطعه ۲۰٪، ۳ قطعه ۴۰٪، ۴ قطعه ۶۰٪) و مجموع افزایش نباید از ۱ طبقه بیشتر شود.</li>' +
      '<li><b>بلندمرتبه‌سازی (فصل دوم، بخش ۱۰، ص ۳۱):</b> ساختمان بلندمرتبه = ۱۲ طبقه و بیشتر. بند ۱۰-۱: فقط در محدوده‌های مجاز/ویژه نقشه‌های ۱:۲۰۰۰ و با رعایت ضوابط زیست‌محیطی و لرزه‌ای؛ بند ۱۰-۲: در سایر زیرپهنه‌ها منوط به طرح توجیهی و تصویب کمیسیون ماده پنج. در نسخه ۱۳۹۸ (بند ۱۰-۱ و ۲-۹) تا تصویب ضوابط جدید بلندمرتبه، آستانه ۱۲ طبقه و بند ۲-۱۶ (R263 ≥ ۵٬۰۰۰ م² و طرح توجیهی) ملاک است. طبقه همکف کاملاً پیلوت/مشاعات جزو طبقات شمرده نمی‌شود (بند ۲-۹ نسخه ۱۳۹۸).</li>' +
      '<li><b>پارکینگ (فصل دوم، بخش ۱۲، ص ۳۴–۳۹؛ جدول‌های ۶ تا ۱۰):</b> جدول ۶ — واحد مسکونی در پهنه سکونت: تا ۱۵۰ م² مفید ۱ پارکینگ، ۱۵۰–۲۵۰ م² ۲ پارکینگ، بیش از ۲۵۰ م² ۳ پارکینگ (استثنای اولیه: قطعات کمتر از ۶۰ م² و ریزدانه در نسخه ۱۳۹۸). جدول ۷ — مراکز محله: تجاری تا ۲۵ م² ۱، اداری تا ۵۰ م² ۱، خدماتی تا ۱۰۰ م² ۱، ورزشی تا ۲۰۰ م² ۱. جدول ۸ و ۹ — پهنه‌های S و M: به ازای هر ۱۰۰ م² مفید (مثلاً S122 و M111 و M212: ۳ کاربر/۳ مراجع؛ S213 و S214 و M113 و M114: ۲/۲؛ S312: ۱/۴؛ S321: ۱/۲؛ S322 و S331: ۲/۳) — خلاصه جدول‌ها در راهنمای پروژه. تأمین پارکینگ در همان ملک یا شعاع حداکثر ۲۵۰ متر (بند ۱۲-۱)؛ حداکثر تراکم قابل تخصیص متناظر با پارکینگ تأمین‌شده قطعی است.</li>' +
      '<li><b>باغات و میراث طبیعی (فصل دوم، بخش ۱۴، ص ۴۴–۴۵):</b> هرگونه اقدام تابع قانون حفظ و گسترش فضای سبز (۱۳۵۹)، آیین‌نامه آن و ماده ۱۴ قانون زمین شهری است. باغات پراکنده و تک‌باغ: حداکثر سطح اشغال ۳۰٪، با رعایت حفظ فضای سبز و جابه‌جایی حداقلی درختان و یک طبقه تشویقی اضافه (بند ۱۴-۳)؛ واگذاری بخشی از باغ برای فضای سبز عمومی در ازای استفاده از ضوابط پهنه برای باقی‌مانده (بند ۱۴-۴) — اما در نسخه اصلاحی شهریور ۱۳۹۸، باغات انبوه (G211) و R241 مستقیماً مشمول دستورالعمل اصلاحی ماده ۱۴ (۱۳۹۸/۰۴/۰۳) و حداقل قطعه تفکیک ۱ هکتار هستند (بند ۹-۱ تبصره ۴ نسخه ۱۳۹۸).</li>' +
      '<li><b>تراکم پایه مالی و سطح اشغال (فصل دوم، بخش‌های ۷ و ۸، ص ۲۵–۲۷؛ بندهای ۷-۲ و ۸-۴ نسخه ۱۳۹۸):</b> تراکم پایه مالی ۱۲۰٪ (املاک مسکونی جنوب محور انقلاب ۱۸۰٪)؛ تخصیص حداقل ۵۰٪ از سطح باز قطعه پس از کسر رامپ به فضای سبز مشجر الزامی است (بند ۸-۴)؛ سطح اشغال زیرزمین در پهنه‌های فعالیت و مختلط: زیرزمین اول حداکثر ۸۰٪ و زیرزمین‌های دوم به بعد تا ۱۰۰٪ در صورت نبود درخت (بند ۸-۵).</li>' +
      '<li><b>مشاعات مجاز (جدول ۵، ص ۲۶):</b> نگهبانی فقط برای مجتمع‌های بالای ۶ واحد تا ۴۰ م²؛ نمازخانه از ۳۰ واحد به بالا الزامی؛ سالن اجتماعات ۵ م² به ازای هر واحد؛ ارتفاع مفید زیرزمین حداکثر ۳ متر.</li>' +
      '<li><b>یادداشت تکمیلی (سند قدیمی‌تر — فقط تعریف عملیاتی):</b> در «ضوابط و مقررات ساختمان‌سازی تهران — بخش صدور پروانه (دکتر عطایی، مصوبات ۱۳۸۱–۱۳۸۴)» تعریف زیرزمین در اراضی شیب‌دار آمده: طبقه‌ای که بیش از نیمی از ارتفاعش پایین‌تر از تراز کف گذر باشد و ارتفاع بالای سقف آن حداکثر ۱٫۲ متر بالاتر از کف همکف (یا گذر اصلی بالاتر نباشد). این سند قدیمی‌تر تنها به‌عنوان تعریف عملیاتی میدانی آمده و در تعارض با سند ۱۳۹۸، سند ۱۳۹۸ ملاک است.</li>' +
      '<li><b>چک‌لیست استعلام پیش از معامله:</b> ۱) دستور نقشه و کد پهنه۱۴۰۰ از شهرداری منطقه؛ ۲) عرض گذر مجاور و حداقل‌های جدول؛ ۳) مساحت سند مالکیت و مقایسه با حداقل قطعه/نصاب تجمیع؛ ۴) برای M: حداقل ضریب سکونت و ممنوعیت پیلوت در محورهای خاص؛ ۵) پارکینگ تأمین‌شده قطعی (جدول ۶–۹)؛ ۶) وضعیت ثبتی و تعداد مالکان؛ ۷) در باغات: نظر کمیته فنی باغ و ماده ۱۴.</li></ul>';
    h += '<h3>۵) ارتفاع‌های سه‌بعدی — «تخمینی نمایشی»</h3><ul>' +
      '<li><b>ساختمان‌های عمومی:</b> لایه ۱۴۰۲ ارتفاع ندارد؛ از مساحت بنا، نوع کاربری (خانه ۲ طبقه، آپارتمان بلندتر، ...) و طبقات متعارف کد پهنه ۱۴۰۰ تخمین زده شده است (~۳٫۲ متر به ازای هر طبقه + ۱ متر).</li>' +
      '<li><b>۲۲۴ برج شاخص:</b> ارتفاع نمایشی از تعداد طبقات اعلام‌شده در پروفایل (۳٫۴ متر/طبقه + ۲ متر) یا «ارتفاع متری» صریح همان پروفایل؛ ' + fmt(m.lmHsrc.unknown || 0) + ' برج با طبقات نامشخص، ۱۶ متر نمادین. بدنه برج‌ها هشت‌ضلعی نمادین است.</li>' +
      '<li>در هیچ کجای برنامه این ارتفاع‌ها به‌عنوان ارتفاع رسمی شهرداری ارائه نمی‌شود.</li></ul>';
    h += '<h3>۶) محدودیت‌ها و نکات داده‌ای</h3><ul>' +
      '<li><b>اقدسیه و ازگل:</b> در parcel1 هیچ قطعه‌ای ندارند (۰ پارسل) — نقشه حرارتی برای آن‌ها نمایش داده نمی‌شود.</li>' +
      '<li><b>پوشش بنا:</b> ' + fmt(c.parcels) + ' قطعه در برابر ' + fmt(c.buildings) + ' بنا؛ ' + fmt(bc[0]) + ' قطعه در لایه ۱۴۰۲ پوشش بنای ۰٪ دارند (زمین باز/باغ یا ثبت‌نشده) و با امتیاز محافظه‌کارانه ۸۲ در زیرشاخه تخریب لحاظ شده‌اند.</li>' +
      '<li><b>وضعیت ساخت (تفکیک زمین/ساخته‌شده):</b> نسبت مساحت اشغال‌شده توسط بناهای لایه ۱۴۰۲ به مساحت هر قطعه در ۴ گروه: فاقد بنا/زمین (پوشش دقیقاً ۰٪: ' + fmt(bc[0]) + ' قطعه)، کم‌تراکم (۱–۳۵٪: ' + fmt(bc[1]) + ')، ساخته‌شده (۳۶–۶۵٪: ' + fmt(bc[2]) + ')، پرتراکم (بیش از ۶۵٪: ' + fmt(bc[3]) + '). خلاصه بسته تجمیعی = همه اعضا ۰٪ ← «زمین‌های بدون بنا»؛ میانگین وزنی پوشش ≤ ۳۵٪ ← «کم‌تراکم»؛ ۳۶–۶۵٪ ← «ساخته‌شده»؛ بیش از ۶۵٪ ← «پرتراکم». ' + ZS.BUILT_CAVEAT + '.</li>' +
      '<li><b>پهنه ۱۴۰۰:</b> ' + fmt(249) + ' قطعه با «نزدیک‌ترین ناحیه پهنه» تطبیق یافته (پرچم در بازرس) و امتیاز پهنه آن‌ها ۵۵٪ کاهش یافته است.</li>' +
      '<li><b>مختصات برج‌ها:</b> ' + fmt(CORE.landmarks.filter(function (l) { return l.accuracy === 'exact'; }).length) + ' برج دقیق و ' + fmt(CORE.landmarks.filter(function (l) { return l.accuracy !== 'exact'; }).length) + ' برج تقریبی است.</li>' +
      '<li><b>نقشه‌های پایه:</b> ماهواره‌ای Esri World Imagery، تیره/روشن Esri Canvas (Carto در زمان ساخت نیازمند API Key بود)، حالت «برداری آفلاین» کاملاً محلی. در صورت قطع اینترنت، حالت آفلاین را از «نقشه پایه» انتخاب کنید.</li>' +
      '<li><b>حریم خصوصی:</b> تمام داده‌ها در مرورگر شما پردازش می‌شود؛ هیچ درخواستی به سرورهای ما ارسال نمی‌شود. فقط کاشی‌های نقشه پایه از Esri بارگذاری می‌شوند.</li></ul>';
    h += '<h3>۷) نسخه ۳ — داشبورد ۲۵ محله و تور هوایی</h3><ul>' +
      '<li><b>داشبورد «تحلیل محله‌ها»:</b> ماتریس قابل مرتب‌سازی ۲۵ محله رسمی از داده‌های واقعی: میانگین امتیاز مشارکت قطعات واجد شرایط، تعداد فرصت‌های ۸۰+، بسته‌های تجمیعی منتخب، پوشش parcel1 (نسبت مساحت قطعات به مساحت محله؛ اقدسیه و ازگل ۰٪ و سوهانک ۰٫۵٪)، جمعیت ۱۳۹۰ و ۱۳۹۵ و درصد تغییر، پهنه غالب و تعداد برج شاخص از ۲۲۴ (فرشته و کامرانیه ذیل الهیه/فرمانیه، آجودانیه ذیل اقدسیه). کلیک روی هر ردیف دوربین سه‌بعدی را به محله پرواز می‌دهد و مرز محله را برجسته می‌کند.</li>' +
      '<li><b>تور هوایی:</b> ۴ تور با ایستگاه‌هایی از داده‌های واقعی (برج‌های شاخص، فرصت‌های برتر و بسته‌های تجمیعی). در هر ایستگاه دوربین با شیب ۵۶–۶۰ درجه پرواز و آرام دور محدوده می‌چرخد؛ کارت روایت شناور با قبلی/توقف/بعدی/خروج و کلید Esc یا کشیدن نقشه تور را تمام می‌کند.</li>' +
      '<li><b>اصلاحات نسخه ۳:</b> جلوگیری از تداخل برچسب‌ها با اولویت‌دهی (برچسب نشانگرها بر برچسب محله/معبر مقدم است؛ برچسب انتخاب‌شده همیشه نمایان)، جای‌گذاری فشرده نشان اعتبار نقشه در موبایل بالای نوار پایین، کوتاه‌شدن متن راهنمای جستجو در موبایل و قاب‌بندی اولیه موبایل برای جا شدن نوک شرقی منطقه.</li></ul>';
    h += '<h3>۷‑ب) نسخه ۴ — زمین قابل ساخت (R/M)، لینک مستقیم و سرعت</h3><ul>' +
      '<li><b>فیلتر «فقط قابل ساخت (R/M)» (پیش‌فرض روشن):</b> قطعات پهنه‌های سکونت (R) و مختلط (M) «قابل ساخت» در نظر گرفته می‌شوند؛ قطعات پهنه‌های حفاظت سبز و باز (G — باغ‌ها، پارک‌ها، باغ‌های سفارت‌خانه‌ها) و فعالیت و خدمات (S — مراکز تجاری/اداری/خدماتی) روی نقشه محو (کم‌رنگ) و از شمارش فیلترها خارج می‌شوند؛ توجه کنید پهنه‌های S برای پروژه‌های تجاری ممکن است قابلیت ساخت داشته باشند و با خاموش‌کردن کلید R/M دوباره دیده می‌شوند. شمارش دقیق: از ' + fmt(P ? P.rmCounts.all[0] : 0) + ' قطعه فاقد بنا، ' + fmt(P ? P.rmCounts.rm[0] : 0) + ' قطعه قابل ساخت R/M و ' + fmt(P ? (P.rmCounts.all[0] - P.rmCounts.rm[0]) : 0) + ' قطعه غیر R/M (G: ' + fmt(P ? P.zgCounts.land[3] : 0) + ' · S: ' + fmt(P ? P.zgCounts.land[2] : 0) + ') است. در کل ' + fmt(P ? P.rmCounts.rmTotal : 0) + ' قطعه R/M در برابر ' + fmt(P ? P.rmCounts.nonRm : 0) + ' قطعه غیر R/M وجود دارد. توجه: «قابل ساخت» صرفاً بر پایه گروه پهنه است؛ حتی درون R/M نیز ۱۳۱ قطعه با کاربری فضای سبز و ۲۵۶ قطعه تأسیسات (عمدتاً کوچک) وجود دارد؛ «فاقد بنا ≠ زمین بایر» و کاربرد فعلی قطعه (کاربری) باید در بازدید/استعلام بررسی شود.</li>' +
      '<li><b>لینک مستقیم (Deep Link):</b> پارامترهای نشانی قابل اشتراک‌گذاری هستند: <bdi dir="ltr">?mode=jv|zoning|area|built</bdi>، <bdi dir="ltr">?bf=all|land|low|built|dense</bdi>، <bdi dir="ltr">?rm=1|0</bdi>، <bdi dir="ltr">?parcel=&lt;کد ۱۱ رقمی&gt;</bdi>، <bdi dir="ltr">?agg=AGG-001</bdi>، <bdi dir="ltr">?tower=&lt;شماره برج&gt;</bdi> و <bdi dir="ltr">?hood=&lt;نام محله&gt;</bdi>. دکمه «کپی لینک» در سربرگ بازرس قطعه، بسته تجمیعی و برج شاخص همین نشانی را کپی می‌کند و با بازکردن آن، نقشه مستقیم روی همان عارضه با همان حالت رنگ‌آمیزی و فیلترها می‌نشیند.</li>' +
      '<li><b>بارگذاری مرحله‌ای:</b> ابتدا فقط هسته (محله‌ها، برج‌ها) و کاشی‌های قطعات بارگذاری می‌شود تا نقشه سریع رنگ بگیرد؛ سپس جزئیات سنگین (۳۴٬۹۱۵ قطعه، ساختمان‌ها و ۳D آن‌ها، پهنه‌بندی، پارک‌ها، معابر، بسته‌های تجمیعی، داشبورد و تورها) به‌صورت موازی در پس‌زمینه بارگذاری می‌شوند و نشانگر پیشرفت کوچکی پایین صفحه نمایش داده می‌شود. همه اسکریپت‌ها با <bdi dir="ltr">?v=6.2</bdi> بارگذاری می‌شوند تا حافظه موبایل نسخه قدیمی را نشان نکند.</li>' +
      '<li><b>لیبل نقشه پایه:</b> در دکمه «لیبل نقشه پایه» می‌توان نام معابر/عارضه‌های Esri را خاموش کرد؛ در حالت «وضعیت ساخت» این لیبل‌ها به‌صورت خودکار خاموش می‌شوند تا رنگ قطعات و برج‌های ما واضح بماند.</li>' +
      '<li><b>شیت موبایل:</b> کشوی «کنترل نقشه» در موبایل به‌صورت پیش‌فرض حدود نصف صفحه است تا نقشه سه‌بعدی پشت آن قابل دیدن بماند؛ با دستگیره بالای شیت می‌توان آن را کشید/باز کرد (کشیدن به پایین = بستن، به بالا = باز کردن کامل).</li></ul>';
    h += '<h3>۷‑ج) نسخه ۵ — شبیه‌ساز ساخت، شاخص سهولت معامله، کارت ارائه، مقایسه و رشد محله‌ها</h3><ul>' +
      '<li><b>شبیه‌ساز ساخت سه‌بعدی (قبل / بعد):</b> حجم پیشنهادی (Massing) با پلان پلکانی شیشه‌ای/طلایی روی هندسه واقعی قطعه یا بسته تجمیعی روی نقشه نمایش داده می‌شود. اسلایدر طبقات از ۱ تا سقف «طبقات پایه پهنه + ۲» (حداکثر ۲۰) است و ارتفاع برآوردی = ۴٫۵ + (طبقات−۱)×۳٫۲ متر؛ زیربنای کل = مساحت × سطح اشغال برآوردی پهنه × طبقات؛ تعداد واحد تقریبی با فرض میانگین ۱۲۰ م² (پهنه R)، ۹۵ م² (پهنه M) یا ۱۱۰ م² (سایر) بر واحد. جدول قبل/بعد، ارقام موجود را از بناهای داخل محدوده در لایه ۱۴۰۲ (مساحت بنا × طبقات تخمینی) می‌گیرد. همه ارقام «برآورد تحلیلی» است.</li>' +
      '<li><b>بررسی ویوی شمالی (البرز):</b> مخروطی با زاویه ±۲۸° از شمال واقعی و برد ۲۵۰ متر از مرکز قطعه/بسته ترسیم می‌شود و همه بناهای لایه ۱۴۰۲ که مرکزشان داخل این مخروط است بررسی می‌شوند. معیار: ارتفاع بلندترین مانع داخل مخروط نسبت به ارتفاع برآوردی پروژه — کمتر از ۵۰٪ «آزاد»، ۵۰ تا ۱۰۰٪ «نیمه‌محدود» و ۱۰۰٪ یا بیشتر «محدود». ارتفاع بناها در این لایه «تخمینی نمایشی» است؛ نتیجه مبتنی بر ارتفاع‌های برآوردی لایه ساختمان‌های ۱۴۰۲ است و نیازمند بررسی میدانی. برج‌های شاخص و بناهای ثبت‌نشده در این بررسی لحاظ نشده‌اند.</li>' +
      '<li><b>شاخص سهولت معامله (Deal Ease · ۰ تا ۱۰۰):</b> ۰٫۳۵×سهولت مالکیت + ۰٫۲۰×دسترسی به معبر + ۰٫۲۰×نظم و هندسه + ۰٫۲۵×سهولت تخریب/وضعیت ساخت. «سهولت مالکیت» برای یک پلاک = ۱۰۰ (فرض حداقل ۱ مالک/معامله) و برای بسته = زیرشاخه سهولت مالکیت موتور تجمیع (۲ مالک ۱۰۰، ۳ مالک ۷۲، ۴ مالک ۵۰)؛ «دسترسی»، «هندسه» و «تخریب» از زیرشاخه‌های همان موتور امتیازدهی JV است. این شاخص موانع معامله را خلاصه می‌کند و برآورد تحلیلی است — جایگزین استعلام ثبتی و کارشناسی نیست.</li>' +
      '<li><b>کارت ارائه گرافیکی (PNG ۱۰۸۰×۱۳۵۰):</b> در بازرس قطعه و بسته تجمیعی دکمه «کارت ارائه» یک پوستر ۴:۵ آماده واتس‌اپ/تلگرام/اینستاگرام روی canvas مرورگر می‌سازد: پلان برداری محدوده، مساحت، پهنه ۱۴۰۰، جبهه/بر×عمق، وضعیت ساخت، تعداد مالک احتمالی، امتیاز مشارکت، شاخص سهولت معامله، طبقات و زیربنای برآوردی (هم‌گام با شبیه‌ساز در صورت فعال بودن)، سهم پیشنهادی مالک/سازنده (هم‌گام با ماشین‌حساب) و لینک مستقیم. خط مشاور (نام و شماره) اختیاری است و فقط در حافظه همین دستگاه ذخیره می‌شود؛ اگر خالی باشد هیچ نام یا شماره‌ای روی کارت چاپ نمی‌شود. کل ساخت تصویر محلی است.</li>' +
      '<li><b>مقایسه کنار هم (سبد بررسی):</b> می‌توان قطعه‌ها و بسته‌های تجمیعی را هم‌زمان در سبد گذاشت و تا ۳ مورد را در جدول ردیف‌به‌ردیف مقایسه کرد: مساحت، بر/جبهه، کد پهنه ۱۴۰۰، امتیاز مشارکت، وضعیت ساخت، تعداد مالک احتمالی، زیربنای برآوردی و شاخص سهولت معامله — برترین مقدار هر ردیف با هایلایت زمردی و نشان ستاره مشخص می‌شود (اگر همه مقادیر مساوی باشند برنده‌ای نمایش داده نمی‌شود).</li>' +
      '<li><b>رشد و تحول محله‌ها (۱۳۹۰→۱۳۹۵):</b> در داشبورد «تحلیل محله‌ها» تب دوم نمودار رتبه‌بندی درصد رشد جمعیت ۲۵ محله را از داده واقعی سرشماری ۱۳۹۰ و ۱۳۹۵ (لایه communities) نشان می‌دهد. هیچ عدد یا پیش‌بینی پس از ۱۳۹۵ وجود ندارد و ستون «پهنه غالب» فقط ترکیب غالب پهنه‌بندی ۱۴۰۰ فعلی است، نه ادعای تغییر پهنه در بازه.</li></ul>';
    h += '<h3>۷‑د) نسخه ۵.۱ — دید شفاف پلاک، خیابان‌های واضح و پلاک‌های واقعی</h3><ul>' +
      '<li><b>دید خودکار پلاک:</b> با فعال بودن «دید خودکار پلاک در زوم نزدیک» (پیش‌فرض)، در زوم ≥ ۱۷٫۲ یا وقتی یک قطعه انتخاب و دوربین روی آن متمرکز است (زوم ≥ ۱۶؛ دسکتاپ ۱۶٫۸ / موبایل ۱۶٫۲) ساختمان‌های سه‌بعدی لایه ۱۴۰۲ به‌نرمی محو می‌شوند تا پلاک و معبر دیده شود. کلید شناور «ساختمان ۳بعدی / دید زمین» کنار کنترل‌های دوربین امکان تغییر دستی در هر زوم را می‌دهد؛ این تغییر دستی تا وقتی نتیجهٔ خودکار با آن هم‌راستا شود پابرجاست. در شبیه‌ساز ساخت (نمای «بعد») حجم پیشنهادی و زمینه دیده می‌شوند و فقط بناهای داخل محدوده طبق رفتار نسخه ۵ پنهان می‌مانند.</li>' +
      '<li><b>خیابان‌های پرکنتراست و نام فارسی معابر:</b> از زوم ≥ ۱۵٫۸ خطوط معابر لایه roads_1402 (۷٬۸۱۷ قطعه) با حاشیه تیره و خط روشن ضخیم‌تر روی قطعات ترسیم می‌شود (شدت با زوم زیاد می‌شود) و نام معابر از همان لایه با برچسب‌های HTML/DOM (شکل‌دهی صحیح فارسی، مدیریت تداخل با اولویت کلاس معبر) نمایش داده می‌شود — ۲٬۱۶۶ نام و ۴٬۵۲۴ نقطه برچسب. مرز قطعه انتخاب‌شده با هاله طلایی، خط سفید خط‌چین و نقطه‌های گوشه برجسته می‌شود.</li>' +
      '<li><b>کد پلاک GIS (parcel1):</b> کد ۱۱ رقمی واقعی قطعه از ترکیب linkidb (۸ رقم) و lpSuffix (۳ رقم) لایه parcel1 — نه شماره درب شهرداری. در زوم ≥ ۱۷٫۶ هفت رقم آخر (که در هر ۳۴٬۹۱۵ قطعه یکتاست) روی قطعات و کد کامل ۱۱ رقمی روی قطعه انتخاب‌شده و در بازرس/راهنمای شناور نمایش داده می‌شود.</li>' +
      '<li><b>پلاک‌های ثبت‌شده OpenStreetMap:</b> فقط ' + (V51.osm ? fmt(V51.osm.n) : '۵۶۵') + ' نقطه واقعی ثبت‌شده با برچسب addr:housenumber در منطقه ۱ (از ' + (V51.osm ? fmt(V51.osm.num) : '۵۲۷') + ' شماره عددی که پس از یکی‌کردن نشان‌های تکراریِ یک پلاک (همان شماره در فاصله کمتر از ۳۰ متر) ' + (V51.osmView ? fmt(V51.osmView) : '۴۷۵') + ' نشان یکتا می‌شود؛ بقیه متن غیرعددی مانند نام مجتمع یا پلاک با متن ترکیبی است). هیچ شماره‌ای برای سایر قطعات ساخته، درون‌یابی یا حدس زده نمی‌شود. بانک کامل پلاک‌های درب شهرداری عمومی نیست و این لایه تنها نقاط ثبت‌شده در OSM را از زوم ≥ ۱۶٫۲ نشان می‌دهد؛ با کلیک روی هر نشان نام معبر ثبت‌شده، مختصات و شناسه OSM دیده می‌شود.</li></ul>';
    h += '<h3>۷‑هـ) نسخه ۶.۰ — تطبیق کامل ضوابط رسمی طرح تفصیلی (شهریور ۱۳۹۸)</h3><ul>' +
      '<li><b>مبنای ضوابط:</b> هر ۳۴ کد پهنه۱۴۰۰ موجود در منطقه ۱ با تنها منبع معتبر «دفترچه طرح تفصیلی یکپارچه شهر تهران — اصلاحی شهریور ۱۳۹۸» بازآزمایی و جایگزین شد. نسخه اصلی «اردیبهشت ۱۳۹۱» نیز برای مقایسه جداول و استخراج قواعد فصل دوم (تفکیک و تجمیع، بلندمرتبه‌سازی، پارکینگ، باغات) خوانده شد و تفاوت‌های واقعی (R241، R251، M115، G322، G323، G111) در بازرس و جدول بالا آمده است.</li>' +
      '<li><b>بازرس قطعه/بسته:</b> نشان «ضابطه رسمی طرح تفصیلی (شهریور ۱۳۹۸)» با ارجاع جدول و صفحه، ۵ شاخص رسمی (سطح اشغال طبقات بالا، طبقات پایین، طبقات، حداکثر تراکم، حداقل قطعه، حداقل معبر، ضریب سکونت) و نشان‌های انطباق: مقایسه مساحت با حدنصاب، هشدار عرض گذر نامعلوم (نیازمند بررسی در دستور نقشه)، شرط +۱ طبقه تشویقی بند ۲-۵ (فقط R1، مساحت ≥ ۵× حداقل؛ هرگز باغات/R241)، پیشروی طولی ۲ متر بند ۲-۶ (قطعه ≥۱۸۰ م² یا طول ≥۲۵ م)، تشویقی ۳-۶ برای S1/S2 و ۴-۱۱ برای M1، و برای بسته‌های تجمیعی تشویقی بند ۹-۶ (به ازای هر پلاک مازاد بر یک ۲۰٪ تراکم، سقف ۱ طبقه).</li>' +
      '<li><b>شبیه‌ساز ساخت ۳بعدی:</b> تعداد طبقات پیش‌فرض هر کد = طبقات رسمی جدول ۱۳۹۸ و سطح اشغال پیش‌فرض = ستون «طبقات بالا» (مثلاً R251 = ۵ طبقه، ۵۰٪، ۲۵۰٪؛ R122 = ۵ طبقه، ۶۰٪، ۳۰۰٪)؛ نوار «ضابطه مبنا» و هشدار عبور از سقف پایه در پنل ظاهر می‌شود؛ طبقه همکف پیلوت/مشاعات طبق بند ۲-۹ جزو طبقات نیست و آستانه بلندمرتبه ۱۲ طبقه است.</li>' +
      '<li><b>موتور امتیاز (JV):</b> زیرشاخص «پهنه و قابلیت ساخت» برای هر ۳۴ کد از حداکثر تراکم رسمی بازمحاسبه شد (build = ۱۰۰×(۱−e^(−FAR/2.2))؛ برای کدهای شرطی فرض محافظه‌کارانه)؛ بنابراین sZ و امتیاز JV همه ۳۴٬۹۱۵ قطعه، امتیاز بسته‌های تجمیعی، ماتریس ۲۵ محله، تورها و ارتفاع تخمینی ساختمان‌های ۳بعدی بازتولید شدند (میانگین امتیاز قطعات مسکونی واجد شرایط: ۶۷٫۸ → ۶۸٫۵؛ فرصت‌های ۸۰+: ۱٬۸۳۷ → ۱٬۸۱۱؛ ۷۰+: ۷٬۳۷۴ → ۷٬۸۵۷).</li>' +
      '<li><b>بزرگ‌ترین تغییرات ضوابط:</b> R251 از ۶ طبقه/۳۰۰٪/۴۵٪ به ۵ طبقه/۲۵۰٪/۵۰٪ با حداقل قطعه ۲۰۰ م² و معبر ۱۰ م؛ R261 از ۱۲ طبقه/۵۴۰٪ به ۷ طبقه/۲۸۰٪؛ M114 از ۱۰ طبقه/۵۵۰٪ به ۴ طبقه/۲۰۰٪؛ M115 از ۱۰/۵۵۰٪ به ۴/۲۴۰٪؛ M113 از ۹/۴۹۰٪ به 5/۲۸۰٪؛ M212 از ۵/۲۳۰٪ به ۲/۱۲۰٪؛ S214 از ۹/۴۹۰٪ به ۶/۲۵۰٪ و S122 از ۶/۳۳۰٪ به ۹/۴۴۰٪ و S212 از ۷/۳۸۰٪ به ۱۱/۳۷۰٪.</li>' +
      '<li><b>حالت‌های شرطی بدون عدد ثابت:</b> R231 (تثبیت وضع موجود طبق طرح‌های قبلی مصوب)، R241 (دستورالعمل ماده ۱۴)، S111 (تثبیت بازار سنتی)، S221/S222 (طرح موضعی ویژه ماده پنج)، S311 (طرح ویژه با سطح اشغال ۵۰٪) و زیرپهنه‌های G (به‌جز G111/G212) هیچ عدد ثابتی ندارند و در شبیه‌ساز/ماشین‌حساب فقط «فرض محافظه‌کارانه» با برچسب صریح به‌کار می‌رود؛ کد G113 در جدول ۴ سند ۱۳۹۸ نیامده و با برچسب «هم‌خانواده G11 — غیرقابل ساخت» مشخص شده است.</li>' +
      '<li><b>یادداشت تکمیلی:</b> فایل «ضوابط و مقررات ساختمان‌سازی تهران — بخش صدور پروانه (دکتر عطایی، مصوبات ۱۳۸۱–۱۳۸۴)» قدیمی‌تر است و فقط برای تعریف عملیاتی زیرزمین در اراضی شیب‌دار و چک‌لیست استعلام در بخش ۴‑ب آمده؛ در هر تعارض، سند ۱۳۹۸ ملاک است.</li></ul>';
    h += '<h3>۷‑و) نسخه ۶.۱ — آماده‌سازی انتشار عمومی (موبایل، ساختمان ۱۴۰۲، یکدستی اعداد)</h3><ul>' +
      '<li><b>تجربه موبایل لمسی (عرض ≤ ۹۰۰ پیکسل):</b> هر پنل (کنترل نقشه، بازرس، فرصت‌ها، سبد بررسی، داشبورد، تور، کارت ارائه) به‌صورت «شیت پایین‌کشیدنی» تمام‌عرض باز می‌شود؛ در هر لحظه فقط یک پنل باز است و در ورود اولیه همه بسته‌اند تا نقشه سه‌بعدی تقریباً تمام صفحه را بگیرد. دسته کشیدن، دکمه بستن ۴۴×۴۴ و اسکرول داخلی هر شیت وجود دارد؛ دکمه‌ها، چیپ‌ها، تَب‌ها و اسلایدرها حداقل ۴۴ پیکسل ناحیه لمس دارند و اندازه متن پایه/برچسب‌ها به ۱۲٫۵ تا ۱۷ پیکسل رسیده است (بدون متن ۹–۱۰ پیکسلی روی برچسب‌های اصلی). نوار بالا روی موبایل به یک ردیف خلوت (برند + جستجو + پوسته) کاهش یافته و کنترل‌های ثانویه به نوار پایین منتقل شده‌اند.</li>' +
      '<li><b>پنل ساختمان‌های خاکستری (۱۴۰۲):</b> با کلیک روی هر بنای معمولی، کارت جمع‌وجور و پرمحتوا باز می‌شود: نام/نوع بنا و محله، مساحت اشغال بنا، ارتفاع و طبقات تخمینی (با برچسب صریح «تخمینی»)، و تطبیق دقیق با پلاک parcel1 زیر بنا (کد پلاک، مساحت پلاک، پهنه ۱۴۰۰ با سقف رسمی طبقات، امتیاز مشارکت) به‌همراه سنجش «طبقات بنا در برابر سقف رسمی ۱۳۹۸» و سهم بنا از پلاک. دکمه «تحلیل کامل پلاک و شبیه‌ساز سه‌بعدی» همان پلاک زیرین را انتخاب می‌کند و کپی لینک/گوگل‌مپس هم موجود است. اگر پلاک زیرین وجود نداشته باشد (اقدسیه و ازگل بدون پوشش parcel1)، به‌جای فضای خالی، همین محدودیت صریح + مختصات + مسیریابی نمایش داده می‌شود. پنل‌های کوتاه (ساختمان، پهنه، محله) به اندازه محتوا جمع می‌شوند تا فضای خالی بزرگ نداشته باشند.</li>' +
      '<li><b>یکدستی اعداد از یک منبع واحد (FMT):</b> همه اعداد نمایشی فقط از پنجره `FMT` عبور می‌کنند: `FMT.area` (متراژ، گردشدن فقط یک‌جا)، `FMT.score` (امتیاز ۰–۱۰۰ با حداکثر یک اعشار و حذف «٫۰»)، `FMT.pct`، `FMT.money` (میلیون/میلیارد تومان) و `FMT.floors`. فهرست فرصت‌ها، راهنمای شناور، بازرس قطعه/بسته/برج/ساختمان، جدول مقایسه، داشبورد، تور، شبیه‌ساز و کارت ارائه PNG همگی از همین توابع می‌خوانند؛ بنابراین متراژ و امتیاز یک پلاک در فهرست، پنل و کارت ارائه عدد یکسان است. مساحت‌ها با منبعشان برچسب می‌خورند: «مساحت پلاک (parcel1)»، «مساحت کل تجمیعی» و «مساحت اشغال بنا (۱۴۰۲)» — چون این سه عدد ذاتاً متفاوت‌اند و نباید با هم اشتباه شوند. کارت ارائه PNG هم چیدمان کاشی‌ها اصلاح شده تا برچسب «طبقات و زیربنای برآوردی» و خط «ضابطه: …» هر کدام ردیف مستقل داشته باشند.</li></ul>';
    h += '<h3>۷‑ز) نسخه ۶.۲ — مرجع قیمت نوساز ۱۵۰م+ (دی ۱۴۰۵) در ماشین‌حساب، داشبورد و کارت ارائه</h3><ul>' +
      '<li><b>منبع واحد داده:</b> فایل جدید `data/market_prices.js` (موج ۱، همراه با هسته) هر ۱۲ محله شرق/غرب را با `median`، `mean`، `count`، `side`، `note` و برچسب «مرجع کاربر · نوساز ۱۵۰م+ · دی ۱۴۰۵» نگه می‌دارد. فیلتر داده «نوساز · ۱۵۰ متر به بالا» و واحد «میلیون تومان بر مترمربع» است. هیچ قیمتی برای محله‌های بیرون از این فهرست ساخته یا درون‌یابی نمی‌شود؛ lookup برای آن‌ها null است و ماشین‌حساب نشان «مرجع دی ۱۴۰۵ برای این محله ثبت نشده — نرخ دستی/فرضی» با اسلایدر قابل تنظیم می‌دهد.</li>' +
      '<li><b>بازرس قطعه و بسته تجمیعی:</b> با انتخاب پلاک/بسته، اسلایدر «قیمت فروش» خودکار روی <b>میانه</b> محله مرجع می‌نشیند (مثلاً الهیه ۱٬۵۰۰ · زعفرانیه ۱٬۶۰۰)؛ نوار مرجع زیر اسلایدر هم آن را نشان می‌دهد: «مرجع نوساز ۱۵۰م+ (دی ۱۴۰۵): میانه ۱٬۵۰۰ م/م² · میانگین ۱٬۶۱۰ (۲۶۰ آگهی)» همراه یادداشت نمونه (مثلاً «نمونه ۴۸ کارت اول» یا «بدون ۱ آگهی مستغلات پرت»). کلید کوچک «میانه / میانگین» (پیش‌فرض: میانه) و چیپ زیرمحورها (فرشته: ۱٬۴۵۵ روی الهیه · اندرزگو: ۷۷۵ روی قیطریه/دزاشیب - حکمت/چیذر · بلوار ارتش: ۷۶۶ روی ازگل/سوهانک/اقدسیه · کامرانیه: ۱٬۲۶۷ روی فرمانیه/نیاوران) قابل انتخاب است. تغییر دستی اسلایدر = «نرخ دستی/فرضی» برای همان نشست، با چیپ «بازگشت به میانه محله».</li>' +
      '<li><b>بازه اسلایدر:</b> از ۴۰–۳۵۰ قدیم به ' + fmt(PRICE_MIN) + '–' + fmt(PRICE_MAX) + ' میلیون تومان بر مترمربع (گام ' + fmt(PRICE_STEP) + ') گسترش یافت تا هر ۱۲ میانه و میانگین (تا بیشینه میانگین ۱٬۷۴۱ زعفرانیه) با فاصله درون اسلایدر جا شوند.</li>' +
      '<li><b>اتصال GIS و زیرمحورها:</b> ۷ محله پلیگون رسمی دارند (الهیه، زعفرانیه، ولنجک، نیاوران، قیطریه، دارآباد، فرمانیه ↔ «دیباجی - فرمانیه»). فرشته، اندرزگو، بلوار ارتش و کامرانیه پلیگون رسمی ندارند؛ بنابراین مرجع محله را خودکار بازنویسی نمی‌کنند و فقط چیپ انتخابی‌اند. «اقدسیه» و «ازگل» در parcel1 قطعه ندارند.</li>' +
      '<li><b>کارت ارائه PNG ۱۰۸۰×۱۳۵۰:</b> سهم مالک/سازنده دقیقاً از همان قیمت فعال اسلایدر محاسبه می‌شود (هم‌عدد با بازرس از طریق `FMT.money`) و یک خط مبنای نرخ زیر نوار سهم افزوده شده است: «مبنای نرخ: میانه نوساز ۱۵۰م+ زعفرانیه (۱٬۶۰۰ م/م² · دی ۱۴۰۵)» یا «مبنای نرخ: نرخ دستی/فرضی (… م/م²)» وقتی اسلایدر دستی است یا محله مرجع ندارد.</li>' +
      '<li><b>داشبورد تحلیل محله‌ها:</b> جدول «قیمت روز نوساز ۱۵۰م+ (دی ۱۴۰۵) — شرق و غرب» با هر ۱۲ ردیف (میانه، میانگین، اختلاف میانگین/میانه، تعداد آگهی، یادداشت نمونه) و تفکیک شرق/غرب؛ در موبایل ردیف‌ها به کارت‌های عمودی تبدیل می‌شوند تا هیچ سرریز افقی نباشد.</li>' +
      '<li><b>کش‌بستینگ:</b> همه اسکریپت‌ها و استایل‌ها با <bdi dir="ltr">?v=6.2</bdi> بارگذاری می‌شوند.</li></ul>';
    h += '<h3>۸) مجوزها و اعتبارها</h3><ul>' +
      '<li>MapLibre GL JS v4.7.1 — مجوز BSD-3-Clause · فونت Vazirmatn — مجوز SIL OFL 1.1</li>' +
      '<li>تصاویر ماهواره‌ای و نقشه‌های پایه: © Esri, Maxar, Earthstar Geographics, HERE, Garmin, © OpenStreetMap contributors</li>' +
      '<li>داده‌های GIS: noshahrsazi.ir (لایه‌های ۱۴۰۰/۱۴۰۲)؛ پروفایل برج‌ها: منابع عمومی وب.</li></ul>';
    $('info-body').innerHTML = h;
  }


  /* ------------------------------------------------------------------ *
   * 16.5) v3 — داشبورد تحلیل ۲۵ محله
   * ------------------------------------------------------------------ */
  function openHoods() {
    var m = $('hoods-modal'); if (!m) return;
    if (!DASH) { toast('داشبورد محله‌ها در حال بارگذاری است — یک لحظه بعد دوباره بزنید'); return; }
    if (state.tour) exitTour(true);
    $('tour-picker').hidden = true;
    renderHoods();
    m.hidden = false;
  }
  function closeHoods() { $('hoods-modal').hidden = true; }
  function renderHoods() {
    var body = $('hoods-body'); if (!body) return;
    document.querySelectorAll('#hoods-tabs .ht-btn').forEach(function (b) {
      var on = b.dataset.hm === state.hoodsMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (state.hoodsMode === 'growth') { renderHoodsGrowth(body); return; }
    var H = DASH.hoods.slice(), sort = state.hoodsSort;
    H.sort(function (a, b) {
      var va = a[sort.key], vb = b[sort.key];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string') return sort.dir * String(va).localeCompare(String(vb), 'fa');
      return sort.dir * (va - vb);
    });
    var maxEl = Math.max.apply(null, DASH.hoods.map(function (h) { return h.elite80 || 0; })) || 1;
    var maxAgg = Math.max.apply(null, DASH.hoods.map(function (h) { return h.aggCount || 0; })) || 1;
    var maxLm = Math.max.apply(null, DASH.hoods.map(function (h) { return h.lmCount || 0; })) || 1;
    var withData = DASH.hoods.filter(function (h) { return h.meanJv != null; });
    var avgMean = withData.reduce(function (s, h) { return s + h.meanJv; }, 0) / Math.max(1, withData.length);
    var tot = DASH.totals;
    var h = '';
    h += '<div class="hoods-summary">' +
      '<div class="hs-chip"><span>میانگین ' + fmt(withData.length) + ' محله دارای داده</span><b>' + FMT.score(avgMean) + ' <small>از ۱۰۰</small></b></div>' +
      '<div class="hs-chip"><span>فرصت‌های ۸۰+</span><b>' + fmt(tot.elite80) + '</b></div>' +
      '<div class="hs-chip"><span>بسته‌های تجمیعی منتخب</span><b>' + fmt(tot.aggCount) + '</b></div>' +
      '<div class="hs-chip"><span>برج‌های شاخص</span><b>' + fmt(tot.landmarks) + ' <small>از ۲۲۴</small></b></div>' +
      '<div class="hs-chip warn"><span>بدون پوشش parcel1</span><b>اقدسیه · ازگل <small>۰٪</small></b></div>' +
      '</div>';

    var cols = [
      { key: 'name', label: 'محله', cls: 'col-name' },
      { key: 'meanJv', label: 'میانگین امتیاز مشارکت', sub: 'از ۱۰۰' },
      { key: 'elite80', label: 'فرصت‌های ۸۰+', sub: 'قطعه واجد شرایط' },
      { key: 'aggCount', label: 'بسته‌های تجمیعی', sub: 'منتخب' },
      { key: 'coveragePct', label: 'پوشش parcel1', sub: 'مساحت قطعات / محله' },
      { key: 'growthPct', label: 'جمعیت ۱۳۹۰ → ۱۳۹۵', sub: 'تغییر ٪' },
      { key: 'dominantZone', label: 'پهنه غالب', sub: 'کد ۱۴۰۰' },
      { key: 'lmCount', label: 'برج شاخص', sub: 'از ۲۲۴' }
    ];
    h += '<div class="hoods-table-wrap"><table class="hoods-table"><thead><tr>';
    cols.forEach(function (c) {
      var on = sort.key === c.key;
      var arrow = on ? (sort.dir < 0 ? '↓' : '↑') : '↕';
      h += '<th class="' + (c.cls || '') + (on ? ' on' : '') + '"><button type="button" class="h-sort" data-key="' + c.key + '" title="مرتب‌سازی بر اساس ' + esc(c.label) + '">' +
        '<span>' + c.label + '</span>' + (c.sub ? '<small>' + c.sub + '</small>' : '') + '<em class="h-arrow">' + arrow + '</em></button></th>';
    });
    h += '</tr></thead><tbody>';
    H.forEach(function (x) {
      var zero = x.coverageFlag || x.coveragePct === 0;
      h += '<tr class="h-row" data-ci="' + x.i + '" tabindex="0" title="پرواز سه‌بعدی به محله ' + esc(x.name) + '">';
      h += '<td class="col-name"><b>' + esc(x.name) + '</b>' + (zero ? '<span class="cov-zero sm">۰٪ پوشش</span>' : '') + '</td>';
      // mean JV
      if (x.meanJv == null) h += '<td class="h-num"><span class="h-dash">—</span></td>';
      else h += '<td class="h-num"><span class="h-v">' + FMT.score(x.meanJv) + '</span><span class="h-bar"><i style="width:' + clamp(x.meanJv, 0, 100) + '%;background:linear-gradient(90deg,#e0902a,#fbbf24)"></i></span></td>';
      // elite80
      h += '<td class="h-num"><span class="h-v">' + fmt(x.elite80) + '</span><span class="h-bar"><i style="width:' + clamp(x.elite80 / maxEl * 100, 0, 100) + '%;background:#2dd4a7"></i></span></td>';
      // agg
      h += '<td class="h-num"><span class="h-v">' + fmt(x.aggCount) + '</span><span class="h-bar"><i style="width:' + clamp(x.aggCount / maxAgg * 100, 0, 100) + '%;background:#38bdf8"></i></span></td>';
      // coverage
      if (zero) h += '<td class="h-num h-zero"><span class="cov-zero">۰٪ پوشش داده</span><small>' + fmt(x.parcelAreaHa, 1) + ' از ' + fmt(x.areaHa, 1) + ' هکتار</small></td>';
      else h += '<td class="h-num"><span class="h-v">' + fmt(x.coveragePct, 1) + '<small>٪</small></span><span class="h-sub">' + fmt(x.parcelAreaHa, 1) + ' از ' + fmt(x.areaHa, 1) + ' هکتار</span><span class="h-bar"><i style="width:' + clamp(x.coveragePct / 100 * 100, 0, 100) + '%;background:#a78bfa"></i></span></td>';
      // population
      var up = (x.growthPct || 0) >= 0;
      h += '<td class="h-num h-pop"><span class="h-v" dir="ltr">' + fmt(x.pop90) + ' → ' + fmt(x.pop95) + '</span>' +
        '<span class="growth-chip ' + (up ? 'up' : 'down') + '">' + (up ? '▲ +' : '▼ −') + fmt(Math.abs(x.growthPct || 0), 1) + '٪</span></td>';
      // dominant zone
      h += '<td class="h-zone"><bdi dir="ltr" class="zc-chip">' + esc(x.dominantZone || '—') + '</bdi><small>' + esc((x.dominantDesc || '').slice(0, 24)) + '</small></td>';
      // landmarks
      h += '<td class="h-num"><span class="h-v">' + fmt(x.lmCount) + '</span><span class="h-bar"><i style="width:' + clamp(x.lmCount / maxLm * 100, 0, 100) + '%;background:#fb7185"></i></span></td>';
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="hoods-foot-note"><b>روش:</b> «میانگین امتیاز مشارکت» روی قطعات مسکونی R/M با مساحت ≥۲۵۰ م² داخل محدوده رسمی · «فرصت ۸۰+» تعداد قطعات واجد شرایط با امتیاز ≥۸۰ · «بسته‌های تجمیعی» بسته‌های منتخب صادرشده در هر محله · «پوشش parcel1» نسبت مساحت قطعات به مساحت محله (اقدسیه و ازگل در parcel1 قطعه ندارند؛ سوهانک نیز فقط ۰٫۵٪ پوشش دارد) · جمعیت از لایه communities · برج‌ها از ۲۲۴ برج شاخص (فرشته و کامرانیه ذیل الهیه/فرمانیه، آجودانیه ذیل اقدسیه). <b>روی هر ردیف بزنید تا دوربین سه‌بعدی به آن محله پرواز کند.</b></div>';
    h += mpDashHtml();
    body.innerHTML = h;
  }


  /* ------------------------------------------------------------------ *
   * 16.55) v5 — نمای «رشد و تحول محله‌ها (۱۳۹۰→۱۳۹۵)» — داده واقعی سرشماری
   * ------------------------------------------------------------------ */
  function setHoodsMode(mode) {
    state.hoodsMode = mode === 'growth' ? 'growth' : 'matrix';
    if (!$('hoods-modal').hidden || DASH) renderHoods();
  }
  function renderHoodsGrowth(body) {
    var H = DASH.hoods.slice().sort(function (a, b) { return (b.growthPct || 0) - (a.growthPct || 0); });
    var maxAbs = Math.max.apply(null, H.map(function (x) { return Math.abs(x.growthPct || 0); })) || 1;
    var tot90 = (DASH.totals && DASH.totals.pop90 != null) ? DASH.totals.pop90 : H.reduce(function (t, x) { return t + (x.pop90 || 0); }, 0);
    var tot95 = (DASH.totals && DASH.totals.pop95 != null) ? DASH.totals.pop95 : H.reduce(function (t, x) { return t + (x.pop95 || 0); }, 0);
    var totGrowth = tot90 ? (tot95 - tot90) / tot90 * 100 : 0;
    var upN = H.filter(function (x) { return (x.growthPct || 0) > 0; }).length;
    var top = H[0], bot = H[H.length - 1];
    var h = '<div class="growth-summary">' +
      '<div class="hs-chip"><span>جمعیت منطقه ۱ · ۱۳۹۰ → ۱۳۹۵</span><b dir="ltr">' + fmt(tot90) + ' → ' + fmt(tot95) + '</b><span style="color:var(--emerald);font-weight:800" dir="ltr">+' + fmt(totGrowth, 1) + '٪ (' + fmt(tot95 - tot90) + ' نفر)</span></div>' +
      '<div class="hs-chip"><span>بیشترین رشد جمعیت (۱۳۹۰→۱۳۹۵)</span><b>' + esc(top.name) + ' <small dir="ltr">+' + fmt(top.growthPct, 1) + '٪</small></b></div>' +
      '<div class="hs-chip warn"><span>بیشترین کاهش جمعیت (۱۳۹۰→۱۳۹۵)</span><b>' + esc(bot.name) + ' <small dir="ltr">−' + fmt(Math.abs(bot.growthPct), 1) + '٪</small></b></div>' +
      '<div class="hs-chip"><span>محله‌های با رشد مثبت</span><b>' + fmt(upN) + ' <small>از ' + fmt(H.length) + ' محله</small></b></div>' +
      '</div>';
    h += '<div class="growth-list">';
    H.forEach(function (x, k) {
      var g = x.growthPct || 0, up = g >= 0;
      var w = clamp(Math.abs(g) / maxAbs * 100, 2, 100);
      var covZero = x.coverageFlag || x.coveragePct === 0;
      h += '<button type="button" class="gr-row" data-ci="' + x.i + '" title="پرواز سه‌بعدی به محله ' + esc(x.name) + '">' +
        '<span class="gr-rank">' + fmt(k + 1) + '</span>' +
        '<span class="gr-name">' + esc(x.name) + '<small>' + (covZero ? '⚠ بدون پوشش parcel1' : 'پوشش parcel1: ' + fmt(x.coveragePct, 1) + '٪') + '</small></span>' +
        '<span class="gr-bar-wrap"><span class="gr-bar-track"><i class="gr-bar-fill ' + (up ? 'up' : 'down') + '" style="width:' + w + '%"></i></span></span>' +
        '<span class="gr-pct ' + (up ? 'up' : 'down') + '">' + (up ? '▲ +' : '▼ −') + fmt(Math.abs(g), 1) + '٪</span>' +
        '<span class="gr-pop">' + fmt(x.pop90) + ' → ' + fmt(x.pop95) + '<small>' + (up ? '+' : '−') + fmt(Math.abs(x.growthAbs || 0)) + ' نفر</small></span>' +
        '<span class="gr-zone"><b dir="ltr">' + esc(x.dominantZone || '—') + '</b> ' + esc((x.dominantDesc || '').slice(0, 28)) + ' · ' + fmt(x.dominantShare, 1) + '٪<small>' + esc((x.topZones || '').slice(0, 46)) + '</small></span>' +
        '</button>';
    });
    h += '</div>';
    h += '<div class="growth-foot-note"><b>داده واقعی و بدون برون‌یابی:</b> جمعیت ۱۳۹۰ و ۱۳۹۵ مستقیماً از لایه communities (سرشماری رسمی) است و هیچ عدد یا پیش‌بینی پس از ۱۳۹۵ در این نمودار وجود ندارد. «پهنه غالب» کد پهنه‌بندی ۱۴۰۰ فعلی است — سری زمانی پهنه‌بندی در آرشیو نیست، پس این ستون «تغییر پهنه در بازه» را ادعا نمی‌کند و فقط ترکیب غالب امروز محله را نشان می‌دهد. محله‌هایی که با «⚠ بدون پوشش parcel1» مشخص‌اند (اقدسیه، ازگل) در لایه قطعات داده ندارند. روی هر ردیف بزنید تا دوربین سه‌بعدی به آن محله پرواز کند و بازرس محله باز شود.</div>';
    body.innerHTML = h;
  }

  /* ------------------------------------------------------------------ *
   * 16.6) v3 — تور سینمایی هوایی سه‌بعدی
   * ------------------------------------------------------------------ */
  function openTourPicker() {
    var p = $('tour-picker'); if (!p) return;
    if (state.tour) return;
    if (!TOURS) { toast('تورهای هوایی در حال بارگذاری هستند — یک لحظه بعد دوباره بزنید'); return; }
    $('hoods-modal').hidden = true;
    var h = '<div class="tour-list">';
    TOURS.tours.forEach(function (t, i) {
      var ms = t.stops.reduce(function (s, x) { return s + (x.dwell || 9000); }, 0);
      h += '<button type="button" class="tour-pick" data-t="' + i + '">' +
        '<span class="tour-pick-ico">' + fmt(i + 1) + '</span>' +
        '<span class="tour-pick-main"><b>' + esc(t.title) + '</b><span>' + esc(t.desc) + '</span>' +
        '<small>' + fmt(t.stops.length) + ' ایستگاه · حدود ' + fmt(Math.round(ms / 60000 * 10) / 10, 1) + ' دقیقه</small></span>' +
        '<span class="tour-pick-go">شروع ‹</span></button>';
    });
    h += '</div><div class="note" style="margin-top:10px">در طول تور با کشیدن نقشه، اسکرول یا کلید Esc خارج می‌شوید. همه ایستگاه‌ها از داده‌های واقعی همین بسته (برج‌ها، فرصت‌ها و بسته‌های تجمیعی) ساخته شده‌اند.</div>';
    $('tour-picker-body').innerHTML = h;
    p.hidden = false;
  }
  function tourPadding() {
    if (isMobile()) return { top: 68, bottom: 236, left: 10, right: 10 };
    return { top: 92, bottom: 196, left: state.drawer === 'inspector' ? 452 : 26, right: 26 };
  }
  function clearTourHighlight() {
    var t = state.tour; if (!t || !t.hl) return;
    if (t.hl.type === 'aggregation') {
      setFS('aggregation', t.hl.id, { selected: false });
      (t.hl.members || []).forEach(function (m) { setFS('parcel', m, { selected: false }); });
    } else if (t.hl.type === 'parcel') setFS('parcel', t.hl.id, { selected: false });
    else if (t.hl.type === 'landmark') { var mk = state.lmMarkers[t.hl.id]; if (mk) mk.classList.remove('sel'); }
    t.hl = null;
  }
  function applyStopHighlight(stop) {
    var t = state.tour; clearTourHighlight(); clearBeacon();
    if (stop.kind === 'cluster') {
      if (!state.layers.agg) setLayer('agg', true);
      var c = AGG.clusters[stop.ref];
      if (c) {
        setFS('aggregation', stop.ref, { selected: true });
        c.members.forEach(function (m) { setFS('parcel', m, { selected: true }); });
        t.hl = { type: 'aggregation', id: stop.ref, members: c.members };
        placeBeacon(c.lon, c.lat, c.id + ' · ' + FMT.areaTxt(c.area));
      }
    } else if (stop.kind === 'parcel') {
      setFS('parcel', stop.ref, { selected: true });
      t.hl = { type: 'parcel', id: stop.ref };
      placeBeacon(stop.center[0], stop.center[1], '');
    } else if (stop.kind === 'landmark') {
      var mk = state.lmMarkers[stop.ref]; if (mk) mk.classList.add('sel');
      var l = CORE.landmarks[stop.ref];
      placeBeacon(l.lon, l.lat, '');
      t.hl = { type: 'landmark', id: stop.ref };
    }
  }
  function updatePauseBtn() {
    var t = state.tour, b = $('tour-pause'); if (!t || !b) return;
    if (t.ended) { b.textContent = 'پایان'; b.disabled = true; }
    else { b.disabled = false; b.textContent = t.playing ? 'توقف' : 'ادامه'; b.classList.toggle('on', t.playing); }
  }
  function barFrac() {
    var b = $('tour-bar-fill'); if (!b) return 0;
    var p = b.parentElement.getBoundingClientRect().width;
    return p ? Math.max(0, Math.min(1, b.getBoundingClientRect().width / p)) : 0;
  }
  function startTourTimer(ms) {
    var t = state.tour; clearTimeout(t.timer);
    t.timer = setTimeout(function () { tourTimerEnd(); }, ms);
  }
  function tourTimerEnd() {
    var t = state.tour; if (!t) return;
    var tour = TOURS.tours[t.ti];
    if (t.si < tour.stops.length - 1) gotoStop(t.si + 1);
    else {
      t.ended = true; t.playing = false; updatePauseBtn();
      var b = $('tour-bar-fill'); b.style.transition = 'none'; b.style.width = '100%';
    }
  }
  function gotoStop(si) {
    var t = state.tour; if (!t) return;
    var tour = TOURS.tours[t.ti], stop = tour.stops[si];
    if (!stop) return;
    t.si = si; t.ended = false;
    clearTimeout(t.timer);
    $('tour-progress').textContent = 'ایستگاه ' + fmt(si + 1) + ' از ' + fmt(tour.stops.length);
    $('tour-tour-name').textContent = tour.title;
    $('tour-title').textContent = stop.title;
    $('tour-text').textContent = stop.text;
    $('tour-next').disabled = si >= tour.stops.length - 1;
    $('tour-prev').disabled = si <= 0;
    var bar = $('tour-bar-fill');
    bar.style.transition = 'none'; bar.style.width = '0%'; void bar.offsetWidth;
    t.dwell = stop.dwell || 9000;
    if (t.playing) { bar.style.transition = 'width ' + t.dwell + 'ms linear'; bar.style.width = '100%'; }
    else { t.remain = t.dwell; bar.style.width = '0%'; }
    applyStopHighlight(stop);
    map.flyTo({ center: stop.center, zoom: stop.zoom, pitch: stop.pitch, bearing: stop.bearing, padding: tourPadding(), speed: 0.62, curve: 1.32, duration: 3900, essential: true });
    scheduleLabelLayout();
    if (t.playing) startTourTimer(t.dwell);
    updatePauseBtn();
    startTourLoop();
  }
  function pauseTour() {
    var t = state.tour; if (!t || t.ended) return;
    var bar = $('tour-bar-fill');
    if (t.playing) {
      clearTimeout(t.timer);
      var frac = barFrac();
      t.remain = Math.max(700, t.dwell * (1 - frac));
      t.playing = false;
      bar.style.transition = 'none'; bar.style.width = (frac * 100) + '%';
    } else {
      t.playing = true;
      bar.style.transition = 'width ' + t.remain + 'ms linear'; bar.style.width = '100%';
      startTourTimer(t.remain);
    }
    updatePauseBtn();
    startTourLoop();
  }
  function tourNext() {
    var t = state.tour; if (!t) return;
    if (t.si < TOURS.tours[t.ti].stops.length - 1) gotoStop(t.si + 1);
  }
  function tourPrev() {
    var t = state.tour; if (!t) return;
    if (t.si > 0) gotoStop(t.si - 1);
  }
  function startTourLoop() {
    if (state.tourRaf) return;
    state.tourLast = performance.now();
    function step(now) {
      state.tourRaf = 0;
      var t = state.tour; if (!t) return;
      var dt = Math.min(64, now - state.tourLast); state.tourLast = now;
      if (t.playing && !map.isMoving()) { try { map.rotateTo(map.getBearing() + dt * 0.006, { duration: 0 }); } catch (e) { } }
      state.tourRaf = requestAnimationFrame(step);
    }
    state.tourRaf = requestAnimationFrame(step);
  }
  function startTour(ti) {
    if (!TOURS) return;
    var tour = TOURS.tours[ti]; if (!tour) return;
    if (state.tour) exitTour(true);
    if (state.drawer) closeDrawer();
    clearSim();
    $('hoods-modal').hidden = true; $('tour-picker').hidden = true;
    setOrbit(false); clearHover();
    state.tour = { ti: ti, si: -1, playing: true, timer: 0, remain: 0, dwell: 0, hl: null, ended: false };
    document.body.classList.add('touring');
    $('tour-card').hidden = false;
    gotoStop(0);
  }
  function exitTour(silent) {
    var t = state.tour; if (!t) return;
    clearTimeout(t.timer);
    if (state.tourRaf) { cancelAnimationFrame(state.tourRaf); state.tourRaf = 0; }
    clearTourHighlight(); clearBeacon();
    state.tour = null;
    $('tour-card').hidden = true;
    document.body.classList.remove('touring');
    if (!silent) toast('تور هوایی پایان یافت');
  }

  /* ------------------------------------------------------------------ *
   * 16.7) v3 — برچسب‌ها (جلوگیری از تداخل)، موبایل و UI کمکی
   * ------------------------------------------------------------------ */
  function layoutLabels() {
    if (!map) return;
    var items = [];
    CORE.landmarks.forEach(function (l, i) {
      var mk = state.lmMarkers[i]; if (!mk) return;
      var lb = mk.querySelector('.lm-label'); if (!lb) return;
      var cs = getComputedStyle(lb);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      var r = lb.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
      var sel = mk.classList.contains('sel');
      var pr = (sel ? 1e6 : 0) + 1200 + (l.height || 0) * 20 + (l.accuracy === 'exact' ? 6 : 0) + (mk.classList.contains('minor') ? 0 : 300);
      items.push({ el: lb, r: r, pr: pr, fixed: sel });
    });
    document.querySelectorAll('.comm-label').forEach(function (el) {
      if (getComputedStyle(el).display === 'none') return;
      var r = el.getBoundingClientRect(); if (r.width < 2) return;
      items.push({ el: el, r: r, pr: 300 + (+el.dataset.prio || 0), fixed: false });
    });
    if (document.body.classList.contains('road-labels')) {
      document.querySelectorAll('.road-label').forEach(function (el) {
        if (getComputedStyle(el).display === 'none') return;
        var r = el.getBoundingClientRect(); if (r.width < 2) return;
        items.push({ el: el, r: r, pr: 100, fixed: false });
      });
    }
    items.sort(function (a, b) { return b.pr - a.pr; });
    var acc = [];
    items.forEach(function (it) {
      var r = it.r, pad = 3, hit = false;
      if (!it.fixed) {
        for (var k = 0; k < acc.length; k++) {
          var q = acc[k];
          if (r.left - pad < q.right && r.right + pad > q.left && r.top - pad < q.bottom && r.bottom + pad > q.top) { hit = true; break; }
        }
      }
      if (hit) it.el.classList.add('lbl-cull');
      else { it.el.classList.remove('lbl-cull'); acc.push(r); }
    });
  }
  function scheduleLabelLayout() {
    if (state.lblRaf) return;
    state.lblRaf = requestAnimationFrame(function () { state.lblRaf = 0; try { layoutLabels(); } catch (e) { } });
  }
  function syncMobileUi() {
    var inp = $('search-input'); if (!inp) return;
    inp.placeholder = isMobile() ? 'جستجو...' : 'جستجوی محله، برج، معبر یا کد ۱۱ رقمی پلاک…';
  }

  /* ------------------------------------------------------------------ *
   * 17) اتصال رخدادهای رابط کاربری
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ *
   * v6.1 — شیت‌های لمسی موبایل: دسته کشیدن + بستن با کشیدن به پایین
   * ------------------------------------------------------------------ */
  function isMobileSheet() {
    try { return window.matchMedia('(max-width: 900px)').matches; } catch (e) { return window.innerWidth <= 900; }
  }
  function initSheetUI() {
    ['inspector', 'opps-panel', 'shortlist-panel'].forEach(function (id) {
      var el = $(id); if (!el || el.querySelector('.sheet-grab')) return;
      var g = document.createElement('div');
      g.className = 'sheet-grab';
      g.setAttribute('aria-hidden', 'true');
      g.innerHTML = '<span></span>';
      el.insertBefore(g, el.firstChild);
      var drag = false, y0 = 0, dy = 0;
      g.addEventListener('pointerdown', function (e) {
        if (!isMobileSheet()) return;
        drag = true; y0 = e.clientY; dy = 0;
        el.style.transition = 'none';
        try { g.setPointerCapture(e.pointerId); } catch (err) { }
      });
      g.addEventListener('pointermove', function (e) {
        if (!drag) return;
        dy = Math.max(0, e.clientY - y0);
        el.style.transform = 'translateY(' + dy + 'px)';
      });
      function endDrag() {
        if (!drag) return;
        drag = false;
        el.style.transition = '';
        el.style.transform = '';
        if (dy > 90) closeDrawer();
        dy = 0;
      }
      g.addEventListener('pointerup', endDrag);
      g.addEventListener('pointercancel', endDrag);
    });
    /* داک کنترل هم در موبایل با دسته خودش (dock-grab) کشیده می‌شود؛ فقط دسته‌اش را بزرگ‌تر می‌کنیم */
  }
  window.__zdSheetUI = initSheetUI;

  function wireUi() {
    // تم
    $('btn-theme').addEventListener('click', function () { setTheme(state.theme === 'dark' ? 'light' : 'dark'); });
    // داک
    $('dock-close').addEventListener('click', function () {
      if (isMobile()) document.body.classList.remove('dock-open', 'dock-expanded'); else document.body.classList.add('dock-closed');
    });
    $('basemap-grid').addEventListener('click', function (e) {
      var b = e.target.closest('.bm-btn'); if (b) setBasemap(b.dataset.bm);
    });
    $('tile-status').addEventListener('click', function () {
      if ($('tile-status').classList.contains('err')) { setBasemap('offline'); toast('به حالت برداری آفلاین سوئیچ شد'); }
    });
    $('color-modes').addEventListener('click', function (e) {
      var b = e.target.closest('.seg-btn'); if (b) setColorMode(b.dataset.mode);
    });
    var bfEl = $('built-filter');
    if (bfEl) bfEl.addEventListener('click', function (e) {
      var b = e.target.closest('.bf-chip'); if (b) setBuiltFilter(b.dataset.bf);
    });
    var rmBtn = $('rm-toggle');
    if (rmBtn) rmBtn.addEventListener('click', function () { setRmOnly(!state.rmOnly); });
    var ofRm = $('of-rm');
    if (ofRm) ofRm.addEventListener('click', function () { setRmOnly(!state.rmOnly); });
    var blCb = $('tgl-baselabels');
    if (blCb) blCb.addEventListener('change', function () { setBasemapLabels(blCb.checked, true); });
    $('layer-toggles').addEventListener('change', function (e) {
      var c = e.target.closest('input[data-layer]'); if (c) setLayer(c.dataset.layer, c.checked);
    });
    // دوربین
    $('ctl-compass').addEventListener('click', function () { map.easeTo({ bearing: 0, pitch: state.is3D ? 56 : 0, duration: 700, essential: true }); });
    $('ctl-zoom-in').addEventListener('click', function () { map.zoomIn({ duration: 350 }); });
    $('ctl-zoom-out').addEventListener('click', function () { map.zoomOut({ duration: 350 }); });
    $('ctl-3d').addEventListener('click', function () { set3D(!state.is3D); });
    $('ctl-orbit').addEventListener('click', function () { setOrbit(!state.orbit); });
    $('ctl-reset').addEventListener('click', function () { setOrbit(false); fitDistrict(true); });
    $('cam-tilt').addEventListener('click', function () { set3D(true); });
    $('cam-2d').addEventListener('click', function () { set3D(false); });
    $('cam-rot-r').addEventListener('click', function () { rotateBy(30); });
    $('cam-orbit').addEventListener('click', function () { setOrbit(!state.orbit); });
    $('cam-reset').addEventListener('click', function () { setOrbit(false); fitDistrict(true); });
    // v3: داشبورد محله‌ها و تور هوایی
    $('btn-hoods').addEventListener('click', openHoods);
    $('hoods-close').addEventListener('click', closeHoods);
    $('hoods-modal').addEventListener('click', function (e) { if (e.target === $('hoods-modal')) closeHoods(); });
    var htabs = $('hoods-tabs');
    if (htabs) htabs.addEventListener('click', function (e) {
      var b = e.target.closest('.ht-btn'); if (b) setHoodsMode(b.dataset.hm);
    });
    $('hoods-body').addEventListener('click', function (e) {
      var sb = e.target.closest('.h-sort');
      if (sb) {
        var k = sb.dataset.key;
        if (state.hoodsSort.key === k) state.hoodsSort.dir = -state.hoodsSort.dir;
        else { state.hoodsSort.key = k; state.hoodsSort.dir = (k === 'name' || k === 'dominantZone') ? 1 : -1; }
        renderHoods(); return;
      }
      var row = e.target.closest('.h-row, .gr-row');
      if (row) {
        var ci = +row.dataset.ci;
        closeHoods();
        selectCommunity(ci, { fly: true });
        toast('پرواز سه‌بعدی به محله ' + CORE.communities.features[ci].properties.name);
      }
    });
    $('hoods-body').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.closest('.h-row')) e.target.closest('.h-row').click();
    });
    $('btn-tour').addEventListener('click', openTourPicker);
    $('tour-picker-close').addEventListener('click', function () { $('tour-picker').hidden = true; });
    $('tour-picker').addEventListener('click', function (e) { if (e.target === $('tour-picker')) $('tour-picker').hidden = true; });
    $('tour-picker-body').addEventListener('click', function (e) {
      var b = e.target.closest('.tour-pick'); if (b) startTour(+b.dataset.t);
    });
    $('tour-prev').addEventListener('click', tourPrev);
    $('tour-next').addEventListener('click', tourNext);
    $('tour-pause').addEventListener('click', pauseTour);
    $('tour-exit').addEventListener('click', function () { exitTour(false); });
    $('tour-exit-x').addEventListener('click', function () { exitTour(false); });

    // کشوها
    $('btn-opps').addEventListener('click', openOpps);
    $('btn-shortlist').addEventListener('click', openShortlist);
    $('opps-close').addEventListener('click', closeDrawer);
    $('shortlist-close').addEventListener('click', closeDrawer);
    $('insp-close').addEventListener('click', closeDrawer);
    $('insp-back').addEventListener('click', backFromInspector);
    // موبایل
    $('mobile-bar').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]'); if (!b) return;
      var act = b.dataset.act;
      if (act === 'dock') {
        if (state.drawer) { closeDrawer(); }
        document.body.classList.toggle('dock-open');
        if (!document.body.classList.contains('dock-open')) document.body.classList.remove('dock-expanded');
      } else if (act === 'opps') openOpps();
      else if (act === 'shortlist') openShortlist();
      else if (act === 'hoods') openHoods();
      else if (act === 'tour') openTourPicker();
    });
    window.addEventListener('resize', debounce(function () { syncMobileUi(); scheduleLabelLayout(); }, 120));
    // مودال
    $('btn-info').addEventListener('click', function () { renderInfo(); $('info-modal').hidden = false; });
    $('info-close').addEventListener('click', function () { $('info-modal').hidden = true; });
    $('info-modal').addEventListener('click', function (e) { if (e.target === $('info-modal')) $('info-modal').hidden = true; });
    // keyboard
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('search-input').focus(); }
      else if (e.key === 'Escape') {
        if (state.tour) exitTour(false);
        else if (!$('pitch-modal').hidden) closePitch();
        else if (!$('hoods-modal').hidden) closeHoods();
        else if (!$('tour-picker').hidden) $('tour-picker').hidden = true;
        else if (!$('info-modal').hidden) $('info-modal').hidden = true;
        else if (!$('search-results').hidden) $('search-results').hidden = true;
        else if (state.drawer) closeDrawer();
      } else if (e.key === '3' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { set3D(true); }
      else if (e.key === '2' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { set3D(false); }
    });
    wirePitch();
    v51WireUi();
    try { initSheetUI(); } catch (e) { console.warn('sheet ui', e); }
  }

  /* ------------------------------------------------------------------ *
   * 17.5) v4 — لینک‌های اشتراکی (Deep Links) و همگام‌سازی URL
   * ------------------------------------------------------------------ */
  function parseUrlState() {
    var out = {};
    try {
      var q = new URLSearchParams(location.search || '');
      out.mode = q.get('mode'); out.bf = q.get('bf'); out.rm = q.get('rm');
      out.parcel = q.get('parcel'); out.agg = q.get('agg'); out.tower = q.get('tower'); out.hood = q.get('hood');
    } catch (e) { }
    return out;
  }
  function normModeParam(v) {
    var m = String(v || '').toLowerCase();
    if (m === 'zoning' || m === 'zone') return 'zone';
    if (m === 'jv' || m === 'area' || m === 'built') return m;
    return '';
  }
  function applyUrlPreMap() {
    var u = parseUrlState();
    var m = normModeParam(u.mode);
    if (m) state.colorMode = m;
    if (u.bf && BUILT_FILTER_KEYS.indexOf(u.bf) >= 0) state.builtFilter = u.bf;
    if (u.rm === '0' || u.rm === 'false') state.rmOnly = false;
    else if (u.rm === '1' || u.rm === 'true') state.rmOnly = true;
    return u;
  }
  function findParcelByParam(v) {
    if (v == null || v === '' || !P) return -1;
    var s = toAsciiDigits(String(v)).trim();
    if (!s) return -1;
    if (P.byLp.has(s)) return P.byLp.get(s);
    if (/^\d+$/.test(s)) {
      var num = +s;
      if (P.idMap.has(num)) return P.idMap.get(num);
      if (num >= 0 && num < P.n && s.length >= 6) return num;
    }
    var key = norm(s);
    if (key) { for (var i = 0; i < P.n; i++) { if (norm(P.lpCodes[i]) === key) return i; } }
    return -1;
  }
  function findAggByParam(v) {
    if (v == null || v === '' || !AGG) return -1;
    var s = String(v).trim().toUpperCase().replace(/^AGG[_-]?/, 'AGG-');
    for (var i = 0; i < AGG.clusters.length; i++) {
      if (AGG.clusters[i].id.toUpperCase() === s) return i;
    }
    if (/^\d+$/.test(s)) {
      var n = +s;
      var idp = 'AGG-' + pad(n, 3);
      for (i = 0; i < AGG.clusters.length; i++) if (AGG.clusters[i].id.toUpperCase() === idp) return i;
      if (n >= 0 && n < AGG.clusters.length) return n;
    }
    return -1;
  }
  function findTowerByParam(v) {
    if (v == null || v === '') return -1;
    var s = toAsciiDigits(String(v)).trim();
    if (/^\d+$/.test(s)) {
      var n = +s;
      if (n >= 0 && n < CORE.landmarks.length) return n;
      return -1;
    }
    var key = norm(s);
    if (!key) return -1;
    for (var i = 0; i < CORE.landmarks.length; i++) {
      var l = CORE.landmarks[i];
      if (norm(l.name) === key || (l.latin && norm(l.latin) === key)) return i;
    }
    for (i = 0; i < CORE.landmarks.length; i++) {
      if (norm(CORE.landmarks[i].name).indexOf(key) >= 0) return i;
    }
    return -1;
  }
  function findHoodByParam(v) {
    if (v == null || v === '') return -1;
    var s = toAsciiDigits(String(v)).trim();
    if (/^\d+$/.test(s)) { var n = +s; if (n >= 0 && n < CORE.communities.features.length) return n; }
    var key = norm(s);
    if (!key) return -1;
    var i, feats = CORE.communities.features;
    for (i = 0; i < feats.length; i++) {
      var p = feats[i].properties;
      if (norm(p.name) === key || (p.name_en && norm(p.name_en) === key)) return i;
    }
    for (i = 0; i < feats.length; i++) {
      var q = feats[i].properties;
      if (norm(q.name).indexOf(key) >= 0 || (q.name_en && norm(q.name_en).indexOf(key) >= 0)) return i;
    }
    return -1;
  }
  function shareQueryFor(kind, id) {
    var parts = ['mode=' + (state.colorMode === 'zone' ? 'zoning' : state.colorMode)];
    if (state.builtFilter !== 'all') parts.push('bf=' + state.builtFilter);
    parts.push('rm=' + (state.rmOnly ? '1' : '0'));
    if (kind === 'parcel' && id != null) parts.push('parcel=' + parcelCode(id));
    else if (kind === 'aggregation' && id != null && AGG) parts.push('agg=' + encodeURIComponent(AGG.clusters[id].id));
    else if (kind === 'landmark' && id != null) parts.push('tower=' + id);
    else if (kind === 'community' && id != null) parts.push('hood=' + encodeURIComponent(CORE.communities.features[id].properties.name));
    return parts.join('&');
  }
  function buildShareUrl(kind, id) {
    var base;
    try {
      if (location.protocol === 'http:' || location.protocol === 'https:') base = location.origin + location.pathname;
      else base = String(location.href).split('?')[0].split('#')[0];
    } catch (e) { base = String(location.href).split('?')[0]; }
    return base + '?' + shareQueryFor(kind, id);
  }
  function syncUrl() {
    if (!state.urlReady) return;
    try {
      var kind = null, id = null;
      if (state.drawer === 'inspector' && state.sel) { kind = state.sel.type; id = state.sel.id; }
      if (kind === 'building' || kind === 'zoning') { kind = null; id = null; }
      var q = shareQueryFor(kind, id);
      var base = String(location.href).split('?')[0].split('#')[0];
      var next = base + '?' + q;
      if (location.href !== next) history.replaceState(null, '', next);
    } catch (e) { /* file:// یا origin محدود — بی‌صدا نادیده گرفته می‌شود */ }
  }
  function applyUrlTarget(u) {
    u = u || parseUrlState();
    if (u.parcel != null && u.parcel !== '') { var pi = findParcelByParam(u.parcel); if (pi >= 0) { selectParcel(pi, { fly: true }); return 'parcel'; } }
    if (u.agg != null && u.agg !== '') { var ai = findAggByParam(u.agg); if (ai >= 0) { if (!state.layers.agg) setLayer('agg', true); selectAgg(ai, { fly: true }); return 'aggregation'; } }
    if (u.tower != null && u.tower !== '') { var ti = findTowerByParam(u.tower); if (ti >= 0) { selectLandmark(ti, { fly: true }); return 'landmark'; } }
    if (u.hood != null && u.hood !== '') { var hi = findHoodByParam(u.hood); if (hi >= 0) { selectCommunity(hi, { fly: true }); return 'community'; } }
    return '';
  }
  function setShareButton(kind, id, label) {
    var b = $('insp-share');
    if (!b) return;
    if (!kind || id == null) { b.hidden = true; b.onclick = null; setPitchButton(null); return; }
    b.hidden = false;
    b.title = 'کپی لینک مستقیم ' + (label || '') + ' — با بازشدن لینک، همین نقشه و بازرس باز می‌شود';
    b.onclick = function () {
      var url = buildShareUrl(kind, id);
      copyText(url).then(function (ok) {
        if (ok) toast('لینک مستقیم کپی شد!');
        else toast('کپی ناموفق بود — لینک: ' + url);
      });
    };
  }

  /* ------------------------------------------------------------------ *
   * 17.6) v4 — دستگیره کشیدن شیت موبایل (داک)
   * ------------------------------------------------------------------ */
  function wireDockGrab() {
    var g = $('dock-grab'); if (!g) return;
    var y0 = 0, dy = 0, drag = false;
    g.addEventListener('pointerdown', function (e) {
      drag = true; y0 = e.clientY; dy = 0;
      try { g.setPointerCapture(e.pointerId); } catch (err) { }
    });
    g.addEventListener('pointermove', function (e) { if (drag) dy = e.clientY - y0; });
    function endDrag() {
      if (!drag) return; drag = false;
      if (dy > 46) document.body.classList.remove('dock-open', 'dock-expanded');
      else if (dy < -34) document.body.classList.add('dock-expanded');
      else if (Math.abs(dy) < 6) document.body.classList.toggle('dock-expanded');
      dy = 0;
    }
    g.addEventListener('pointerup', endDrag);
    g.addEventListener('pointercancel', function () { drag = false; dy = 0; });
  }

  /* ------------------------------------------------------------------ *
   * 17.7) v5 — شبیه‌ساز ساخت سه‌بعدی (قبل/بعد) و مخروط ویوی شمالی
   * ------------------------------------------------------------------ */
  var NORTH_HALF_ANGLE = 28;   // درجه از شمال واقعی (ساعت‌گرد)
  var NORTH_REACH = 250;       // متر
  var AVG_UNIT_M2 = { R: 120, M: 95, S: 110, G: 110 };

  function destPoint(lon, lat, brgDeg, distM) {
    var ER = 6378137, d = distM / ER, th = brgDeg * Math.PI / 180;
    var p1 = lat * Math.PI / 180, l1 = lon * Math.PI / 180;
    var p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(th));
    var l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [l2 * 180 / Math.PI, p2 * 180 / Math.PI];
  }
  function bearingDist(lon0, lat0, lon, lat) {
    var kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    var dx = (lon - lon0) * kx, dy = (lat - lat0) * ky;
    return { dist: Math.sqrt(dx * dx + dy * dy), brg: Math.atan2(dx, dy) * 180 / Math.PI };
  }
  function ringCentroidOf(ring) {
    var a = 0, cx = 0, cy = 0, n = ring.length;
    if (n > 1 && ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1]) n--;
    if (n < 3) return [ring[0][0], ring[0][1]];
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var x0 = ring[j][0], y0 = ring[j][1], x1 = ring[i][0], y1 = ring[i][1];
      var f = x0 * y1 - x1 * y0; a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
    }
    if (Math.abs(a) < 1e-16) return [ring[0][0], ring[0][1]];
    return [cx / (3 * a), cy / (3 * a)];
  }
  function scaleRing(ring, anchor, s) {
    return ring.map(function (p) { return [anchor[0] + (p[0] - anchor[0]) * s, anchor[1] + (p[1] - anchor[1]) * s]; });
  }
  function polyOuter(g) {
    if (!g) return null;
    if (g.type === 'Polygon') return g.coordinates[0];
    if (g.type === 'MultiPolygon') return g.coordinates[0][0];
    return null;
  }
  function pointInRing(lon, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function synthParcelRect(i) {
    var w = P.attr.width[i] || Math.sqrt(P.attr.area[i] || 100), d = P.attr.depth[i] || w;
    var kx = 111320 * Math.cos(P.cy[i] * Math.PI / 180), ky = 110540;
    var hw = w / 2 / kx, hd = d / 2 / ky, cx = P.cx[i], cy = P.cy[i];
    return { _synth: true, type: 'Polygon', coordinates: [[[cx - hw, cy - hd], [cx + hw, cy - hd], [cx + hw, cy + hd], [cx - hw, cy + hd], [cx - hw, cy - hd]]] };
  }
  function getParcelPolygonEx(i) {
    try {
      if (map && map.getSource('parcels')) {
        var fs = map.querySourceFeatures('parcels', { sourceLayer: 'parcels' });
        for (var k = 0; k < fs.length; k++) {
          var f = fs[k];
          if (f.id === i && f.geometry && f.geometry.coordinates) {
            var r = polyOuter(f.geometry);
            if (r && r.length >= 4) return { geom: f.geometry, exact: true };
          }
        }
      }
    } catch (e) { }
    return { geom: synthParcelRect(i), exact: false };
  }
  function getParcelPolygon(i) { return getParcelPolygonEx(i).geom; }
  function clusterDominantRule(c) {
    var a = P.attr, rule = null;
    for (var k = 0; k < c.members.length; k++) {
      var m = c.members[k];
      if (CORE.zoningRules[a.zc[m]].code === c.zcode) { rule = CORE.zoningRules[a.zc[m]]; break; }
    }
    if (!rule) rule = CORE.zoningRules[a.zc[c.members[0]]];
    return rule;
  }
  function buildingsInside(ring) {
    var out = [];
    if (!B || !ring) return out;
    var a = B.attr;
    var minx = 999, miny = 999, maxx = -999, maxy = -999;
    for (var k = 0; k < ring.length; k++) { var p = ring[k]; if (p[0] < minx) minx = p[0]; if (p[0] > maxx) maxx = p[0]; if (p[1] < miny) miny = p[1]; if (p[1] > maxy) maxy = p[1]; }
    for (var i = 0; i < B.n; i++) {
      var lon = a.clon[i], lat = a.clat[i];
      if (lon < minx || lon > maxx || lat < miny || lat > maxy) continue;
      if (pointInRing(lon, lat, ring)) out.push(i);
    }
    return out;
  }
  function existingStatsForRing(ring) {
    var ids = buildingsInside(ring), footprint = 0, gross = 0, maxH = 0, maxFl = 0;
    if (B) {
      var ba = B.attr;
      for (var k = 0; k < ids.length; k++) {
        var bi = ids[k];
        footprint += ba.area[bi] || 0;
        gross += (ba.area[bi] || 0) * (ba.floors[bi] || 0);
        if ((ba.height[bi] || 0) > maxH) { maxH = ba.height[bi] || 0; maxFl = ba.floors[bi] || 0; }
      }
    }
    return { n: ids.length, ids: ids, footprint: footprint, gross: gross, maxH: maxH, maxFloors: maxFl };
  }
  function simAvgUnit(rule) { return AVG_UNIT_M2[rule && rule.group] || 110; }
  function simMetrics(s) {
    var floors = Math.max(1, s.floors);
    var h = 4.5 + Math.max(0, floors - 1) * 3.2;
    var footprint = s.area * (s.occ / 100);
    var gross = footprint * floors;
    var unit = simAvgUnit(s.rule);
    return { floors: floors, height: h, footprint: footprint, gross: gross, unit: unit, units: Math.round(gross / unit) };
  }
  function initSim(kind, id) {
    clearSim();
    if (!map || !P) return;
    var rule, area, center, geom, exact = true, hoodName = '';
    if (kind === 'parcel') {
      if (!(id >= 0 && id < P.n)) return;
      var a = P.attr;
      rule = CORE.zoningRules[a.zc[id]];
      area = a.area[id];
      center = [P.cx[id], P.cy[id]];
      var gx = getParcelPolygonEx(id);
      geom = gx.geom; exact = gx.exact;
      hoodName = CORE.hoodDict[a.hood[id]] || '';
    } else {
      var c = AGG && AGG.clusters[id]; if (!c) return;
      rule = clusterDominantRule(c);
      area = c.area;
      geom = c.geom;
      center = [c.lon, c.lat];
      hoodName = c.hood;
    }
    var ring = polyOuter(geom);
    if (!ring || ring.length < 4) { geom = synthParcelRect(kind === 'parcel' ? id : 0); exact = false; ring = polyOuter(geom); }
    var anchor = kind === 'parcel' ? [P.cx[id], P.cy[id]] : ringCentroidOf(ring);
    var ruleHasFixed = rule.fixed !== false && rule.floors != null;
    var baseFloors = clamp(Math.round(rule.floors == null ? 5 : rule.floors), 1, 18);
    var sliderMax = Math.min(baseFloors + 2, 20);
    var occ = clamp(rule.occ == null ? 40 : +rule.occ, 1, 90);
    var incentive = ruleIncentive(rule, area);
    state.sim = {
      kind: kind, id: id, hood: hoodName, rule: rule, ruleFixed: ruleHasFixed, incentive: incentive,
      on: false, before: false, cone: false,
      floors: baseFloors, baseFloors: baseFloors, sliderMin: 1, sliderMax: sliderMax,
      occ: occ, area: area, center: anchor, ring: ring, geom: geom, exact: exact,
      beforeStats: existingStatsForRing(ring), north: null, animId: 0, animToken: 0,
      hidOn: false
    };
  }
  /* در نمای «بعد»، بناهای موجود داخل محدوده (که تخریب می‌شوند) از لایه سه‌بعدی فیلتر می‌شوند تا حجم پیشنهادی واضح دیده شود */
  function applyGhostBuildingFilter(ids, hide) {
    if (!map || !map.getLayer('buildings-3d')) return;
    try {
      if (hide && ids && ids.length) map.setFilter('buildings-3d', ['!', ['in', ['id'], ['literal', ids]]]);
      else map.setFilter('buildings-3d', null);
    } catch (e) { console.warn('ghost building filter', e); }
  }
  function syncGhostBuildingFilter() {
    var s = state.sim;
    if (!s) { document.body.classList.remove('sim-after'); return; }
    var want = s.on && !s.before;
    document.body.classList.toggle('sim-after', !!want);
    var ids = (s.beforeStats && s.beforeStats.ids) || [];
    if (want) { applyGhostBuildingFilter(ids, true); s.hidOn = true; }
    else if (s.hidOn) { applyGhostBuildingFilter(ids, false); s.hidOn = false; }
  }
  function clearSim() {
    var s = state.sim;
    if (s) {
      if (s.animId) { try { cancelAnimationFrame(s.animId); } catch (e) { } s.animId = 0; }
      s.animToken = (s.animToken || 0) + 1;
      if (s.hidOn) applyGhostBuildingFilter(null, false);
    }
    state.sim = null;
    document.body.classList.remove('sim-after');
    try {
      if (map && map.getSource('ghost')) map.getSource('ghost').setData(EMPTY_FC);
      if (map && map.getSource('north-cone')) map.getSource('north-cone').setData(EMPTY_FC);
    } catch (e) { }
    v51ApplyBuildings(true);
  }
  function simSectionHtml() {
    var s = state.sim; if (!s) return '';
    return '<div class="sec sim-sec" id="sim-sec">' +
      '<div class="sec-title">شبیه‌سازی ساخت ۳ بعدی<small>قبل / بعد — مدل‌سازی حجمی (Massing)</small></div>' +
      '<div class="sim-card">' +
      '<div class="sim-head">' +
      '<button type="button" class="sim-toggle" id="sim-toggle" role="switch" aria-checked="false"><span class="sim-sw" aria-hidden="true"></span>شبیه‌سازی روی نقشه</button>' +
      '<button type="button" class="sim-ba" id="sim-ba" disabled title="تبدیل سریع بین وضعیت موجود و حجم پیشنهادی">نما: <b id="sim-ba-lbl">بعد (پیشنهاد)</b></button>' +
      '</div>' +
      '<div class="sim-rule"><b>ضابطه مبنا (شهریور ۱۳۹۸ · ' + esc(s.rule.cit || '') + '):</b> ' +
      (s.rule.fixed === false ? 'شرطی طبق طرح مصوب/ماده پنج — پیش‌فرض محافظه‌کارانه شبیه‌ساز' : ('حداکثر ' + fmt(s.rule.floors) + ' طبقه · ' + fmt(s.rule.occ) + '٪ سطح اشغال' + (s.rule.occLow != null ? ' (طبقات پایین تا ' + fmt(s.rule.occLow) + '٪)' : '') + ' · تراکم ' + fmt(s.rule.far * 100) + '٪ · حداقل قطعه ' + (s.rule.minArea == null ? '—' : fmt(s.rule.minArea) + ' م²') + ' · حداقل معبر ' + (s.rule.minRoad == null ? '—' : fmt(s.rule.minRoad) + ' م'))) +
      ' · طبقه همکف کاملاً پیلوت/مشاعات جزو طبقات شمرده نمی‌شود (بند ۲-۹)' +
      (s.incentive && s.incentive.ok ? ' · ★ واجد +۱ طبقه تشویقی ' + s.incentive.clause : '') + '</div>' +
      '<div class="sim-slider-row">' +
      '<label for="sim-floors">طبقات پیشنهادی: <b id="sim-floors-val"></b></label>' +
      '<input id="sim-floors" type="range" min="' + s.sliderMin + '" max="' + s.sliderMax + '" step="1" value="' + s.floors + '" disabled>' +
      '<div class="sim-scale"><span>۱</span><span class="sim-zoning-note">سقف پایه رسمی ' + fmt(s.baseFloors) + ' طبقه · اسلایدر تا ' + fmt(s.sliderMax) + ' (+۲ برای سناریو/تشویقی)</span><span>' + fmt(s.sliderMax) + '</span></div>' +
      '</div>' +
      '<div class="kv-grid sim-metrics" id="sim-metrics"></div>' +
      '<div class="sim-delta" id="sim-delta"></div>' +
      '<div class="sim-north">' +
      '<label class="sim-north-tgl disabled" id="sim-north-lbl"><input type="checkbox" id="sim-cone" disabled><span>مخروط ویوی شمالی (البرز) <small>زاویه ±۲۸° از شمال واقعی · برد ۲۵۰ متر — پس از فعال‌سازی شبیه‌سازی فعال می‌شود</small></span></label>' +
      '<div class="north-out" id="sim-north-out"></div>' +
      '</div>' +
      '</div>' +
      '<div class="calc-foot">مدل حجمی (Massing) نمایشی است: سطح پلان بر پایه سطح اشغال برآوردی پهنه ' + esc(s.rule.code) + ' (' + fmt(s.occ) + '٪) و ارتفاع هر طبقه ۳٫۲ متر + ۴٫۵ متر پایه فرض شده؛ عقب‌نشینی طبقات بالا (پلکانی) نمایشی است و در متراژ اثر ندارد. ' +
      'این ارقام «برآورد تحلیلی» است، نه مجوز ساخت؛ دستور نقشه شهرداری و ضوابط دقیق پهنه لازم است.</div>' +
      '</div>';
  }
  function refreshNorth(s) {
    if (!s) return null;
    if (!s.cone || !s.on) { s.north = null; return null; }
    if (!B || !s.center) { s.north = null; return null; }
    var lon0 = s.center[0], lat0 = s.center[1], m = simMetrics(s), H = m.height;
    var ba = B.attr, total = 0, taller = 0, top = null, obst = null;
    var own = {};
    ((s.beforeStats && s.beforeStats.ids) || []).forEach(function (x) { own[x] = 1; });
    for (var i = 0; i < B.n; i++) {
      if (own[i]) continue; // بناهای داخل محدوده پروژه (تخریب‌شدنی) مانع محسوب نمی‌شوند
      var bd = bearingDist(lon0, lat0, ba.clon[i], ba.clat[i]);
      if (bd.dist < 0.5 || bd.dist > NORTH_REACH) continue;
      if (Math.abs(bd.brg) > NORTH_HALF_ANGLE) continue;
      var h = ba.height[i] || 0;
      total++;
      if (h >= H) taller++;
      var cand = { i: i, dist: bd.dist, brg: bd.brg, h: h, floors: ba.floors[i] || 0 };
      if (!top || h > top.h || (h === top.h && bd.dist < top.dist)) top = cand;
      var eye = H * 0.55;
      cand.ang = Math.atan2(h - eye, Math.max(5, bd.dist)) * 180 / Math.PI;
      if (!obst || cand.ang > obst.ang) obst = cand;
    }
    var reach = top ? top.h / H : 0;
    var status = !top ? 'open' : (reach >= 1 ? 'blocked' : (reach >= 0.5 ? 'half' : 'open'));
    s.north = { status: status, total: total, taller: taller, top: top, obst: obst, reach: reach, H: H };
    return s.north;
  }
  function northHtml(s) {
    var n = s.north; if (!n) return '';
    var labels = { open: 'آزاد', half: 'نیمه‌محدود', blocked: 'محدود' };
    var pct = n.top ? Math.round(n.reach * 100) : 0;
    var h = '<div class="north-verdict"><span class="north-chip ' + n.status + '">● ' + labels[n.status] + '</span>' +
      '<span class="north-reach">' + (n.top ? ('بلندترین مانع داخل مخروط: <b>' + fmt(pct) + '٪</b> ارتفاع پروژه') : 'هیچ بنایی در مخروط ثبت نشده') + '</span></div>';
    if (n.top) {
      var t = n.top;
      h += '<div class="north-grid">' +
        '<div class="kv"><span>بلندترین ساختار داخل مخروط</span><b>' + fmt(t.h) + ' <small>متر</small> · ' + fmt(t.floors) + ' <small>طبقه</small></b></div>' +
        '<div class="kv"><span>فاصله · آزیموت از شمال</span><b>' + fmt(t.dist) + ' <small>متر</small> · <span dir="ltr">' + fmt(Math.round(t.brg)) + '°</span></b></div>' +
        '<div class="kv"><span>بناهای ثبت‌شده داخل مخروط</span><b>' + fmt(n.total) + ' <small>بنا</small></b></div>' +
        '<div class="kv"><span>بناهای بلندتر یا هم‌ارتفاع پروژه</span><b>' + fmt(n.taller) + ' <small>بنا</small></b></div>' +
        '</div>';
    }
    h += '<div class="north-note">مبتنی بر ارتفاع‌های برآوردی لایه ساختمان‌های ۱۴۰۲ — نیازمند بررسی میدانی. معیار: بلندترین بنای ثبت‌شده در مخروط ±۲۸° شمالی تا ۲۵۰ متر؛ «آزاد» اگر ارتفاع مانع کمتر از ۵۰٪، «نیمه‌محدود» ۵۰ تا ۱۰۰٪، «محدود» بیشتر یا مساوی ۱۰۰٪ ارتفاع پروژه باشد. بناهای داخل محدوده خودِ پروژه (که در سناریوی ساخت تخریب می‌شوند) از بررسی خارج شده‌اند؛ برج‌های شاخص و بناهای ثبت‌نشده در این بررسی لحاظ نشده‌اند.</div>';
    return h;
  }
  function signedDelta(d, unitTxt) {
    var ad = Math.abs(d);
    if (ad < 0.5) return { txt: 'بدون تغییر', cls: 'delta-zero' };
    return { txt: (d > 0 ? '+' : '−') + fmt(ad) + (unitTxt ? ' ' + unitTxt : ''), cls: d > 0 ? 'delta-up' : 'delta-down' };
  }
  function renderSimPanel() {
    var s = state.sim; if (!s) return;
    var m = simMetrics(s);
    var setTxt = function (id, txt) { var e = $(id); if (e) e.textContent = txt; };
    setTxt('sim-floors-val', fmt(s.floors) + ' طبقه');
    var t = $('sim-toggle'); if (t) { t.classList.toggle('on', s.on); t.setAttribute('aria-checked', s.on ? 'true' : 'false'); }
    var sl = $('sim-floors'); if (sl) { sl.disabled = !s.on; sl.value = s.floors; }
    var ba = $('sim-ba'); if (ba) { ba.disabled = !s.on; ba.classList.toggle('before', s.before); }
    setTxt('sim-ba-lbl', s.before ? 'قبل (موجود)' : 'بعد (پیشنهاد)');
    var cc = $('sim-cone'); if (cc) { cc.disabled = !s.on; cc.checked = !!s.cone; }
    var nl = $('sim-north-lbl'); if (nl) nl.classList.toggle('disabled', !s.on);
    var met = $('sim-metrics');
    if (met) {
      met.innerHTML =
        '<div class="kv hl"><span>ارتفاع برآوردی</span><b>' + fmt(m.height, 1) + ' <small>متر</small></b></div>' +
        '<div class="kv hl"><span>زیربنای کل برآوردی</span><b>' + FMT.area(m.gross) + ' <small>م²</small></b></div>' +
        '<div class="kv"><span>سطح اشغال پلان (' + FMT.pct(s.occ) + ')</span><b>' + FMT.area(m.footprint) + ' <small>م²</small></b></div>' +
        '<div class="kv"><span>تعداد واحد تقریبی</span><b>≈ ' + fmt(m.units) + ' <small>واحد</small></b></div>' +
        (s.floors > s.baseFloors ? '<div class="sim-over">⚠ ' + fmt(s.floors - s.baseFloors) + ' طبقه بالاتر از سقف پایه رسمی (' + fmt(s.baseFloors) + ' طبقه) است — فقط در صورت تشویقی (' + ((s.incentive && s.incentive.ok) ? s.incentive.clause : 'بند ۲-۵ / ۳-۶ / ۴-۱۱') + ')' + ((s.incentive && s.incentive.ok) ? ' یا ' : ' و ') + 'طرح مصوب ماده پنج قابل توجیه است.</div>' : '') +
        (s.rule.fixed === false ? '<div class="sim-over">این زیرپهنه عدد ثابت ندارد؛ ارقام شبیه‌ساز «فرض تحلیلی» است.</div>' : '');
    }
    var del = $('sim-delta');
    if (del) {
      var b = s.beforeStats || { n: 0, footprint: 0, gross: 0, maxH: 0, maxFloors: 0 };
      var bUnits = b.gross > 0 ? Math.round(b.gross / m.unit) : 0;
      var dH = signedDelta(m.height - (b.maxH || 0), 'م');
      var dF = signedDelta(m.footprint - (b.footprint || 0), 'م²');
      var dG = signedDelta(m.gross - (b.gross || 0), 'م²');
      var dU = signedDelta(m.units - bUnits, 'واحد');
      var dh = '<div class="sim-delta-head"><span>مقایسه قبل / بعد</span><small>قبل = لایه ساختمان‌های ۱۴۰۲ · بعد = شبیه‌سازی</small></div>' +
        '<table><thead><tr><th>شاخص</th><th>قبل (موجود)</th><th>بعد (پیشنهاد)</th><th>تغییر</th></tr></thead><tbody>' +
        '<tr><td>ارتفاع برآوردی</td><td>' + (b.maxH > 0 ? fmt(b.maxH) + ' م' : '—') + '</td><td class="after-v">' + fmt(m.height, 1) + ' م</td><td class="' + dH.cls + '">' + dH.txt + '</td></tr>' +
        '<tr><td>سطح اشغال پلان</td><td>' + FMT.area(b.footprint) + ' م²</td><td class="after-v">' + FMT.area(m.footprint) + ' م²</td><td class="' + dF.cls + '">' + dF.txt + '</td></tr>' +
        '<tr><td>زیربنای کل برآوردی</td><td>' + FMT.area(b.gross) + ' م²</td><td class="after-v">' + FMT.area(m.gross) + ' م²</td><td class="' + dG.cls + '">' + dG.txt + '</td></tr>' +
        '<tr><td>تعداد واحد تقریبی</td><td>' + (bUnits > 0 ? fmt(bUnits) + ' واحد' : '—') + '</td><td class="after-v">≈ ' + fmt(m.units) + ' واحد</td><td class="' + dU.cls + '">' + dU.txt + '</td></tr>' +
        '</tbody></table>' +
        '<div class="sim-delta-foot">ساختمان‌های داخل محدوده در لایه ۱۴۰۲: <b>' + fmt(b.n) + '</b> بنا' + (b.maxH > 0 ? (' · بلندترین بنا ' + fmt(b.maxH) + ' متر / ' + fmt(b.maxFloors) + ' طبقه (ارتفاع تخمینی لایه)') : '') +
        ' · تعداد واحد «قبل» و «بعد» با فرض میانگین ' + fmt(m.unit) + ' م² برای هر واحد محاسبه شده — برآورد است.' +
        ((b.ids && b.ids.length) ? ' <br>در نمای «بعد»، بناهای موجود داخل محدوده (که تخریب می‌شوند) از نمای سه‌بعدی پنهان می‌شوند تا حجم پیشنهادی جایگزین واضح دیده شود؛ در نمای «قبل» همان بناها دیده می‌شوند.' : '') +
        (s.occ < 18 ? ' <br>سطح اشغال این پهنه بسیار کم است؛ پلن نمایشی روی نقشه برای دیده‌شدن حداقل ۱۸٪ مقیاس شده (متراژها بر اساس سطح اشغال واقعی پهنه است).' : '') +
        (s.exact ? '' : ' <br>هندسه دقیق کاشی هنوز در دسترس نیست؛ پلان نمایشی از روی بر×عمق ساخته شده و با بارگذاری کاشی به‌روز می‌شود.') +
        (b.maxH > m.height + 0.05 ? ' <br><b>توجه:</b> ارتفاع تخمینی بنای موجود (' + fmt(b.maxH) + ' م) از ارتفاع پیشنهادی این اسلایدر بیشتر است — لایه ۱۴۰۲ ارتفاع دقیق ندارد؛ ضابطه واقعی با دستور نقشه شهرداری و بازدید میدانی روشن می‌شود.' : '') +
        '</div>';
      del.innerHTML = dh;
    }
    var no = $('sim-north-out');
    if (no) no.innerHTML = (s.cone && s.on) ? northHtml(s) : '';
  }
  function buildGhostFC(s, grow) {
    var m = simMetrics(s);
    var occScale = Math.sqrt(clamp(s.occ, 18, 82) / 100);
    var baseRing = scaleRing(s.ring, s.center, occScale);
    var anchor = s.center, floors = s.floors, H = m.height;
    function fh(nFl) { return 4.5 + Math.max(0, nFl - 1) * 3.2; }
    var feats = [];
    function push(ring2, b, h, tier) {
      var bs = b * grow, hs = h * grow;
      if (hs <= bs + 0.02) hs = bs + 0.02;
      feats.push({ type: 'Feature', properties: { tier: tier, b: bs, h: hs }, geometry: { type: 'Polygon', coordinates: [ring2] } });
    }
    var bands = [];
    if (floors <= 2) {
      push(baseRing, 0, H, 0);
      for (var b1 = 1; b1 < floors; b1++) bands.push({ lvl: fh(b1 + 1), ring: baseRing });
    } else if (floors <= 4) {
      var pf = floors - 1, hp = fh(pf);
      var rTop = scaleRing(baseRing, anchor, 0.84);
      push(baseRing, 0, hp, 0);
      push(rTop, hp, H, 1);
      for (var b2 = 1; b2 <= floors; b2++) bands.push({ lvl: fh(b2 + 1), ring: b2 >= pf ? rTop : baseRing });
    } else {
      var pf2 = 2, hp2 = fh(pf2);
      var midF = pf2 + Math.ceil((floors - pf2) / 2);
      var hm = fh(midF);
      var rMid = scaleRing(baseRing, anchor, 0.90), rTop2 = scaleRing(baseRing, anchor, 0.78);
      push(baseRing, 0, hp2, 0);
      push(rMid, hp2, hm, 1);
      push(rTop2, hm, H, 2);
      for (var b3 = 1; b3 <= floors; b3++) bands.push({ lvl: fh(b3 + 1), ring: b3 >= midF ? rTop2 : (b3 >= pf2 ? rMid : baseRing) });
    }
    /* خطوط طبقه: نوارهای نازک افقی ۰٫۲۸ متری که مثل لبه سقف هر طبقه بیرون می‌زنند */
    bands.forEach(function (bd) {
      if (bd.lvl >= H - 0.4) return;
      var r = scaleRing(bd.ring, s.center, 1.012);
      var bs = bd.lvl * grow, hs = (bd.lvl + 0.28) * grow;
      if (hs <= bs + 0.02) hs = bs + 0.02;
      feats.push({ type: 'Feature', properties: { tier: 3, b: bs, h: hs }, geometry: { type: 'Polygon', coordinates: [r] } });
    });
    return { type: 'FeatureCollection', features: feats };
  }
  function renderGhost(animate) {
    var s = state.sim;
    if (!map || !map.getSource('ghost')) return;
    if (!s || !s.on || s.before) {
      try { map.getSource('ghost').setData(EMPTY_FC); } catch (e) { }
      return;
    }
    var token = ++s.animToken;
    if (s.animId) { try { cancelAnimationFrame(s.animId); } catch (e) { } s.animId = 0; }
    if (!animate) { try { map.getSource('ghost').setData(buildGhostFC(s, 1)); } catch (e) { } return; }
    var t0 = performance.now(), dur = 640;
    function step(now) {
      if (!state.sim || state.sim !== s || token !== s.animToken) return;
      var p = clamp((now - t0) / dur, 0, 1);
      var e = 1 - Math.pow(1 - p, 3);
      try { map.getSource('ghost').setData(buildGhostFC(s, Math.max(0.03, e))); } catch (err) { }
      if (p < 1) s.animId = requestAnimationFrame(step);
      else { s.animId = 0; try { map.getSource('ghost').setData(buildGhostFC(s, 1)); } catch (err) { } }
    }
    s.animId = requestAnimationFrame(step);
  }
  function drawNorthCone(s) {
    if (!map || !map.getSource('north-cone')) return;
    if (!s || !s.cone || !s.on || !s.center) { try { map.getSource('north-cone').setData(EMPTY_FC); } catch (e) { } return; }
    var lon0 = s.center[0], lat0 = s.center[1], pts = [[lon0, lat0]];
    var N = 30;
    for (var k = 0; k <= N; k++) {
      var b = -NORTH_HALF_ANGLE + (2 * NORTH_HALF_ANGLE) * k / N;
      pts.push(destPoint(lon0, lat0, b, NORTH_REACH));
    }
    pts.push([lon0, lat0]);
    var tip = destPoint(lon0, lat0, 0, NORTH_REACH);
    try {
      map.getSource('north-cone').setData({ type: 'FeatureCollection', features: [
        { type: 'Feature', properties: { part: 'cone' }, geometry: { type: 'Polygon', coordinates: [pts] } },
        { type: 'Feature', properties: { part: 'axis' }, geometry: { type: 'LineString', coordinates: [[lon0, lat0], tip] } }
      ] });
    } catch (e) { }
  }
  function setSimOn(on) {
    var s = state.sim; if (!s) return;
    if (on) tryUpgradeSimPolygon();
    s.on = !!on;
    if (!s.on) {
      s.before = false; s.cone = false; s.north = null;
      if (s.animId) { try { cancelAnimationFrame(s.animId); } catch (e) { } s.animId = 0; }
      s.animToken = (s.animToken || 0) + 1;
      try { map.getSource('ghost').setData(EMPTY_FC); map.getSource('north-cone').setData(EMPTY_FC); } catch (e) { }
    } else {
      renderGhost(true);
      try {
        map.easeTo({ center: [s.center[0], s.center[1]], zoom: Math.max(map.getZoom(), 18.0), pitch: 58, bearing: map.getBearing() + 14, padding: viewPadding(), duration: 950, essential: true });
      } catch (e) { }
    }
    state.visOverride = null;
    v51ApplyBuildings(true);
    syncGhostBuildingFilter();
    renderSimPanel();
  }
  function setSimFloors(v) {
    var s = state.sim; if (!s) return;
    s.floors = clamp(Math.round(+v || s.baseFloors), s.sliderMin, s.sliderMax);
    if (s.on) renderGhost(true);
    refreshNorth(s); drawNorthCone(s);
    renderSimPanel();
  }
  function setSimCone(on) {
    var s = state.sim; if (!s) return;
    s.cone = !!on && s.on;
    if (s.cone) { refreshNorth(s); drawNorthCone(s); } else { s.north = null; drawNorthCone(s); }
    renderSimPanel();
  }
  function setSimBefore(b) {
    var s = state.sim; if (!s || !s.on) return;
    s.before = !!b;
    syncGhostBuildingFilter();
    renderGhost(!s.before);
    renderSimPanel();
  }
  function tryUpgradeSimPolygon() {
    var s = state.sim;
    if (!s || s.exact || s.kind !== 'parcel' || !map) return;
    try {
      var fs = map.querySourceFeatures('parcels', { sourceLayer: 'parcels' });
      for (var k = 0; k < fs.length; k++) {
        var f = fs[k];
        if (f.id !== s.id || !f.geometry || !f.geometry.coordinates) continue;
        var ring = polyOuter(f.geometry);
        if (!ring || ring.length < 4) continue;
        s.hidOn = false;
        s.geom = f.geometry; s.ring = ring; s.exact = true;
        s.beforeStats = existingStatsForRing(ring);
        syncGhostBuildingFilter();
        if (s.on && !s.before) renderGhost(false);
        if (s.cone && s.on) { refreshNorth(s); drawNorthCone(s); }
        renderSimPanel();
        return;
      }
    } catch (e) { }
  }
  function wireSim() {
    var s = state.sim; if (!s) return;
    var tgl = $('sim-toggle');
    if (tgl) tgl.addEventListener('click', function () { setSimOn(!s.on); });
    var ba = $('sim-ba');
    if (ba) ba.addEventListener('click', function () { if (s.on) setSimBefore(!s.before); });
    var sl = $('sim-floors');
    if (sl) sl.addEventListener('input', function () { setSimFloors(+sl.value); });
    var cc = $('sim-cone');
    if (cc) cc.addEventListener('change', function () { setSimCone(cc.checked); });
    renderSimPanel();
  }

  /* ------------------------------------------------------------------ *
   * 17.75) v5 — شاخص سهولت معامله (Deal Ease / Friction Score)
   *   ۰٫۳۵×سهولت مالکیت + ۰٫۲۰×دسترسی به معبر + ۰٫۲۰×نظم و هندسه + ۰٫۲۵×سهولت تخریب/وضعیت ساخت
   * ------------------------------------------------------------------ */
  function dealEaseCompute(parts) {
    return Math.round((0.35 * parts.own + 0.20 * parts.access + 0.20 * parts.geom + 0.25 * parts.built) * 10) / 10;
  }
  function parcelDealEase(i) {
    var a = P.attr;
    var parts = { own: 100, access: a.sX[i], geom: a.sG[i], built: a.sT[i] };
    return { type: 'parcel', parts: parts, score: dealEaseCompute(parts), owners: 1, coverage: a.coverage[i] };
  }
  function aggDealEase(ci) {
    var c = AGG.clusters[ci], s = c.sub;
    var parts = { own: s.owners, access: s.access, geom: s.regular, built: s.teardown };
    return { type: 'aggregation', parts: parts, score: dealEaseCompute(parts), owners: c.owners, coverage: aggBuiltStatus(c).avg || 0 };
  }
  function dealEaseClass(score) { return score >= 80 ? '' : (score >= 65 ? 'mid' : 'low'); }
  function dealEaseLabel(score) {
    if (score >= 80) return 'روان — موانع معامله کم';
    if (score >= 65) return 'متوسط — چند مانع قابل مدیریت';
    if (score >= 50) return 'چالش‌دار — نیازمند برنامه‌ریزی';
    return 'سخت — موانع متعدد';
  }
  function ownerEaseLabel(n) { return n <= 1 ? 'یک پلاک (فرض ۱ مالک)' : (fmt(n) + ' مالک/معامله (حداقل)'); }
  function dealEaseSectionHtml(de, extra) {
    var p = de.parts;
    var rows = [
      { l: 'سهولت مالکیت', w: '۳۵٪', v: p.own, c: '#fbbf24', note: extra.ownersNote },
      { l: 'دسترسی به معبر', w: '۲۰٪', v: p.access, c: '#fb923c', note: extra.roadNote },
      { l: 'نظم و هندسه', w: '۲۰٪', v: p.geom, c: '#a78bfa', note: 'فشردگی، پرشدگی مستطیل محیطی و نسبت بر/عمق (زیرشاخه هندسه موتور امتیازدهی)' },
      { l: 'سهولت تخریب / وضعیت ساخت', w: '۲۵٪', v: p.built, c: '#fb7185', note: 'هرچه پوشش بنای فعلی کمتر باشد، تخریب و نوسازی روان‌تر است (پوشش فعلی: ' + fmt(de.coverage) + '٪)' }
    ];
    var h = '<div class="sec ease-sec" id="ease-sec"><div class="sec-title">شاخص سهولت معامله<small>Deal Ease · ۰ تا ۱۰۰ — موانع کمتر، معامله روان‌تر</small></div><div class="ease-card">' +
      '<div class="ease-head"><div class="ease-score ' + dealEaseClass(de.score) + '"><b>' + FMT.score(de.score) + '</b><small>/۱۰۰</small></div>' +
      '<div class="ease-head-txt"><b>' + dealEaseLabel(de.score) + '</b><span>ترکیب وزن‌دار ۴ عامل موانع معامله برای ' + (de.type === 'parcel' ? 'این تک‌پلاک' : 'این بسته تجمیعی') + ' · تعداد مالک احتمالی: ' + ownerEaseLabel(de.owners) + '</span></div></div>' +
      '<div class="ease-parts">';
    rows.forEach(function (r) {
      h += '<div class="ease-part" title="' + esc(r.note) + '">' +
        '<span class="ease-part-lbl"><b>' + r.l + '</b> <small>' + r.w + '</small></span>' +
        '<span class="ease-part-track"><i style="width:' + clamp(r.v, 0, 100) + '%;background:' + r.c + '"></i></span>' +
        '<span class="ease-part-val">' + fmt(r.v) + '</span></div>';
    });
    h += '</div><div class="ease-note"><b>فرمول شفاف:</b> ۰٫۳۵×سهولت مالکیت + ۰٫۲۰×دسترسی به معبر + ۰٫۲۰×نظم و هندسه + ۰٫۲۵×سهولت تخریب/وضعیت ساخت.<br>' +
      '• ' + esc(extra.ownersNote) + '<br>• ' + esc(extra.roadNote) + '<br>' +
      '• زیرشاخه‌های دسترسی، هندسه و تخریب از همان موتور امتیازدهی JV گرفته می‌شود تا هم‌مقیاس باشد. این شاخص «برآورد تحلیلی» است و جایگزین استعلام ثبتی و کارشناسی نیست.</div></div></div>';
    return h;
  }

  /* ------------------------------------------------------------------ *
   * 17.8) v5 — کارت ارائه گرافیکی PNG (Pitch Card · 1080×1350)
   * ------------------------------------------------------------------ */
  var PITCH = { kind: null, id: null, token: 0 };
  function faDigitsStr(s) { return String(s == null ? '' : s).replace(/\d/g, function (d) { return FA_DIGITS[+d]; }); }
  function getAdvisor() {
    try {
      var j = JSON.parse(localStorage.getItem('zd2_advisor') || '{}');
      return { name: String(j.name || '').trim(), phone: String(j.phone || '').trim() };
    } catch (e) { return { name: '', phone: '' }; }
  }
  function saveAdvisor(a) { try { localStorage.setItem('zd2_advisor', JSON.stringify({ name: (a.name || '').trim(), phone: (a.phone || '').trim() })); } catch (e) { } }
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }
  function fillRR(ctx, x, y, w, h, r, fill, stroke, lw) {
    roundRectPath(ctx, x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }
  function fitCanvasText(ctx, text, maxW) {
    text = String(text == null ? '' : text);
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t.replace(/[\s\u200c]+$/, '') + '…';
  }
  function fitFont(ctx, text, maxW, weight, maxSize, minSize) {
    for (var sz = maxSize; sz >= minSize; sz -= 2) {
      ctx.font = weight + ' ' + sz + 'px Vazirmatn';
      if (ctx.measureText(text).width <= maxW) return sz;
    }
    ctx.font = weight + ' ' + minSize + 'px Vazirmatn';
    return minSize;
  }
  function ctext(ctx, txt, x, y, opt) {
    ctx.save();
    ctx.font = opt.font;
    ctx.fillStyle = opt.color || '#e9eff9';
    ctx.textAlign = opt.align || 'right';
    ctx.textBaseline = opt.baseline || 'alphabetic';
    ctx.direction = opt.dir || 'rtl';
    if (opt.maxW) txt = fitCanvasText(ctx, String(txt == null ? '' : txt), opt.maxW);
    if (opt.shadow) { ctx.shadowColor = opt.shadow; ctx.shadowBlur = opt.blur || 16; }
    ctx.fillText(String(txt == null ? '' : txt), x, y);
    ctx.restore();
  }
  function pitchData(kind, id) {
    var advisor = getAdvisor();
    if (kind === 'parcel') {
      var a = P.attr, i = id, rule = CORE.zoningRules[a.zc[i]];
      var hood = CORE.hoodDict[a.hood[i]] || '—', usage = CORE.usageDict[a.usage[i]] || '—';
      var calc = getCalc(i), o = ZS.calcJV(calc);
      var sim = (state.sim && state.sim.kind === 'parcel' && state.sim.id === i && state.sim.on) ? state.sim : null;
      var floors = sim ? sim.floors : calc.floors, occ = sim ? sim.occ : calc.occ;
      var gross = a.area[i] * occ / 100 * floors;
      var de = parcelDealEase(i);
      return {
        kind: 'parcel', kindLabel: 'قطعه parcel1 · تک‌پلاک',
        idLabel: faDigitsStr(parcelCode(i)), title: hood, sub: usage + ' · محله ' + hood,
        area: a.area[i], zoneCode: rule.code, zoneDesc: rule.desc,
        zoneCite: 'ضابطه شهریور ۱۳۹۸ · ' + (rule.cit || '') + (rule.fixed === false ? ' · شرطی' : ''),
        ruleFixed: rule.fixed !== false, ruleFloors: rule.floors, ruleOcc: rule.occ, ruleFar: rule.far,
        line2Label: 'بر × عمق (متر)', line2Val: fmt(a.width[i]) + ' × ' + fmt(a.depth[i]),
        builtTxt: ZS.BUILT_BANDS[P.bs[i]].tag + ' (' + FMT.pct(a.coverage[i]) + ' پوشش)',
        ownersTxt: '۱ مالک احتمالی (یک پلاک)',
        jv: a.jv[i], headline: a.jv[i], headlineSub: '', jvLabel: 'امتیاز مشارکت', ease: de.score,
        floors: floors, gross: gross, occ: occ,
        ownerShare: calc.ownerShare, ownerValue: o.ownerValue, builderValue: o.builderValue,
        price: calc.price, priceSrc: mpSourceLine(calc),
        poly: getParcelPolygon(i), center: [P.cx[i], P.cy[i]],
        url: buildShareUrl('parcel', i), advisor: advisor
      };
    }
    var c = AGG.clusters[id], zrule = clusterDominantRule(c);
    var calc2 = getAggCalc(id), o2 = ZS.calcJV(calc2);
    var sim2 = (state.sim && state.sim.kind === 'aggregation' && state.sim.id === id && state.sim.on) ? state.sim : null;
    var floors2 = sim2 ? sim2.floors : calc2.floors, occ2 = sim2 ? sim2.occ : calc2.occ;
    var gross2 = c.area * occ2 / 100 * floors2;
    var de2 = aggDealEase(id), st = aggBuiltStatus(c);
    return {
      kind: 'aggregation', kindLabel: 'بسته تجمیعی · ' + fmt(c.n) + ' پلاک هم‌مرز',
      idLabel: c.id, title: c.hood, sub: 'مشارکت ترکیبی ' + FMT.score(c.jv) + ' · جبهه خیابانی ' + fmt(c.frontage) + ' متر',
      area: c.area, zoneCode: zrule.code, zoneDesc: zrule.desc,
      zoneCite: 'ضابطه شهریور ۱۳۹۸ · ' + (zrule.cit || '') + (zrule.fixed === false ? ' · شرطی' : ''),
      ruleFixed: zrule.fixed !== false, ruleFloors: zrule.floors, ruleOcc: zrule.occ, ruleFar: zrule.far,
      line2Label: 'جبهه خیابانی (متر)', line2Val: fmt(c.frontage),
      builtTxt: st.tag + ' (' + fmt(st.avg || 0) + '٪ پوشش)',
      ownersTxt: fmt(c.owners) + ' مالک احتمالی (' + fmt(c.n) + ' پلاک)',
      jv: c.jv, headline: c.score, headlineSub: 'مشارکت ترکیبی ' + FMT.score(c.jv) + ' از ۱۰۰', jvLabel: 'امتیاز جذابیت تجمیع', ease: de2.score,
      floors: floors2, gross: gross2, occ: occ2,
      ownerShare: calc2.ownerShare, ownerValue: o2.ownerValue, builderValue: o2.builderValue,
      price: calc2.price, priceSrc: mpSourceLine(calc2),
      poly: c.geom, center: [c.lon, c.lat],
      url: buildShareUrl('aggregation', id), advisor: advisor
    };
  }
  function drawPitchCard(cv, d) {
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    var bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#060a14'); bg.addColorStop(0.55, '#0a1222'); bg.addColorStop(1, '#070c17');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    var g1 = ctx.createRadialGradient(140, 90, 10, 140, 90, 640);
    g1.addColorStop(0, 'rgba(56,189,248,.22)'); g1.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
    var g2 = ctx.createRadialGradient(1000, 1300, 10, 1000, 1300, 720);
    g2.addColorStop(0, 'rgba(245,196,81,.22)'); g2.addColorStop(1, 'rgba(245,196,81,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(148,163,184,.09)';
    for (var gx = 40; gx < W; gx += 40) for (var gy = 40; gy < H; gy += 40) { ctx.beginPath(); ctx.arc(gx, gy, 1.1, 0, Math.PI * 2); ctx.fill(); }
    roundRectPath(ctx, 24, 24, W - 48, H - 48, 30); ctx.strokeStyle = 'rgba(245,196,81,.62)'; ctx.lineWidth = 2.5; ctx.stroke();
    roundRectPath(ctx, 38, 38, W - 76, H - 76, 22); ctx.strokeStyle = 'rgba(245,196,81,.20)'; ctx.lineWidth = 1.2; ctx.stroke();

    var PX = 64, PR = W - 64, CW = PR - PX;
    // header
    ctx.save();
    ctx.translate(PR - 58, 62); ctx.scale(58 / 64, 58 / 64);
    roundRectPath(ctx, 0, 0, 64, 64, 15); ctx.fillStyle = 'rgba(245,196,81,.16)'; ctx.fill();
    ctx.fillStyle = '#f5c451'; ctx.fill(new Path2D('M13 47V17l19 15V17l19 15v15H36V31L16 16v31z'));
    ctx.restore();
    ctext(ctx, 'زیلو ۳ بعدی', PR - 74, 100, { font: '800 42px Vazirmatn', color: '#f5c451' });
    ctext(ctx, 'تحلیل مشارکت در ساخت · منطقه ۱ تهران', PR - 74, 136, { font: '500 22px Vazirmatn', color: '#93a5c0' });
    var dateStr = '';
    try { dateStr = faDigitsStr(new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())); } catch (e) { }
    if (dateStr) ctext(ctx, dateStr, PX, 100, { font: '600 22px Vazirmatn', color: '#93a5c0', align: 'left', dir: 'rtl' });

    // kind pill
    ctx.font = '700 22px Vazirmatn';
    var pillW = ctx.measureText(d.kindLabel).width + 36;
    fillRR(ctx, PR - pillW, 158, pillW, 40, 20, 'rgba(56,189,248,.16)', 'rgba(56,189,248,.5)', 1.5);
    ctext(ctx, d.kindLabel, PR - 18, 186, { font: '700 22px Vazirmatn', color: '#7dd3fc' });

    // title
    var title = d.idLabel + ' · ' + d.title;
    var tSize = fitFont(ctx, title, CW, 800, 60, 34);
    ctext(ctx, title, PR, 260, { font: '800 ' + tSize + 'px Vazirmatn', color: '#f8fafc' });
    ctext(ctx, d.sub, PR, 302, { font: '500 24px Vazirmatn', color: '#93a5c0', maxW: CW });

    // row 2: map + scores
    var boxY = 330, boxH = 340;
    var mapX = PX, mapW = 528, scoreX = 612, scoreW = PR - 612;
    fillRR(ctx, scoreX, boxY, scoreW, boxH, 18, 'rgba(148,163,184,.07)', 'rgba(148,163,184,.22)', 1.5);
    fillRR(ctx, mapX, boxY, mapW, boxH, 18, 'rgba(148,163,184,.07)', 'rgba(148,163,184,.22)', 1.5);

    // score box
    ctext(ctx, d.jvLabel, scoreX + scoreW - 24, boxY + 46, { font: '600 21px Vazirmatn', color: '#93a5c0' });
    ctext(ctx, FMT.score(d.headline != null ? d.headline : d.jv), scoreX + scoreW - 24, boxY + 132, { font: '800 84px Vazirmatn', color: '#f5c451', shadow: 'rgba(245,196,81,.35)', blur: 18 });
    ctext(ctx, 'از ۱۰۰', scoreX + scoreW - 24, boxY + 166, { font: '500 19px Vazirmatn', color: '#93a5c0' });
    if (d.headlineSub) ctext(ctx, d.headlineSub, scoreX + scoreW - 24, boxY + 190, { font: '600 18px Vazirmatn', color: '#2dd4a7', maxW: scoreW - 40 });
    ctx.beginPath(); ctx.moveTo(scoreX + 24, boxY + 212); ctx.lineTo(scoreX + scoreW - 24, boxY + 212); ctx.strokeStyle = 'rgba(148,163,184,.22)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctext(ctx, 'شاخص سهولت معامله', scoreX + scoreW - 24, boxY + 248, { font: '600 20px Vazirmatn', color: '#93a5c0' });
    ctext(ctx, FMT.score(d.ease) + ' / ۱۰۰', scoreX + scoreW - 24, boxY + 310, { font: '800 44px Vazirmatn', color: '#2dd4a7' });

    // map box
    ctext(ctx, 'پلان محدوده (شکل واقعی)', mapX + mapW - 24, boxY + 42, { font: '600 19px Vazirmatn', color: '#93a5c0' });
    // north arrow
    (function () {
      var ax = mapX + 42, ay = boxY + 62;
      ctx.beginPath(); ctx.moveTo(ax, ay - 20); ctx.lineTo(ax - 10, ay + 8); ctx.lineTo(ax, ay + 2); ctx.lineTo(ax + 10, ay + 8); ctx.closePath();
      ctx.fillStyle = '#fbbf24'; ctx.fill();
      ctext(ctx, 'شمال', ax, ay + 30, { font: '600 16px Vazirmatn', color: '#93a5c0', align: 'center' });
    })();
    var ring = polyOuter(d.poly);
    if (ring && ring.length >= 4) {
      var minLon = 999, maxLon = -999, minLat = 999, maxLat = -999;
      for (var i = 0; i < ring.length; i++) { var p = ring[i]; if (p[0] < minLon) minLon = p[0]; if (p[0] > maxLon) maxLon = p[0]; if (p[1] < minLat) minLat = p[1]; if (p[1] > maxLat) maxLat = p[1]; }
      var midLat = (minLat + maxLat) / 2, kx = Math.cos(midLat * Math.PI / 180);
      var arr = ring.map(function (p) { return [p[0] * kx, p[1]]; });
      var ax0 = 1e9, ax1 = -1e9, ay0 = 1e9, ay1 = -1e9;
      arr.forEach(function (p) { if (p[0] < ax0) ax0 = p[0]; if (p[0] > ax1) ax1 = p[0]; if (p[1] < ay0) ay0 = p[1]; if (p[1] > ay1) ay1 = p[1]; });
      var cx0 = (ax0 + ax1) / 2, cy0 = (ay0 + ay1) / 2;
      var padL = mapX + 80, padR = mapX + mapW - 34, padT = boxY + 78, padB = boxY + boxH - 54;
      var sc = Math.min((padR - padL) / Math.max(1e-9, ax1 - ax0), (padB - padT) / Math.max(1e-9, ay1 - ay0));
      var ccx = (padL + padR) / 2, ccy = (padT + padB) / 2;
      var toXY = function (p) { return [ccx + (p[0] - cx0) * sc, ccy - (p[1] - cy0) * sc]; };
      ctx.save();
      ctx.beginPath();
      arr.forEach(function (p, k) { var q = toXY(p); if (k === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]); });
      ctx.closePath();
      var pg = ctx.createLinearGradient(padL, padT, padR, padB);
      pg.addColorStop(0, 'rgba(56,189,248,.42)'); pg.addColorStop(1, 'rgba(245,196,81,.44)');
      ctx.fillStyle = pg; ctx.fill();
      ctx.shadowColor = 'rgba(56,189,248,.85)'; ctx.shadowBlur = 22;
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.shadowBlur = 0;
      arr.forEach(function (p, k) {
        if (k >= arr.length - 1 && Math.abs(p[0] - arr[0][0]) < 1e-12 && Math.abs(p[1] - arr[0][1]) < 1e-12) return;
        var q = toXY(p);
        ctx.beginPath(); ctx.arc(q[0], q[1], 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0ea5e9'; ctx.fill(); ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1.6; ctx.stroke();
      });
      ctx.restore();
    }
    ctext(ctx, 'مساحت: ' + FMT.areaTxt(d.area), mapX + mapW - 24, boxY + boxH - 20, { font: '800 25px Vazirmatn', color: '#e9eff9' });

    // v6.1 — metrics tiles 3x2: برچسب، مقدار و زیرنویس هر کدام در ردیف مستقل (بدون تداخل متن)
    var ruleLine = 'ضابطه: ' + (d.ruleFixed && d.ruleFloors != null ? FMT.floors(d.ruleFloors) + ' · ' : '') + FMT.pct(d.occ) + ' اشغال' + (d.ruleFixed && d.ruleFar != null ? ' · تراکم ' + fmt(d.ruleFar * 100) + '٪' : '');
    var tiles = [
      { l: 'مساحت', v: FMT.areaTxt(d.area), sub: 'هندسه parcel1 · UTM 39N' },
      { l: 'پهنه ۱۴۰۰', v: d.zoneCode, big: true, dir: 'ltr', sub: d.zoneDesc || '' },
      { l: d.line2Label, v: d.line2Val + ' م' },
      { l: 'وضعیت ساخت', v: d.builtTxt, small: true },
      { l: 'تعداد مالک احتمالی', v: d.ownersTxt, small: true },
      { l: 'طبقات و زیربنای برآوردی', v: FMT.floors(d.floors) + ' · ' + FMT.areaTxt(d.gross), small: true, sub: ruleLine }
    ];
    var gy0 = 684, tw = (CW - 16) / 2, gap = 10;
    var rowH = [100, 92, 104];
    var rowY = [gy0, gy0 + rowH[0] + gap, gy0 + rowH[0] + rowH[1] + 2 * gap];
    tiles.forEach(function (t, k) {
      var col = k % 2, row = Math.floor(k / 2);
      var tx = col === 0 ? PR - tw : PX;
      var ty = rowY[row], th = rowH[row];
      fillRR(ctx, tx, ty, tw, th, 14, 'rgba(148,163,184,.07)', 'rgba(148,163,184,.2)', 1.4);
      ctext(ctx, t.l, tx + tw - 22, ty + 26, { font: '500 19px Vazirmatn', color: '#93a5c0' });
      var vSize = t.big ? 34 : (t.small ? 25 : 30);
      var vY = t.sub ? ty + (t.big ? 70 : 66) : ty + 64;
      if (t.dir === 'ltr') {
        ctx.save(); ctx.direction = 'ltr';
        ctext(ctx, t.v, tx + 22, vY, { font: '800 ' + vSize + 'px Vazirmatn', color: '#e9eff9', align: 'left', dir: 'ltr', maxW: tw - 44 });
        ctx.restore();
      } else {
        ctext(ctx, t.v, tx + tw - 22, vY, { font: '800 ' + vSize + 'px Vazirmatn', color: '#e9eff9', maxW: tw - 44 });
      }
      if (t.sub) ctext(ctx, t.sub, tx + tw - 22, ty + th - 12, { font: '500 16px Vazirmatn', color: '#6b7c96', maxW: tw - 44 });
    });

    // JV split band (v6.2: هم‌گام با اسلایدر قیمت فعال و خط مبنای نرخ)
    var jvy = 1012, jvh = 96;
    fillRR(ctx, PX, jvy, CW, jvh, 16, 'rgba(245,196,81,.08)', 'rgba(245,196,81,.36)', 1.6);
    ctext(ctx, 'سهم پیشنهادی مالک (سازنده: مکمل)', PR - 24, jvy + 32, { font: '600 20px Vazirmatn', color: '#f5c451' });
    var ownTxt = fmt(d.ownerShare) + '٪ · ≈ ' + FMT.money(d.ownerValue);
    var bldTxt = fmt(100 - d.ownerShare) + '٪ · ≈ ' + FMT.money(d.builderValue);
    var oSz = fitFont(ctx, ownTxt, 430, 800, 31, 19);
    var bSz = fitFont(ctx, bldTxt, 430, 800, 31, 19);
    ctext(ctx, ownTxt, PR - 24, jvy + 74, { font: '800 ' + oSz + 'px Vazirmatn', color: '#f8fafc', maxW: 430 });
    ctext(ctx, 'سهم سازنده', PX + 24, jvy + 32, { font: '600 20px Vazirmatn', color: '#93a5c0', align: 'left' });
    ctext(ctx, bldTxt, PX + 24, jvy + 74, { font: '800 ' + bSz + 'px Vazirmatn', color: '#e9eff9', align: 'left', maxW: 430 });

    // v6.2 — خط مبنای نرخ (میانه/میانگین مرجع نوساز ۱۵۰م+ یا نرخ دستی/فرضی)
    if (d.priceSrc) ctext(ctx, d.priceSrc, PR, 1134, { font: '600 19px Vazirmatn', color: '#8fa3c0', maxW: CW });

    // advisor line
    var adv = d.advisor || { name: '', phone: '' };
    if (adv.name) {
      var line = 'مشاور: ' + adv.name + (adv.phone ? '  ·  ' + faDigitsStr(adv.phone) : '');
      ctext(ctx, line, PR, 1164, { font: '800 28px Vazirmatn', color: '#f5c451', maxW: CW });
    } else {
      ctext(ctx, 'تهیه‌شده با زیلو ۳ بعدی · دستیار تحلیل املاک منطقه ۱ تهران', PR, 1164, { font: '600 23px Vazirmatn', color: '#93a5c0', maxW: CW });
    }

    // deep link
    ctext(ctx, 'لینک مستقیم این فرصت (Deep Link):', PR, 1200, { font: '500 19px Vazirmatn', color: '#93a5c0' });
    fillRR(ctx, PX, 1210, CW, 54, 13, 'rgba(56,189,248,.09)', 'rgba(56,189,248,.34)', 1.5);
    var usz = 23;
    ctx.font = '500 ' + usz + 'px Vazirmatn';
    while (usz > 13 && ctx.measureText(d.url).width > CW - 40) { usz -= 1; ctx.font = '500 ' + usz + 'px Vazirmatn'; }
    ctext(ctx, d.url, PX + 20, 1246, { font: '500 ' + usz + 'px Vazirmatn', color: '#7dd3fc', align: 'left', dir: 'ltr', maxW: CW - 40 });

    // disclaimer
    ctext(ctx, 'ضوابط: طرح تفصیلی یکپارچه تهران (اصلاحی شهریور ۱۳۹۸) — برآورد تحلیلی؛ جایگزین دستور نقشه شهرداری، استعلام ثبتی و کارشناسی رسمی نیست.', PR, 1296, { font: '500 18px Vazirmatn', color: '#6b7c96', maxW: CW });
    ctx.restore();
  }
  function openPitch(kind, id) {
    if (kind === 'parcel' && !(P && id >= 0 && id < P.n)) return;
    if (kind === 'aggregation' && !(AGG && AGG.clusters[id])) return;
    PITCH.kind = kind; PITCH.id = id;
    var m = $('pitch-modal'); if (!m) return;
    var adv = getAdvisor();
    var ni = $('pitch-advisor-name'), pi = $('pitch-advisor-phone');
    if (ni) ni.value = adv.name;
    if (pi) pi.value = adv.phone;
    var pt = $('pitch-title');
    if (pt) pt.textContent = kind === 'parcel' ? ('کارت ارائه · قطعه ' + parcelCode(id)) : ('کارت ارائه · بسته ' + AGG.clusters[id].id + ' · ' + AGG.clusters[id].hood);
    m.hidden = false;
    renderPitchCard();
  }
  function closePitch() { var m = $('pitch-modal'); if (m) m.hidden = true; PITCH.kind = null; PITCH.id = null; }
  function renderPitchCard() {
    if (PITCH.kind == null) return;
    var token = ++PITCH.token;
    var cv = $('pitch-canvas'); if (!cv) return;
    var waits = [];
    try {
      if (document.fonts && document.fonts.ready) waits.push(document.fonts.ready);
      if (document.fonts && document.fonts.load) {
        ['800 60px Vazirmatn', '700 28px Vazirmatn', '600 22px Vazirmatn', '500 22px Vazirmatn'].forEach(function (f) {
          waits.push(document.fonts.load(f, 'زیلو ۳ بعدی ۰۱۲۳۴۵۶۷۸۹ Elahieh AGG-001'));
        });
      }
    } catch (e) { }
    Promise.all(waits).then(function () {
      if (token !== PITCH.token || PITCH.kind == null) return;
      try {
        var d = pitchData(PITCH.kind, PITCH.id);
        drawPitchCard(cv, d);
      } catch (e) { console.warn('pitch draw', e); }
    }, function () {
      if (token !== PITCH.token || PITCH.kind == null) return;
      try { drawPitchCard(cv, pitchData(PITCH.kind, PITCH.id)); } catch (e) { console.warn('pitch draw', e); }
    });
  }
  function downloadPitch() {
    var cv = $('pitch-canvas'); if (!cv || PITCH.kind == null) return;
    var fname = 'zilo-v6-pitch-' + (PITCH.kind === 'parcel' ? parcelCode(PITCH.id) : AGG.clusters[PITCH.id].id) + '.png';
    function save(blob) {
      if (!blob) { toast('ساخت تصویر ناموفق بود'); return; }
      try {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a'); a.href = url; a.download = fname;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { } }, 2500);
        toast('کارت PNG دانلود شد — آماده ارسال در واتس‌اپ');
      } catch (e) { toast('دانلود ناموفق بود'); }
    }
    if (cv.toBlob) cv.toBlob(save, 'image/png');
    else { try { var a2 = document.createElement('a'); a2.href = cv.toDataURL('image/png'); a2.download = fname; a2.click(); } catch (e) { toast('دانلود ناموفق بود'); } }
  }
  function copyPitchSummary() {
    if (PITCH.kind == null) return;
    var summary = PITCH.kind === 'parcel' ? buildParcelSummary(PITCH.id) : buildAggSummary(PITCH.id);
    copyText(summary).then(function (ok) { toast(ok ? 'متن خلاصه کپی شد — آماده ارسال' : 'کپی ناموفق بود'); });
  }
  function setPitchButton(kind, id, label) {
    var b = $('insp-pitch'); if (!b) return;
    if (!kind || id == null) { b.hidden = true; b.onclick = null; return; }
    b.hidden = false;
    b.title = 'ساخت کارت ارائه گرافیکی PNG ' + (label || '') + ' — آماده ارسال در واتس‌اپ';
    b.onclick = function () { openPitch(kind, id); };
  }
  var pitchAdvisorBound = false;
  function wirePitch() {
    var m = $('pitch-modal'); if (!m) return;
    $('pitch-close').addEventListener('click', closePitch);
    m.addEventListener('click', function (e) { if (e.target === m) closePitch(); });
    $('pitch-download').addEventListener('click', downloadPitch);
    $('pitch-copy').addEventListener('click', copyPitchSummary);
    if (!pitchAdvisorBound) {
      pitchAdvisorBound = true;
      var ni = $('pitch-advisor-name'), pi = $('pitch-advisor-phone');
      var onInput = debounce(function () {
        saveAdvisor({ name: ni ? ni.value : '', phone: pi ? pi.value : '' });
        renderPitchCard();
      }, 180);
      if (ni) ni.addEventListener('input', onInput);
      if (pi) pi.addEventListener('input', onInput);
    }
  }



  /* ------------------------------------------------------------------ *
   * 17.9) v5.1 — دید شفاف پلاک: پنهان‌شدن نرم بناها در زوم نزدیک،
   *       خیابان‌های پرکنتراست، برچسب فارسی معابر، کد پلاک GIS (parcel1)
   *       و پلاک‌های واقعی ثبت‌شده در OpenStreetMap (بدون هیچ شماره ساختگی)
   * ------------------------------------------------------------------ */
  var V51 = {
    autoZoom: 17.2,     // آستانه عمومی پنهان‌شدن بناها
    selZoom: 16.0,      // آستانه وقتی یک قطعه انتخاب/فوکوس شده (flyToParcel موبایل ۱۶٫۲ / دسکتاپ ۱۶٫۸)
    streetsZoom: 15.8,  // آستانه خیابان‌های پررنگ و برچسب معابر
    codeZoom: 17.6,     // آستانه برچسب کد پلاک GIS برای همه قطعات
    osmZoom: 16.2,      // آستانه برچسب پلاک‌های ثبت‌شده OSM
    bldOp: 0.88,
    rl: null,           // roadLabels {names, a:[[ni, lon5, lat5, cls, len], ...]}
    osm: null,          // osmPlaques {n, num, r:[[hn, street, lat, lon, id, isNum], ...]}
    osmLive: null,      // ایندکس رکوردهای با شماره عددی
    rlPool: {}, pcPool: {}, osmPool: {},
    selEl: null, selOvl: null, pcOrder: null,
    updRaf: 0, updTimer: 0, lastUpd: 0,
    txtCache: {}, mctx: null, lastPop: -1
  };

  function v51Fa(s) {
    return String(s == null ? '' : s).replace(/\d/g, function (d) { return FA_DIGITS[+d]; });
  }
  function v51RoadCasingCol() { return state.theme === 'dark' ? 'rgba(3,8,18,0.94)' : 'rgba(28,40,58,0.84)'; }
  function v51RoadInnerCol() {
    return ['match', ['get', 'c'], 0, '#ffffff', 1, '#eef4ff', 2, '#e0ecff', 3, '#d7e2f0', 4, '#cfdae8', 5, '#a9b8cc', '#9fb0c4'];
  }

  /* ---- 17.9.1 بناهای سه‌بعدی: پنهان‌سازی خودکار + کلید دستی ---- */
  function v51AutoHidden() {
    if (!state.autoHide) return false;
    if (state.tour) return false;
    if (state.sim && state.sim.on) return false;   // در شبیه‌ساز، حجم پیشنهادی و زمینه دیده شود
    var z = map ? map.getZoom() : 0;
    if (z >= V51.autoZoom) return true;
    if (state.sel && state.sel.type === 'parcel' && z >= V51.selZoom) return true;
    return false;
  }
  function v51ReconcileOverride() {
    var ov = state.visOverride;
    if (!ov) return;
    var auto = v51AutoHidden();
    if ((ov === 'show' && !auto) || (ov === 'hide' && auto)) state.visOverride = null;
  }
  function v51WantBuildings() {
    if (!state.layers.buildings) return false;
    if (state.visOverride === 'show') return true;
    if (state.visOverride === 'hide') return false;
    return !v51AutoHidden();
  }
  function v51FadeBuildings(show, animate) {
    if (!map || !map.getLayer('buildings-3d')) return;
    var tok = ++state.v51Anim;
    var target = show ? 0.88 : 0;
    function done() {
      setLayoutVis('buildings-3d', show);
      V51.bldOp = target;
      try { map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', target); } catch (e) { }
    }
    if (!animate) { done(); return; }
    if (show) setLayoutVis('buildings-3d', true);
    var start = V51.bldOp;
    if (Math.abs(start - target) < 0.01) { done(); return; }
    var t0 = performance.now(), dur = show ? 260 : 190, fin = false;
    function finish() { if (fin) return; fin = true; clearTimeout(tm); done(); }
    function step(now) {
      if (tok !== state.v51Anim || fin) return;
      var k = Math.max(0, Math.min(1, (now - t0) / dur));
      V51.bldOp = Math.max(0, Math.min(0.88, start + (target - start) * k));
      try { map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', Math.round(V51.bldOp * 100) / 100); } catch (e) { }
      if (k < 1) requestAnimationFrame(step); else finish();
    }
    var tm = setTimeout(function () { if (tok === state.v51Anim) finish(); }, dur + 100);
    requestAnimationFrame(step);
  }
  function v51ApplyBuildings(animate) {
    if (!map) return;
    v51ReconcileOverride();
    var show = v51WantBuildings();
    var prev = state.bldShown;
    state.bldShown = show;
    if (state.tilesReady.buildings) v51FadeBuildings(show, !!animate && prev !== show);
    else if (map.getLayer('buildings-3d')) setLayoutVis('buildings-3d', false);
    document.body.classList.toggle('bld-hidden', !show);
    v51SyncControls();
    v51ScheduleOverlay();
  }
  function v51SetAutoHide(on) {
    state.autoHide = !!on;
    state.visOverride = null;
    v51ApplyBuildings(true);
  }
  function v51ToggleBldPill() {
    var vis = !!state.bldShown;
    if (vis) {
      state.visOverride = 'hide';
    } else {
      if (!state.layers.buildings) {
        state.layers.buildings = true;
        var cb = document.querySelector('input[data-layer="buildings"]'); if (cb) cb.checked = true;
      }
      state.visOverride = 'show';
    }
    v51ReconcileOverride();
    v51ApplyBuildings(true);
  }
  function v51SetStreetsClose(on) {
    state.streetsClose = !!on;
    ['roads-close-casing', 'roads-close-line'].forEach(function (id) { if (map && map.getLayer(id)) setLayoutVis(id, state.streetsClose); });
    v51ApplyRasterFade();
    v51SyncControls();
    v51ScheduleOverlay();
  }
  function v51ApplyRasterFade() {
    if (!map || !map.isStyleLoaded()) return;
    try {
      var on = state.streetsClose;
      if (map.getLayer('base-sat-roads')) map.setPaintProperty('base-sat-roads', 'raster-opacity', on ? ['interpolate', ['linear'], ['zoom'], 15.4, 0.55, 16.8, 0.14] : 0.55);
      if (map.getLayer('base-sat-labels')) map.setPaintProperty('base-sat-labels', 'raster-opacity', on ? ['interpolate', ['linear'], ['zoom'], 15.4, 0.88, 16.6, 0.26] : 0.88);
    } catch (e) { }
  }
  function v51SetShowCodes(on) {
    state.showParcelCodes = !!on;
    v51SyncControls(); v51ForceOverlay();
  }
  function v51SetShowOsm(on) {
    state.showOsmPlaques = !!on;
    if (!on) v51ClosePop();
    v51SyncControls(); v51ForceOverlay();
  }
  function v51SyncControls() {
    var show = !!state.bldShown;
    var pill = $('btn-bld-pill');
    if (pill) {
      pill.classList.toggle('on', show);
      pill.setAttribute('aria-pressed', show ? 'true' : 'false');
      var lb = $('btn-bld-pill-lbl'); if (lb) { var lt = show ? 'ساختمان ۳بعدی' : 'دید زمین'; if (lb.textContent !== lt) lb.textContent = lt; }
      pill.title = show ? 'پنهان‌کردن ساختمان‌های سه‌بعدی برای دیدن پلاک و خیابان‌ها' : 'نمایش ساختمان‌های سه‌بعدی';
    }
    var hb = $('hud-bld'); if (hb) { hb.classList.toggle('on', show); var ht = show ? 'ساختمان ۳بعدی' : 'دید زمین'; if (hb.textContent !== ht) hb.textContent = ht; }
    var hc = $('hud-codes'); if (hc) hc.classList.toggle('on', !!state.showParcelCodes);
    var ho = $('hud-osm'); if (ho) ho.classList.toggle('on', !!state.showOsmPlaques);
    var c1 = $('tgl-autohide'); if (c1 && c1.checked !== !!state.autoHide) c1.checked = !!state.autoHide;
    var c2 = $('tgl-streets'); if (c2 && c2.checked !== !!state.streetsClose) c2.checked = !!state.streetsClose;
    var c3 = $('tgl-parcelcodes'); if (c3 && c3.checked !== !!state.showParcelCodes) c3.checked = !!state.showParcelCodes;
    var c4 = $('tgl-osmplaques'); if (c4 && c4.checked !== !!state.showOsmPlaques) c4.checked = !!state.showOsmPlaques;
  }
  function v51OnView(z) {
    if (!map) return;
    if (z == null) z = map.getZoom();
    if (state.visOverride) v51ReconcileOverride();
    var want = v51WantBuildings();
    if (want !== state.bldShown) v51ApplyBuildings(true);
    var close = z >= V51.streetsZoom;
    if (close !== state._v51Close) {
      state._v51Close = close;
      document.body.classList.toggle('v51-close', close);
      v51SyncControls();
    }
    var hudOn = close || !!(state.sel && state.sel.type === 'parcel' && z >= V51.selZoom);
    if (hudOn !== state._v51Hud) {
      state._v51Hud = hudOn;
      var hud = $('zoom-hud'); if (hud) hud.hidden = !hudOn;
      document.body.classList.toggle('v51-hud', hudOn);
    }
    if (hudOn) {
      var hz = $('hud-z');
      if (hz) { var t = 'زوم ' + v51Fa(z.toFixed(1).replace('.', '٫')); if (hz.textContent !== t) hz.textContent = t; }
    }
    v51ScheduleOverlay();
  }

  /* ---- 17.9.2 داده‌ها و رمزگشایی ---- */
  function v51DecodeRoadLabels() {
    var r = RAW.roadLabels; if (!r || !r.names || !r.a) return;
    V51.rl = { names: r.names, a: r.a };
  }
  function v51DecodeOsm() {
    var r = RAW.osmPlaques; if (!r || !r.r) return;
    V51.osm = { n: r.n || r.r.length, num: r.num || 0, r: r.r };
    var live = [], kept = [];
    for (var i = 0; i < r.r.length; i++) {
      var rec = r.r[i]; if (!rec[5]) continue;
      var dup = false;
      for (var k = 0; k < kept.length; k++) {
        var kr = r.r[kept[k]];
        if (kr[0] === rec[0]) {
          var dx = (rec[3] - kr[3]) * 111320 * Math.cos(35.8 * Math.PI / 180), dy = (rec[2] - kr[2]) * 110540;
          if (Math.sqrt(dx * dx + dy * dy) < 30) { dup = true; break; }
        }
      }
      if (!dup) { kept.push(i); live.push(i); }
    }
    V51.osmLive = live;
    V51.osmView = live.length;
    var c = $('cnt-osm-plq'); if (c) c.textContent = fmt(V51.osmView) + ' نشان یکتا';
  }
  function v51PcOrder() {
    if (V51.pcOrder || !P) return V51.pcOrder;
    var arr = new Array(P.n), i;
    for (i = 0; i < P.n; i++) arr[i] = i;
    var ar = P.attr.area;
    arr.sort(function (a, b) { return ar[b] - ar[a]; });
    V51.pcOrder = arr;
    return arr;
  }

  /* ---- 17.9.3 مرز و گوشه‌های قطعه انتخاب‌شده ---- */
  function v51SetSelOverlay(i) {
    if (!map) return;
    var srcA = map.getSource('sel-parcel'), srcB = map.getSource('sel-parcel-pts');
    if (!srcA) return;
    if (i == null || i < 0 || !P || i >= P.n) {
      V51.selOvl = null;
      try { srcA.setData(EMPTY_FC); if (srcB) srcB.setData(EMPTY_FC); } catch (e) { }
      return;
    }
    var gx = getParcelPolygonEx(i);
    var ring = polyOuter(gx.geom);
    var tries = (V51.selOvl && V51.selOvl.i === i) ? (V51.selOvl.tries || 0) + 1 : 1;
    V51.selOvl = { i: i, exact: !!gx.exact, tries: tries, verts: ring ? ring.length : 0 };
    try {
      srcA.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: gx.geom }] });
      var pts = [];
      if (ring) {
        var rr = ring.slice();
        if (rr.length > 1 && rr[0][0] === rr[rr.length - 1][0] && rr[0][1] === rr[rr.length - 1][1]) rr.pop();
        for (var k = 0; k < rr.length; k++) pts.push({ type: 'Feature', properties: { k: k }, geometry: { type: 'Point', coordinates: rr[k] } });
      }
      if (srcB) srcB.setData({ type: 'FeatureCollection', features: pts });
    } catch (e) { }
  }
  function v51UpgradeSelOverlay() {
    if (!map || !state.sel || state.sel.type !== 'parcel') return;
    var i = state.sel.id, cur = V51.selOvl;
    if (cur && cur.i === i && cur.exact) return;
    if (cur && cur.i === i && cur.tries >= 5) return;
    v51SetSelOverlay(i);
  }

  /* ---- 17.9.4 موتور برچسب DOM (جلوگیری از تداخل + شکل صحیح فارسی) ---- */
  function v51Measure(txt, cls) {
    var key = cls + '|' + txt;
    var c = V51.txtCache[key]; if (c != null) return c;
    if (!V51.mctx) { var cv = document.createElement('canvas'); V51.mctx = cv.getContext('2d'); }
    var font = cls === 'rl0' ? '800 12px Vazirmatn, Tahoma, sans-serif'
      : (cls === 'rl2' ? '700 11px Vazirmatn, Tahoma, sans-serif'
        : (cls === 'rl4' ? '600 10px Vazirmatn, Tahoma, sans-serif'
          : (cls === 'pcs' ? '800 11.5px Vazirmatn, Tahoma, sans-serif'
            : (cls === 'pc' ? '800 10.5px Vazirmatn, Tahoma, sans-serif' : '800 10.5px Vazirmatn, Tahoma, sans-serif'))));
    V51.mctx.font = font;
    c = Math.ceil(V51.mctx.measureText(txt).width) + (cls === 'rl0' ? 22 : (cls === 'pcs' ? 26 : (cls === 'pc' ? 16 : 17)));
    V51.txtCache[key] = c;
    return c;
  }
  function v51ScheduleOverlay() {
    if (!map) return;
    if (V51.updRaf) return;
    var now = performance.now();
    if (map.isMoving() && now - V51.lastUpd < 100) {
      if (V51.updTimer) return;
      V51.updTimer = setTimeout(function () { V51.updTimer = 0; v51ScheduleOverlay(); }, 100);
      return;
    }
    V51.updRaf = requestAnimationFrame(function () {
      V51.updRaf = 0; V51.lastUpd = performance.now();
      try { v51UpdateOverlay(); } catch (e) { console.warn('v51 overlay', e); }
    });
  }
  function v51ForceOverlay() {
    if (V51.updRaf) { try { cancelAnimationFrame(V51.updRaf); } catch (e) { } V51.updRaf = 0; }
    if (V51.updTimer) { clearTimeout(V51.updTimer); V51.updTimer = 0; }
    V51.lastUpd = performance.now();
    try { v51UpdateOverlay(); } catch (e) { console.warn('v51 overlay', e); }
  }
  function v51Reconcile(pool, list, make) {
    var layerEl = $('lbl-layer'); if (!layerEl) return;
    var seen = {}, k;
    for (var i = 0; i < list.length; i++) {
      var it = list[i], el = pool[it.k];
      if (!el) {
        el = make(it);
        el.style.left = '-9999px'; el.style.top = '-9999px';
        layerEl.appendChild(el); pool[it.k] = el;
      }
      if (el.style.display === 'none') el.style.display = '';
      el.style.left = Math.round(it.x) + 'px'; el.style.top = Math.round(it.y) + 'px';
      el._miss = 0; seen[it.k] = 1;
    }
    for (k in pool) {
      if (seen[k]) continue;
      var e = pool[k];
      if (e.style.display !== 'none') e.style.display = 'none';
      e._miss = (e._miss || 0) + 1;
      if (e._miss > 70) { if (e.parentNode) e.parentNode.removeChild(e); delete pool[k]; }
    }
  }
  function v51UpdateOverlay() {
    if (!map || !map.getCanvas || !map.getCanvas()) return;
    var layerEl = $('lbl-layer'); if (!layerEl) return;
    var z = map.getZoom();
    var W = window.innerWidth, H = window.innerHeight;
    var b = map.getBounds();
    var w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
    var M = 80;
    var acc = [];
    function accept(x, y, wd, ht) {
      var r = { l: x - wd / 2 - 4, r: x + wd / 2 + 4, t: y - ht / 2 - 3, b: y + ht / 2 + 3 };
      for (var k = 0; k < acc.length; k++) { var q = acc[k]; if (r.l < q.r && r.r > q.l && r.t < q.b && r.b > q.t) return false; }
      acc.push(r); return true;
    }
    var mob = isMobile();
    var maxRl = mob ? 20 : 42, maxPc = mob ? 9 : 18, maxOsm = mob ? 12 : 30;
    var rlList = [], pcList = [], osmList = [], selList = [];

    /* ۱) کد کامل قطعه انتخاب‌شده (همیشه وقتی انتخاب شده و روی صفحه است) */
    if (state.showParcelCodes && state.sel && state.sel.type === 'parcel' && P) {
      var si = state.sel.id;
      if (si >= 0 && si < P.n && P.cx[si] >= w && P.cx[si] <= e && P.cy[si] >= s && P.cy[si] <= n) {
        var sp = map.project([P.cx[si], P.cy[si]]);
        if (sp.x > -50 && sp.x < W + 50 && sp.y > -50 && sp.y < H + 50) {
          var sTxt = 'کد پلاک GIS: ' + v51Fa(parcelCode(si));
          var sW = v51Measure(sTxt, 'pcs');
          var sx = clamp(sp.x, Math.min(130, W / 2), W - Math.min(130, W / 2));
          var sy = clamp(sp.y + 34, 70, H - 70);
          accept(sx, sy, sW, 23);
          selList.push({ k: 'sel', x: sx, y: sy, t: sTxt });
        }
      }
    }

    /* ۲) کد کوتاه پلاک GIS (parcel1) — ۷ رقم آخر که در کل ۳۴٬۹۱۵ قطعه یکتاست */
    if (state.showParcelCodes && P && z >= V51.codeZoom) {
      var order = v51PcOrder() || [];
      var areaArr = P.attr.area;
      for (var oi = 0; oi < order.length && pcList.length < maxPc; oi++) {
        var pi = order[oi];
        if (state.sel && state.sel.type === 'parcel' && state.sel.id === pi) continue;
        var px0 = P.cx[pi], py0 = P.cy[pi];
        if (px0 < w || px0 > e || py0 < s || py0 > n) continue;
        var pp = map.project([px0, py0]);
        if (pp.x < -M || pp.x > W + M || pp.y < -M || pp.y > H + M) continue;
        var code = parcelCode(pi);
        var txt = v51Fa(code.slice(4));
        var wd = v51Measure(txt, 'pc');
        if (!accept(pp.x, pp.y, wd, 19)) continue;
        pcList.push({ k: 'pc' + pi, i: pi, x: pp.x, y: pp.y, t: txt, full: code });
      }
    }

    /* ۳) پلاک‌های واقعی ثبت‌شده OSM — فقط شماره‌های عددی */
    if (state.showOsmPlaques && V51.osm && V51.osmLive && z >= V51.osmZoom) {
      var live = V51.osmLive, recs = V51.osm.r;
      for (var li = 0; li < live.length && osmList.length < maxOsm; li++) {
        var idx = live[li], rr = recs[idx];
        var lat = rr[2], lon = rr[3];
        if (lon < w || lon > e || lat < s || lat > n) continue;
        var op = map.project([lon, lat]);
        if (op.x < -M || op.x > W + M || op.y < -M || op.y > H + M) continue;
        var ot = 'پ ' + rr[0];
        var ow = v51Measure(ot, 'osm');
        if (!accept(op.x, op.y, ow, 19)) continue;
        osmList.push({ k: 'o' + idx, i: idx, x: op.x, y: op.y, t: ot });
      }
    }

    /* ۴) نام فارسی معابر از لایه ۱۴۰۲ (DOM؛ شکل‌دهی فارسی در مرورگر صحیح است) */
    if (state.streetsClose && V51.rl && z >= V51.streetsZoom) {
      var maxCls = z >= 16.6 ? 6 : 3;
      var arr = V51.rl.a, names = V51.rl.names;
      var rc = [];
      for (var ri = 0; ri < arr.length; ri++) {
        var a = arr[ri];
        if (a[3] > maxCls) continue;
        var lon2 = a[1] / 1e5, lat2 = a[2] / 1e5;
        if (lon2 < w || lon2 > e || lat2 < s || lat2 > n) continue;
        rc.push(ri);
      }
      rc.sort(function (ia, ib) { var a = arr[ia], b = arr[ib]; return (a[3] - b[3]) || (b[4] - a[4]); });
      for (var rk = 0; rk < rc.length && rlList.length < maxRl; rk++) {
        var ai = rc[rk], ar = arr[ai];
        var nm = names[ar[0]]; if (!nm) continue;
        var rp = map.project([ar[1] / 1e5, ar[2] / 1e5]);
        if (rp.x < -M || rp.x > W + M || rp.y < -M || rp.y > H + M) continue;
        var kcls = ar[3] <= 1 ? 'rl0' : (ar[3] <= 3 ? 'rl2' : 'rl4');
        var rw = v51Measure(nm, kcls);
        if (!accept(rp.x, rp.y, rw, kcls === 'rl0' ? 22 : (kcls === 'rl2' ? 20 : 18))) continue;
        rlList.push({ k: 'r' + ai, x: rp.x, y: rp.y, t: nm, c: kcls });
      }
    }

    v51Reconcile(V51.rlPool, rlList, function (it) {
      var el = document.createElement('div'); el.className = 'rl ' + it.c; el.textContent = it.t; el.setAttribute('dir', 'rtl'); return el;
    });
    v51Reconcile(V51.pcPool, pcList, function (it) {
      var el = document.createElement('div'); el.className = 'pc'; el.textContent = it.t; el.title = 'کد پلاک GIS (parcel1) — کد کامل: ' + it.full; return el;
    });
    v51Reconcile(V51.osmPool, osmList, function (it) {
      var el = document.createElement('button'); el.type = 'button'; el.className = 'plq'; el.dataset.osm = it.i; el.textContent = it.t;
      el.title = 'پلاک ثبت‌شده OpenStreetMap — برای جزئیات کلیک کنید'; return el;
    });
    if (!V51.selEl) { V51.selEl = document.createElement('div'); V51.selEl.className = 'pc pcs'; layerEl.appendChild(V51.selEl); }
    var se = V51.selEl;
    if (selList.length) {
      se.style.display = ''; se.style.left = Math.round(selList[0].x) + 'px'; se.style.top = Math.round(selList[0].y) + 'px';
      if (se.textContent !== selList[0].t) se.textContent = selList[0].t;
    } else if (se.style.display !== 'none') se.style.display = 'none';
  }

  /* ---- 17.9.5 پنجره کوچک پلاک OSM ---- */
  function v51OpenPop(oi, x, y) {
    if (!V51.osm) return;
    var r = V51.osm.r[oi]; if (!r) return;
    var pop = $('plaque-pop'); if (!pop) return;
    var street = String(r[1] || '').trim();
    pop.innerHTML =
      '<button type="button" class="pp-x" aria-label="بستن">×</button>' +
      '<div class="pp-head"><span class="pp-badge">پ ' + esc(r[0]) + '</span><span class="pp-src">OpenStreetMap</span></div>' +
      '<div class="pp-row"><span>معبر:</span><b>' + (street ? esc(street) : '<em>نام معبر در OSM ثبت نشده</em>') + '</b></div>' +
      '<div class="pp-note">فقط نقاط ثبت‌شده — این شماره از داده OpenStreetMap است و بانک کامل پلاک‌های درب شهرداری عمومی نیست.</div>' +
      '<div class="pp-row pp-meta"><span>مختصات ثبت‌شده:</span><bdi dir="ltr" class="num">' + (+r[2]).toFixed(6) + ' , ' + (+r[3]).toFixed(6) + '</bdi><span class="pp-id">' + esc(r[4] || '') + '</span></div>';
    pop.hidden = false;
    pop.style.left = '0px'; pop.style.top = '0px';
    var pw = pop.offsetWidth || 252, ph = pop.offsetHeight || 140;
    var W = window.innerWidth, H = window.innerHeight;
    var px = clamp(x + 16, 8, Math.max(8, W - pw - 8));
    var py = (y + 18 + ph < H - 70) ? y + 18 : y - ph - 12;
    py = clamp(py, 66, Math.max(66, H - ph - 10));
    pop.style.left = px + 'px'; pop.style.top = py + 'px';
    V51.lastPop = oi;
  }
  function v51ClosePop() {
    var pop = $('plaque-pop'); if (pop && !pop.hidden) pop.hidden = true;
    V51.lastPop = -1;
  }
  function v51WireUi() {
    var pill = $('btn-bld-pill'); if (pill) pill.addEventListener('click', v51ToggleBldPill);
    var c1 = $('tgl-autohide'); if (c1) c1.addEventListener('change', function () { v51SetAutoHide(c1.checked); });
    var c2 = $('tgl-streets'); if (c2) c2.addEventListener('change', function () { v51SetStreetsClose(c2.checked); });
    var c3 = $('tgl-parcelcodes'); if (c3) c3.addEventListener('change', function () { v51SetShowCodes(c3.checked); });
    var c4 = $('tgl-osmplaques'); if (c4) c4.addEventListener('change', function () { v51SetShowOsm(c4.checked); });
    var hud = $('zoom-hud');
    if (hud) hud.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-hud]'); if (!b) return;
      var act = b.dataset.hud;
      if (act === 'bld') v51ToggleBldPill();
      else if (act === 'codes') v51SetShowCodes(!state.showParcelCodes);
      else if (act === 'osm') v51SetShowOsm(!state.showOsmPlaques);
    });
    var layerEl = $('lbl-layer');
    if (layerEl) layerEl.addEventListener('click', function (ev) {
      var b = ev.target.closest('.plq'); if (!b) return;
      ev.stopPropagation();
      var rc = b.getBoundingClientRect();
      v51OpenPop(+b.dataset.osm, rc.left + rc.width / 2, rc.top + rc.height / 2);
    });
    var popEl = $('plaque-pop');
    if (popEl) popEl.addEventListener('click', function (ev) { if (ev.target.closest('.pp-x')) v51ClosePop(); });
    document.addEventListener('click', function (ev) {
      if (!ev.target.closest) return;
      if (ev.target.closest('.plq') || ev.target.closest('#plaque-pop')) return;
      v51ClosePop();
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') v51ClosePop(); });
    window.addEventListener('resize', function () { v51ScheduleOverlay(); v51SyncControls(); });
    if (map) {
      map.on('moveend', function () { V51.lastUpd = 0; v51ScheduleOverlay(); });
      map.on('rotate', v51ScheduleOverlay);
      map.on('pitch', v51ScheduleOverlay);
    }
    v51ApplyRasterFade();
    v51SyncControls();
  }

  /* ------------------------------------------------------------------ *
   * 18) راه‌اندازی — نسخه ۵: بارگذاری دو موجی موازی
   *    موج ۱ (بلاک‌کنندهٔ نخستین رنگ‌آمیزی): core, towers, tiles_parcels
   *    موج ۲ (پس از نخستین رنگ‌آمیزی، موازی، با نشانگر پیشرفت): parcels, tiles_buildings,
   *          buildings, zoning, parks, roads, tiles_roads, aggregations, dashboard, tours
   * ------------------------------------------------------------------ */
  var WAVE_A = [
    ['core', 18, 'بارگذاری هسته، محله‌ها و ۲۲۴ برج شاخص…'],
    ['market_prices', 1, 'بارگذاری مرجع قیمت نوساز ۱۵۰م+ (دی ۱۴۰۵)…'],
    ['towers', 8, 'آماده‌سازی ۲۲۴ برج شاخص…'],
    ['tiles_parcels', 74, 'بارگذاری کاشی‌های برداری قطعات…']
  ];
  var WAVE_B = [
    ['parcels', 22, 'بارگذاری ۳۴٬۹۱۵ قطعه parcel1…'],
    ['tiles_buildings', 17, 'بارگذاری کاشی‌های سه‌بعدی ساختمان‌ها…'],
    ['buildings', 12, 'بارگذاری ۲۴٬۵۶۶ ساختمان ۱۴۰۲…'],
    ['zoning', 10, 'بارگذاری پهنه‌بندی ۱۴۰۰ (۳۰۵ ناحیه)…'],
    ['parks', 5, 'بارگذاری پارک، مترو و میراث…'],
    ['roads', 4, 'بارگذاری ۷٬۸۱۷ معبر…'],
    ['tiles_roads', 9, 'بارگذاری کاشی‌های برداری معابر…'],
    ['aggregations', 6, 'بارگذاری بسته‌های تجمیعی (موتور هم‌مرزی)…'],
    ['dashboard', 2, 'بارگذاری ماتریس تحلیل ۲۵ محله…'],
    ['tours', 2, 'آماده‌سازی تورهای هوایی سه‌بعدی…'],
    ['road_labels', 3, 'بارگذاری نام معابر برای برچسب فارسی…'],
    ['osm_plaques', 3, 'بارگذاری پلاک‌های ثبت‌شده OSM…']
  ];

  function onWaveBItem(name) {
    if (name === 'parcels') { decodeParcelsStage(); onParcelsReady(); }
    else if (name === 'tiles_buildings') {
      state.tilesReady.buildings = true;
      v51ApplyBuildings(false);
    }
    else if (name === 'buildings') {
      if (RAW.buildings && !B) B = { n: RAW.buildings.n, attr: decodeAttrs(RAW.buildings, RAW.buildings.n) };
      var cb = $('cnt-bld'); if (cb && B) cb.textContent = fmt(B.n);
    }
    else if (name === 'zoning') {
      decodeZoningStage();
      if (map && map.getSource('zoning') && ZONING) { try { map.getSource('zoning').setData(ZONING); } catch (e) { } }
    }
    else if (name === 'parks') {
      PARKS = RAW.parks;
      if (map && map.getSource('parks') && PARKS) { try { map.getSource('parks').setData(PARKS); } catch (e) { } }
    }
    else if (name === 'roads') { if (RAW.roads && !R) R = { n: RAW.roads.n, attr: decodeAttrs(RAW.roads, RAW.roads.n) }; }
    else if (name === 'tiles_roads') {
      state.tilesReady.roads = true;
      if (map && map.getLayer('roads-line') && state.basemap === 'offline') setLayoutVis('roads-line', true);
    }
    else if (name === 'aggregations') { decodeAggStage(); onAggReady(); }
    else if (name === 'dashboard') { DASH = RAW.dashboard; }
    else if (name === 'tours') { TOURS = RAW.tours; }
    else if (name === 'road_labels') { v51DecodeRoadLabels(); v51SyncControls(); v51ScheduleOverlay(); }
    else if (name === 'osm_plaques') { v51DecodeOsm(); v51SyncControls(); v51ScheduleOverlay(); }
  }
  function onParcelsReady() {
    updateRmCounts();
    updateBuiltFilterStatus();
    renderParcelLegend();
    applyBuiltFilterToMap();
    loadShortlist();
    populateOppFilters();
    if (state.drawer === 'opps') { if (state.oppsTab === 'agg') renderAggs(); else renderOpps(); }
  }
  function onAggReady() {
    if (map && map.getSource('aggregations') && state.aggFC) { try { map.getSource('aggregations').setData(state.aggFC); } catch (e) { } }
    populateAggFilters();
    if (state.drawer === 'opps' && state.oppsTab === 'agg') renderAggs();
    if (state.drawer === 'shortlist') renderShortlist();
  }

  function startPhase2() {
    var el = $('bg-load'), txt = $('bg-load-txt'), fill = $('bg-load-fill');
    if (el) { el.hidden = false; el.classList.remove('done'); }
    var total = 0, done = 0;
    WAVE_B.forEach(function (s) { total += s[1]; });
    function tick() {
      var pct = Math.round(done / total * 100);
      if (fill) fill.style.width = pct + '%';
      if (txt) txt.textContent = 'تکمیل جزئیات نقشه: ' + fmt(pct) + '٪';
    }
    tick();
    var jobs = WAVE_B.map(function (st) {
      var name = st[0];
      return loadScript('data/' + name + '.js').then(function () {
        try { onWaveBItem(name); } catch (e) { console.warn('waveB handler ' + name, e); }
        done += st[1]; tick();
      }, function (err) {
        done += st[1]; tick();
        console.warn('waveB load FAIL', name, err && err.message ? err.message : err);
      });
    });
    Promise.all(jobs).then(function () { finishPhase2(); });
  }
  function finishPhase2() {
    state.phase2 = true;
    try { renderInfo(); } catch (e) { }
    try { applyUrlTarget(); } catch (e) { console.warn('deep link', e); }
    state.urlReady = true;
    try { syncUrl(); } catch (e) { }
    var el = $('bg-load'), txt = $('bg-load-txt'), fill = $('bg-load-fill');
    if (fill) fill.style.width = '100%';
    if (txt) txt.textContent = 'همه جزئیات آماده است';
    if (el) setTimeout(function () { el.classList.add('done'); setTimeout(function () { el.hidden = true; }, 460); }, 420);
    if (window.__ZD2) window.__ZD2.phase2Ready = true;
  }

  function onMapLoad() {
    BOOT.timing.mapLoad = performance.now() - BOOT.t0;
    map.resize();
    // v4: نمای آغازین — قاب‌بندی «هسته سه‌بعدی» (قطعات parcel1 فقط از زوم ≥۱۵ کاشی دارند) تا نخستین رنگ‌آمیزی
    // واقعاً قطعات رنگی و برج‌ها را نشان دهد؛ دکمه بازنشانی همان نمای کل منطقه را می‌دهد.
    fitInitialView(false);
    applyThemeToMap();
    addDomMarkers();
    // اعمال وضعیت اولیه (پیش‌فرض یا پارامترهای URL) روی لایه‌ها و کنترل‌ها
    setColorMode(state.colorMode, { sync: false });
    setBuiltFilter(state.builtFilter, { sync: false });
    setRmOnly(state.rmOnly, { silent: true, sync: false });
    setBasemapLabels(state.labels);
    v51ApplyRasterFade();
    v51ApplyBuildings(false);
    v51SyncControls();
    onZoomUi();
    updateCompass();
    $('cnt-bld').textContent = B ? fmt(B.n) : '…';
    $('kpi-parcels').textContent = fmt(CORE.meta.counts.parcels);
    $('kpi-towers').textContent = fmt(CORE.meta.counts.landmarks);
    $('kpi-jv').textContent = FMT.score(CORE.meta.jvStats.meanEligible);
    state.ready = true;
    try { syncMobileUi(); scheduleLabelLayout(); } catch (e) { }
    BOOT.timing.firstPaint = performance.now() - BOOT.t0;
    requestAnimationFrame(function () {
      setTimeout(function () {
        $('loader').classList.add('done');
        window.__ZD2.booted = 2;
        startPhase2();
      }, 220);
    });
  }

  async function boot() {
    try {
      // theme
      try { var th = localStorage.getItem('zd2_theme'); if (th === 'light' || th === 'dark') state.theme = th; } catch (e) { }
      document.documentElement.dataset.theme = state.theme;
      if (!$('vignette')) { var vg = document.createElement('div'); vg.id = 'vignette'; $('app').appendChild(vg); }
      applyUrlPreMap();

      // ---- موج ۱: فقط آنچه نخستین رنگ‌آمیزی نقشه لازم دارد (موازی) ----
      var totalA = 0, doneA = 0;
      WAVE_A.forEach(function (s) { totalA += s[1]; });
      setLoader(8, 'بارگذاری هسته و کاشی‌های نقشه…');
      await Promise.all(WAVE_A.map(function (st) {
        return loadScript('data/' + st[0] + '.js').then(function () {
          doneA += st[1];
          setLoader(Math.round(10 + doneA / totalA * 44), st[2].replace('…', ' ✓'));
        });
      }));
      state.tilesReady.parcels = true;

      setLoader(58, 'رمزگشایی هسته، برج‌ها و ساخت مدل…');
      await nextFrame();
      var tD = performance.now();
      decodeCoreStage();
      BOOT.timing.decode = performance.now() - tD;
      setLoader(64, 'راه‌اندازی موتور نقشه سه‌بعدی (WebGL)…');
      await nextFrame();

      state.sl = { parcels: [], landmarks: [] };
      syncMobileUi();
      buildSearch();
      initSearchEvents();
      initOpps();

      var tM = performance.now();
      initMap();
      BOOT.timing.mapInit = performance.now() - tM;
      initMapEvents();
      wireUi();
      wireDockGrab();
      setLoader(78, 'بارگذاری نقشه پایه و کاشی‌ها…');
      map.once('load', onMapLoad);

      // hooks for verification / debugging
      window.__ZD2 = {
        booted: 1, state: state, meta: CORE.meta, timing: BOOT.timing,
        get map() { return map; },
        selectParcel: selectParcel, selectLandmark: selectLandmark, selectBuilding: selectBuilding,
        selectZoning: selectZoning, selectCommunity: selectCommunity,
        setBasemap: setBasemap, setColorMode: setColorMode, setLayer: setLayer, setTheme: setTheme,
        setBuiltFilter: setBuiltFilter, aggBuiltStatus: aggBuiltStatus, get builtCounts() { return P ? P.builtCounts.slice() : []; },
        fitDistrict: fitDistrict, set3D: set3D, openOpps: openOpps, openShortlist: openShortlist, closeDrawer: closeDrawer,
        searchAll: searchAll, pickSearch: pickSearchResult, toggleStar: toggleStar,
        renderOpps: renderOpps, filteredOpps: filteredOpps, buildParcelSummary: buildParcelSummary,
        defaultCalc: defaultCalc, backFromInspector: backFromInspector, setOrbit: setOrbit,
        get parcelCount() { return P ? P.n : 0; }, get buildingCount() { return B ? B.n : 0; },
        get roadCount() { return R ? R.n : 0; },
        zoningColor: function (zc) { return state.zcColors[zc]; },
        parcelCenter: function (i) { return [P.cx[i], P.cy[i]]; },
        landmarkCenter: function (i) { return [CORE.landmarks[i].lon, CORE.landmarks[i].lat]; },
        tileStats: function () { return { loaded: state.tiles.loaded.size, err: state.tiles.err.size, basemap: state.basemap }; },
        // v3 hooks
        selectAgg: selectAgg, renderAggs: renderAggs, setOppsTab: setOppsTab, filteredAggs: filteredAggs,
        buildAggSummary: buildAggSummary, aggClusterCount: function () { return AGG ? AGG.clusters.length : 0; },
        openHoods: openHoods, closeHoods: closeHoods, renderHoods: renderHoods,
        openTourPicker: openTourPicker, startTour: startTour, tourNext: tourNext, tourPrev: tourPrev,
        pauseTour: pauseTour, exitTour: exitTour, layoutLabels: layoutLabels,
        get dash() { return DASH; }, get aggs() { return AGG; }, get tours() { return TOURS; },
        // v6.1 hooks — قالب‌بندی واحد اعداد و اتصال بنا↔پلاک
        fmt: FMT, VER: VER,
        // v6.2 hooks — مرجع قیمت نوساز ۱۵۰م+ (دی ۱۴۰۵)
        get mp() { return mpIndex(); }, mpForHood: mpForHood, mpChipsForHood: mpChipsForHood, mpEntryByKey: mpEntryByKey,
        mpSourceLine: mpSourceLine, mpShortBadge: mpShortBadge, mpStat: mpStat,
        priceRange: function () { return { min: PRICE_MIN, max: PRICE_MAX, step: PRICE_STEP }; },
        get priceMode() { return state.priceMode; }, setPriceMode: function (m) { state.priceMode = m === 'mean' ? 'mean' : 'median'; },
        parcelCodeOf: function (i) { return parcelCode(i); },
        parcelUnderPoint: parcelUnderPoint, nearestParcels: nearestParcels,
        buildingLink: function (i) { return state.bldParcel && state.bldParcel.bld === i ? state.bldParcel : null; },
        areaOf: function (kind, id) { return kind === 'parcel' ? P.attr.area[id] : (AGG ? AGG.clusters[id].area : null); },
        // v4 hooks
        version: VER,
        get rules() { return CORE.zoningRules; }, get coreMeta() { return CORE.meta; }, get aggMeta() { return AGG ? AGG.meta : null; },
        setRmOnly: setRmOnly, rmInfo: function () { return P && P.rmCounts ? P.rmCounts : null; },
        zgCounts: function () { return P && P.zgCounts ? P.zgCounts : null; },
        setBasemapLabels: setBasemapLabels, get labels() { return state.labels; },
        get labelsAuto() { return state.labelsAuto; },
        parseUrlState: parseUrlState, applyUrlTarget: applyUrlTarget, buildShareUrl: buildShareUrl, syncUrl: syncUrl,
        findParcelByParam: findParcelByParam, findAggByParam: findAggByParam, findTowerByParam: findTowerByParam, findHoodByParam: findHoodByParam,
        get phase2() { return state.phase2; },
        get tilesReady() { return state.tilesReady; },
        get url() { return location.href; },
        // v5 hooks — شبیه‌ساز، سهولت معامله، کارت ارائه، مقایسه و رشد محله‌ها
        get sim() { return state.sim; },
        initSim: initSim, clearSim: clearSim, setSimOn: setSimOn, setSimFloors: setSimFloors, setSimCone: setSimCone, setSimBefore: setSimBefore,
        simMetrics: function () { return state.sim ? simMetrics(state.sim) : null; },
        simNorth: function () { return state.sim ? state.sim.north : null; },
        parcelDealEase: parcelDealEase, aggDealEase: aggDealEase, dealEaseCompute: dealEaseCompute,
        openPitch: openPitch, closePitch: closePitch, pitchData: pitchData, downloadPitch: downloadPitch,
        setPitchButton: setPitchButton,
        cmpItem: cmpItem, compareTable: compareTable,
        get shortlist() { return state.sl; },
        setHoodsMode: setHoodsMode, get hoodsMode() { return state.hoodsMode; },
        get ghostFeatures() { try { return map && map.getSource('ghost') && map.getSource('ghost')._data ? map.getSource('ghost')._data.features.length : 0; } catch (e) { return -1; } },
        get coneFeatures() { try { return map && map.getSource('north-cone') && map.getSource('north-cone')._data ? map.getSource('north-cone')._data.features.length : 0; } catch (e) { return -1; } }
      };
      // v5.1 hooks — دید شفاف پلاک، خیابان‌ها و پلاک‌ها
      window.__ZD2.v51 = {
        snapshot: function () {
          return {
            autoHide: !!state.autoHide, streetsClose: !!state.streetsClose, showCodes: !!state.showParcelCodes, showOsm: !!state.showOsmPlaques,
            visOverride: state.visOverride, bldShown: !!state.bldShown, bldLayout: map && map.getLayer('buildings-3d') ? map.getLayoutProperty('buildings-3d', 'visibility') : null,
            bldOpacity: map && map.getLayer('buildings-3d') ? map.getPaintProperty('buildings-3d', 'fill-extrusion-opacity') : null,
            zoom: map ? map.getZoom() : null, hud: !!(state._v51Hud), close: !!state._v51Close,
            selOvl: V51.selOvl, rlCount: V51.rl ? V51.rl.a.length : 0, osmN: V51.osm ? V51.osm.n : 0, osmNum: V51.osm ? V51.osm.num : 0,
            rlShown: Object.keys(V51.rlPool).filter(function (k) { return V51.rlPool[k].style.display !== 'none'; }).length,
            pcShown: Object.keys(V51.pcPool).filter(function (k) { return V51.pcPool[k].style.display !== 'none'; }).length,
            osmShown: Object.keys(V51.osmPool).filter(function (k) { return V51.osmPool[k].style.display !== 'none'; }).length, osmView: V51.osmView || 0,
            selPill: V51.selEl && V51.selEl.style.display !== 'none' ? V51.selEl.textContent : ''
          };
        },
        setAutoHide: v51SetAutoHide, setStreetsClose: v51SetStreetsClose, setShowCodes: v51SetShowCodes, setShowOsm: v51SetShowOsm,
        togglePill: v51ToggleBldPill, applyBuildings: v51ApplyBuildings, refresh: v51ForceOverlay, openPop: v51OpenPop, closePop: v51ClosePop,
        streetLayers: function () { return { casing: map && map.getLayer('roads-close-casing') ? map.getLayoutProperty('roads-close-casing', 'visibility') : null, line: map && map.getLayer('roads-close-line') ? map.getLayoutProperty('roads-close-line', 'visibility') : null }; }
      };
    } catch (err) {
      console.error('BOOT ERROR', err);
      var s = $('loader-step'); if (s) { s.textContent = 'خطا در راه‌اندازی: ' + (err && err.message ? err.message : err); s.style.color = '#fb7185'; }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
