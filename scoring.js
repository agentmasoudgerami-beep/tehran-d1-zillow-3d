/* =====================================================================
   زیلو ۳ بعدی — scoring.js (نسخه ۶.۲)
   منطق امتیازدهی مشارکت (JV Score) و ماشین‌حساب مشارکت در ساخت
   قواعد پهنه از تنها منبع معتبر «ضوابط و مقررات طرح تفصیلی یکپارچه شهر تهران —
   اصلاحی شهریور ۱۳۹۸» (جدول‌های ۱ تا ۴) خوانده شده و قواعد فصل دوم
   (تفکیک/تجمیع، بلندمرتبه، پارکینگ، باغات) از نسخه اردیبهشت ۱۳۹۱ است.
   همه اعداد قواعد پهنه «برآورد تحلیلی» هستند و جایگزین دستور نقشه رسمی
   شهرداری تهران نیستند.
   ===================================================================== */
(function (global) {
  'use strict';

  var JV_WEIGHTS = [
    { key: 'sA', k: 'area',     label: 'مساحت و تجمیع',      weight: 22, color: '#38bdf8',
      desc: 'تناسب مساحت قطعه برای تجمیع و ساخت (بهترین بازه ۸۰۰ تا ۳٬۵۰۰ مترمربع؛ بازه مفید ۳۰۰ تا ۵٬۰۰۰).' },
    { key: 'sZ', k: 'zoning',   label: 'پهنه و قابلیت ساخت', weight: 24, color: '#a78bfa',
      desc: 'قابلیت ساخت مبتنی بر حداکثر تراکم رسمی کد پهنه ۱۴۰۰ در جدول‌های طرح تفصیلی (اصلاحی شهریور ۱۳۹۸): build = ۱۰۰×(۱−e^(−FAR/2.2))؛ کدهای شرطی با فرض محافظه‌کارانه. G حفاظت سبز غیرقابل ساخت.' },
    { key: 'sG', k: 'geom',     label: 'هندسه قطعه',         weight: 16, color: '#2dd4a7',
      desc: 'ترکیب ضریب فشردگی، پُرشدگی مستطیل محیطی، بر و عمق و نسبت اضلاع.' },
    { key: 'sT', k: 'teardown', label: 'پتانسیل تخریب/نوسازی', weight: 16, color: '#f5c451',
      desc: 'هرچه سطح اشغال بنای موجود کمتر باشد (یا فاقد بنای ثبت‌شده)، پتانسیل تخریب و نوسازی بیشتر است.' },
    { key: 'sX', k: 'access',   label: 'دسترسی به معبر',     weight: 12, color: '#fb923c',
      desc: 'فاصله مرکز قطعه تا نزدیک‌ترین معبر اصلی (بزرگراه/خیابان اصلی/فرعی درجه ۱ و ۲).' },
    { key: 'sM', k: 'market',   label: 'بازار محله',         weight: 10, color: '#c084fc',
      desc: 'سطح قیمتی محله (تیر ۱ لوکس: الهیه، زعفرانیه، محمودیه/فرشته، باغ فردوس تا تیر پایین).' }
  ];

  /* پله‌های رنگی امتیاز مشارکت: از خاکستری سرد → کهربایی → زمردی → طلایی */
  var JV_BANDS = [
    { max: 40, color: '#475569', label: 'کم‌جاذبه',   range: '۰ تا ۴۰' },
    { max: 55, color: '#a05f2a', label: 'ضعیف',      range: '۴۰ تا ۵۵' },
    { max: 65, color: '#e0902a', label: 'متوسط',     range: '۵۵ تا ۶۵' },
    { max: 75, color: '#2dd4a7', label: 'خوب',       range: '۶۵ تا ۷۵' },
    { max: 85, color: '#10b981', label: 'قوی',       range: '۷۵ تا ۸۵' },
    { max: 101, color: '#fbbf24', label: 'ممتاز',     range: '۸۵ تا ۱۰۰' }
  ];

  var AREA_BANDS = [
    { max: 300, color: '#475569', label: 'کمتر از ۳۰۰ م²' },
    { max: 600, color: '#155e75', label: '۳۰۰ تا ۶۰۰ م²' },
    { max: 1000, color: '#0e7490', label: '۶۰۰ تا ۱٬۰۰۰ م²' },
    { max: 2000, color: '#06b6d4', label: '۱٬۰۰۰ تا ۲٬۰۰۰ م²' },
    { max: 5000, color: '#67e8f9', label: '۲٬۰۰۰ تا ۵٬۰۰۰ م²' },
    { max: 1e12, color: '#fbbf24', label: 'بیش از ۵٬۰۰۰ م²' }
  ];

  /* v3.1 — وضعیت ساخت: تفکیک زمین / کم‌تراکم / ساخته‌شده / پرتراکم بر اساس پوشش بنای ۱۴۰۲ */
  var BUILT_BANDS = [
    { key: 'land',  label: 'فاقد بنا (زمین)',    tag: 'زمین / فاقد بنا', color: '#f59e0b', range: 'پوشش ۰٪' },
    { key: 'low',   label: 'کم‌تراکم (۱–۳۵٪)',   tag: 'کم‌تراکم',        color: '#10b981', range: 'پوشش ۱ تا ۳۵٪' },
    { key: 'built', label: 'ساخته‌شده (۳۵–۶۵٪)', tag: 'ساخته‌شده',       color: '#3b82f6', range: 'پوشش ۳۵ تا ۶۵٪' },
    { key: 'dense', label: 'پرتراکم (بیش از ۶۵٪)', tag: 'پرتراکم',         color: '#64748b', range: 'بیش از ۶۵٪ پوشش' }
  ];
  var BUILT_CAVEAT = 'مبتنی بر هم‌پوشانی با لایه ساختمان‌های ۱۴۰۲ — فاقد بنا ≠ حتماً زمین بایر (نیازمند بازدید میدانی)';
  function builtBucket(cov) {
    cov = +cov || 0;
    if (cov <= 0) return 0;
    if (cov <= 35) return 1;
    if (cov <= 65) return 2;
    return 3;
  }
  function builtBand(cov) { return BUILT_BANDS[builtBucket(cov)]; }

  var GROUP_COLORS = { R: '#14b8a6', M: '#8b5cf6', S: '#f97316', G: '#65a30d' };
  var GROUP_VARIANTS = {
    R: ['#14b8a6', '#0d9488', '#2dd4a7', '#5eead4', '#0f766e', '#99f6e4'],
    M: ['#8b5cf6', '#7c3aed', '#a78bfa', '#6d28d9', '#c4b5fd'],
    S: ['#f97316', '#ea580c', '#fb923c', '#fdba74', '#c2410c'],
    G: ['#65a30d', '#84cc16', '#4d7c0f', '#a3e635', '#3f6212']
  };

  /* مصالح ثابت حساب مشارکت */
  var FEE_RATIO = 0.08;   // عوارض، نظارت و هزینه‌های پیش‌بینی‌نشده (٪ هزینه ساخت)
  var EFF_RATIO = 0.85;   // نسبت زیربنای قابل‌فروش (مفید) به زیربنای ناخالص

  /* قیمت فروش پیش‌فرض (میلیون تومان بر مترمربع) بر اساس تیر بازار محله — فرض قابل ویرایش */
  function priceDefault(tier) {
    if (tier >= 95) return 170;
    if (tier >= 80) return 130;
    if (tier >= 68) return 108;
    if (tier >= 60) return 96;
    if (tier >= 48) return 82;
    return 68;
  }

  function jvBand(score) {
    for (var i = 0; i < JV_BANDS.length; i++) if (score < JV_BANDS[i].max) return JV_BANDS[i];
    return JV_BANDS[JV_BANDS.length - 1];
  }

  function jvRating(score) {
    if (score >= 85) return { label: 'فرصت ممتاز', cls: 'gold' };
    if (score >= 75) return { label: 'فرصت قوی', cls: 'emerald' };
    if (score >= 65) return { label: 'قابل بررسی', cls: 'teal' };
    if (score >= 50) return { label: 'متوسط', cls: 'amber' };
    if (score >= 40) return { label: 'ضعیف', cls: 'slate' };
    return { label: 'کم‌جاذبه', cls: 'slate' };
  }

  /**
   * ماشین‌حساب مشارکت در ساخت (زنده)
   * ارقام پولی بر حسب «میلیون تومان» وارد می‌شوند و خروجی «میلیارد تومان» است.
   */
  function calcJV(p) {
    var area = Math.max(0, +p.area || 0);
    var occ = Math.max(0, +p.occ || 0) / 100;
    var floors = Math.max(0, +p.floors || 0);
    var ownerShare = Math.max(0, Math.min(100, +p.ownerShare || 0)) / 100;
    var costPerM2 = Math.max(0, +p.cost || 0);
    var pricePerM2 = Math.max(0, +p.price || 0);
    var eff = (p.eff == null ? EFF_RATIO : +p.eff);

    var gross = area * occ * floors;               // زیربنای ناخالص (م²)
    var sellable = gross * eff;                    // زیربنای قابل‌فروش (م²)
    var costTotal = gross * costPerM2;             // میلیون تومان
    var fees = costTotal * FEE_RATIO;              // میلیون تومان
    var totalCost = costTotal + fees;
    var value = sellable * pricePerM2;             // میلیون تومان
    var ownerValue = value * ownerShare;
    var ownerArea = sellable * ownerShare;
    var builderValue = value - ownerValue;
    var builderProfit = builderValue - totalCost;
    var builderMargin = value > 0 ? (builderProfit / value) * 100 : 0;
    var builderRoi = totalCost > 0 ? (builderProfit / totalCost) * 100 : 0;
    var landValuePerM2 = area > 0 ? (ownerValue / 1000) / area * 1000 : 0; // میلیون تومان به ازای هر م² زمین

    return {
      gross: gross, sellable: sellable, costTotal: costTotal, fees: fees, totalCost: totalCost,
      value: value, ownerValue: ownerValue, ownerArea: ownerArea, builderValue: builderValue,
      builderProfit: builderProfit, builderMargin: builderMargin, builderRoi: builderRoi,
      landValuePerM2: landValuePerM2
    };
  }

  /* منبع رسمی ضوابط و تابع شفاف قابلیت ساخت از FAR */
  var RULE_SOURCE = 'ضوابط و مقررات طرح تفصیلی یکپارچه شهر تهران — اصلاحی شهریور ۱۳۹۸';
  function ruleBuildFromFar(far) {
    if (far == null) return null;
    return Math.round(100 * (1 - Math.exp(-(+far) / 2.2)));
  }

  global.ZS = {
    RULE_SOURCE: RULE_SOURCE, ruleBuildFromFar: ruleBuildFromFar,
    JV_WEIGHTS: JV_WEIGHTS, JV_BANDS: JV_BANDS, AREA_BANDS: AREA_BANDS,
    BUILT_BANDS: BUILT_BANDS, BUILT_CAVEAT: BUILT_CAVEAT, builtBucket: builtBucket, builtBand: builtBand,
    GROUP_COLORS: GROUP_COLORS, GROUP_VARIANTS: GROUP_VARIANTS,
    FEE_RATIO: FEE_RATIO, EFF_RATIO: EFF_RATIO,
    priceDefault: priceDefault, jvBand: jvBand, jvRating: jvRating, calcJV: calcJV
  };
})(typeof window !== 'undefined' ? window : this);
