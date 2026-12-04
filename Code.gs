// ArtMarks check-in backend v4.0 — Google Sheet in your Drive = database
// الملفات: Code.gs (هذا الملف) + Logo.gs (شعار الإيميل). الصقيهما معاً في Apps Script.
const P = PropertiesService.getScriptProperties();
const SS = () => SpreadsheetApp.getActive();
const TZ = "Asia/Riyadh"; // توقيت الرياض ثابت (لا توقيت صيفي)
const GRACE_H = 6; // يبقى المعرض مفتوحاً حتى 6 صباح اليوم التالي لتاريخه ثم يُغلق تلقائياً
const NAME = /^[\p{L}\p{M}'.\-]+( [\p{L}\p{M}'.\-]+)+$/u;
const NAME_LANG = {
  ar: /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF' .\-]+$/,
  en: /^[A-Za-z\u00C0-\u024F' .\-]+$/,
};
const BAD = [
  "mailinator.com",
  "tempmail.com",
  "10minutemail.com",
  "guerrillamail.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "fakeinbox.com",
  "throwaway.email",
];
const okName = (n) =>
  NAME.test(n) &&
  n.length >= 5 &&
  n.length <= 60 &&
  n.split(" ").every((w) => w.length >= 2) &&
  !/(.)\1{3,}/u.test(n);
const okNameLang = (n, lang) => okName(n) && (NAME_LANG[lang] || NAME_LANG.ar).test(n);
const latinDigits = (v) =>
  String(v).replace(/[٠-٩۰-۹]/g, (d) => {
    const i = "٠١٢٣٤٥٦٧٨٩".indexOf(d);
    return String(i >= 0 ? i : "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  });
const normPhone = (v) => {
  const p = latinDigits(String(v == null ? "" : v)).replace(/[\s\-().]/g, "").replace(/^00/, "+");
  const m = p.match(/^\+?966(?:0)?(5\d{8})$/);
  if (m) return "0" + m[1]; // السعودي يُحفظ دائماً بصيغة 05XXXXXXXX
  if (/^5\d{8}$/.test(p)) return "0" + p;
  return p;
};
// أرقام «مصطنعة» شائعة: تكرار، تسلسل، أنماط متكررة، أصفار في النهاية
const phoneLooksFake = (d) => {
  if (new Set(d).size < 4) return true;
  if (/(\d)\1{4,}/.test(d)) return true;
  if (/(\d{2})\1{2,}/.test(d) || /(\d{3})\1+/.test(d)) return true;
  if (/0{5}$/.test(d)) return true;
  let up = 1, down = 1;
  for (let i = 1; i < d.length; i++) {
    const a = +d[i - 1], b = +d[i];
    up = b === (a + 1) % 10 ? up + 1 : 1;
    down = b === (a + 9) % 10 ? down + 1 : 1;
    if (up >= 6 || down >= 6) return true;
  }
  return false;
};
const okPhone = (p) => {
  if (/^05\d{8}$/.test(p)) return /^05[03-9]/.test(p) && !phoneLooksFake(p.slice(2)); // 051 و052 غير مستخدمة
  if (/^\+(?!966)[1-9]\d{7,14}$/.test(p)) return !phoneLooksFake(p.slice(1));
  return false;
};
const okMail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 80 && !BAD.includes(e.split("@")[1]);
// الوقت يُحفظ بصيغة 24 ساعة (فترتان تُفصلان بـ « | ») ويُعرض في الإيميل بنظام 12 ساعة
function fmtTime(raw, ar) {
  const hm = (t) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) return t;
    const h = +m[1] % 24;
    return (h % 12 || 12) + ":" + m[2] + " " + (h >= 12 ? (ar ? "م" : "PM") : ar ? "ص" : "AM");
  };
  const src = latinDigits(String(raw || "")).trim(),
    re = /(\d{1,2}[:.]\d{2})\D{1,10}?(\d{1,2}[:.]\d{2})/g,
    out = [];
  let m;
  while ((m = re.exec(src))) out.push(hm(m[1].replace(".", ":")) + " – " + hm(m[2].replace(".", ":")));
  return out.length ? out.join("  |  ") : src;
}
const rnd = (n) => Utilities.getUuid().replace(/-/g, "").slice(0, n);
const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const EV_H = [
  "id",
  "name_ar",
  "name_en",
  "event_date",
  "active",
  "seq_guest",
  "seq_artist",
  "date_end",
  "time_text",
  "venue_ar",
  "venue_en",
  "sheet_name", // اسم ورقة هذا المعرض (تُنشأ تلقائياً)
];
const isT = (v) => v === true || String(v).toUpperCase() === "TRUE";

/* ====== بنية الشيتات (الإصدار 4) ======
   Events        : إعدادات المعارض (مصدر المعارض)
   Dashboard     : لوحة المتابعة (يكتبها السكربت ويحدّثها تلقائياً)
   All_Visitors  : تجمع كل المعارض في ورقة واحدة (معادلة حيّة، لا تُعدَّل يدوياً)
   Scans         : سجل عمليات المسح
   <تاريخ اسم المعرض> : ورقة مستقلة لكل معرض فيها ضيوفه وفنانوه (هنا تُكتب بيانات الزوار فعلياً) */
const MASTER = "All_Visitors";
const DASH = "Dashboard";
// أعمدة ورقة المعرض: موضعها ثابت (الفهرس = رقم العمود − 1)
const VI_KEYS = ["pass", "serial", "type", "name", "phone", "email", "ticket", "created", "inAt", "source", "mailed", "lang", "status"];
const VI_HA = [
  "رقم البطاقة",
  "التسلسل",
  "النوع",
  "الاسم",
  "الجوال",
  "الإيميل",
  "رمز التذكرة",
  "وقت التسجيل",
  "وقت الدخول",
  "المصدر",
  "أُرسلت البطاقة",
  "اللغة",
  "الحالة",
];
const VI_W = [110, 70, 80, 200, 130, 230, 270, 150, 150, 80, 150, 60, 90];
const NC = VI_KEYS.length;
const TYPES = ["guest", "artist"];
const TLBL = { guest: "ضيف", artist: "فنان" };
const ST_IN = "دخل",
  ST_OUT = "لم يدخل";
const typeOfLbl = (v) => (/artist|فنان/.test(String(v || "")) ? "artist" : "guest");
const passOf = (type, serial) => (type === "artist" ? "A-" : "G-") + String(serial).padStart(6, "0");
// صف الورقة ← كائن
function parseRow(r, rowNum) {
  const o = { row: rowNum };
  VI_KEYS.forEach((k, i) => (o[k] = r[i]));
  o.type = typeOfLbl(r[2]);
  return o;
}
const rowArr = (o) => [
  passOf(o.type, o.serial),
  o.serial,
  TLBL[o.type],
  o.name,
  o.phone,
  o.email,
  o.ticket,
  o.created || new Date(),
  o.inAt || "",
  o.source || "online",
  o.mailed || "",
  o.lang || "ar",
  o.inAt ? ST_IN : ST_OUT,
];
function readVisitors(sh) {
  const n = sh ? sh.getLastRow() : 0;
  if (n < 2) return [];
  return sh
    .getRange(2, 1, n - 1, NC)
    .getValues()
    .map((r, i) => parseRow(r, i + 2))
    .filter((o) => String(o.ticket || "") !== "");
}
// اسم ورقة المعرض: «تاريخ اسم» (بلا محارف ممنوعة في أسماء الأوراق) وفريد دائماً
function uniqueSheetName(ev, keepName) {
  const S = SS();
  const base = (ev.event_date + " " + ev.name_ar).replace(/[\[\]*?:\/\\]/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);
  let name = base,
    k = 2;
  while (name !== keepName && S.getSheetByName(name)) name = base.slice(0, 74) + " (" + k++ + ")";
  return name;
}
function initEventSheet(sh) {
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, NC).setValues([VI_HA]);
  else sh.getRange(1, 1, 1, NC).setValues([VI_HA]);
  try {
    sh.getRange("A:A").setNumberFormat("@");
    sh.getRange("C:G").setNumberFormat("@");
    sh.getRange("J:J").setNumberFormat("@");
    sh.getRange("L:M").setNumberFormat("@");
    sh.getRange("H:I").setNumberFormat("yyyy-mm-dd hh:mm:ss");
    sh.getRange("K:K").setNumberFormat("yyyy-mm-dd hh:mm:ss");
    sh.getRange(1, 1, 1, NC)
      .setBackground("#035157")
      .setFontColor("#ffffff")
      .setFontWeight("bold")
      .setHorizontalAlignment("center");
    sh.setFrozenRows(1);
    sh.setFrozenColumns(0);
    VI_W.forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.setTabColor("#035157");
    sh.setRightToLeft(true);
    const rng = sh.getRange("A2:M5000");
    sh.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$I2<>""').setBackground("#e3f1e6").setRanges([rng]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$C2="فنان"').setBackground("#efe6f7").setRanges([rng]).build(),
    ]);
    if (!sh.getFilter()) sh.getRange(1, 1, Math.max(2, sh.getLastRow()), NC).createFilter();
  } catch (e) {}
}
// ورقة المعرض (تُنشأ عند أول حاجة). create=false يُرجع null إن لم توجد.
function evSheet(ev, create) {
  const S = SS();
  let sh = ev.sheet ? S.getSheetByName(ev.sheet) : null;
  if (sh || create === false) return sh;
  const name = uniqueSheetName(ev);
  sh = S.insertSheet(name);
  initEventSheet(sh);
  S.getSheetByName("Events").getRange(ev.row, 12).setNumberFormat("@").setValue(name);
  ev.sheet = name;
  try {
    rebuildMaster();
    orderSheets();
  } catch (e) {
    console.error("master: " + e);
  }
  return sh;
}
// يبحث عن تذكرة في ورقة المعرض ويُرجع { sh, o } (o = كائن الصف)
function findTicket(ev, t) {
  const sh = evSheet(ev, false);
  if (!sh || sh.getLastRow() < 2 || !t) return null;
  const col = sh.getRange(2, 7, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < col.length; i++)
    if (String(col[i][0]) === t) return { sh, o: parseRow(sh.getRange(i + 2, 1, 1, NC).getValues()[0], i + 2) };
  return null;
}

const SC_H = ["time", "event_id", "gate", "ticket", "status", "name", "serial", "type"];
function sheetOf(name, headers) {
  const s = SS();
  let sh = s.getSheetByName(name);
  if (!sh) {
    sh = s.insertSheet(name);
    if (headers) sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sh;
}
function logScan(ev, gate, t, status, o) {
  try {
    sheetOf("Scans", SC_H).appendRow([
      new Date(),
      ev ? ev.id : "",
      gate || "",
      String(t).slice(0, 36),
      status,
      o ? o.name : "",
      o ? o.serial : "",
      o ? o.type : "",
    ]);
  } catch (e) {}
}

/* ================= ورقة All_Visitors: تجمع كل المعارض ================= */
// معادلة حيّة تقرأ من أوراق المعارض كلها: تتحدّث وحدها بلا أي تشغيل. تُعاد كتابتها فقط حين يُضاف معرض أو يُعاد تسميته.
function rebuildMaster() {
  const S = SS();
  const m = S.getSheetByName(MASTER) || S.insertSheet(MASTER);
  const head = ["المعرض"].concat(VI_HA);
  m.getRange(1, 1, 1, head.length).setValues([head]);
  const evs = allEvents()
    .filter((e) => e.sheet && S.getSheetByName(e.sheet))
    .sort((a, b) => (a.event_date < b.event_date ? 1 : -1)); // الأحدث أولاً
  m.getRange(2, 1, Math.max(1, m.getMaxRows() - 1), head.length).clearContent();
  if (evs.length) {
    const q = (x) => "'" + String(x).replace(/'/g, "''") + "'",
      lit = (x) => '"' + String(x).replace(/"/g, '""') + '"';
    const blocks = evs.map(
      (e) => "{ARRAYFORMULA(IF(" + q(e.sheet) + "!A2:A=\"\",\"\"," + lit(e.name_ar) + "))," + q(e.sheet) + "!A2:M}",
    );
    m.getRange("A2").setFormula('=IFERROR(QUERY({' + blocks.join(";") + '},"select * where Col2 <> \'\'",0),"")');
  }
  try {
    m.getRange("A:A").setNumberFormat("@");
    m.getRange("I:J").setNumberFormat("yyyy-mm-dd hh:mm:ss");
    m.getRange("L:L").setNumberFormat("yyyy-mm-dd hh:mm:ss");
    m.getRange(1, 1, 1, head.length).setBackground("#06211E").setFontColor("#ffffff").setFontWeight("bold").setHorizontalAlignment("center");
    m.setFrozenRows(1);
    [190, 110, 70, 80, 200, 130, 230, 270, 150, 150, 80, 150, 60, 90].forEach((w, i) => m.setColumnWidth(i + 1, w));
    m.setTabColor("#06211E");
    m.setRightToLeft(true);
    const rng = m.getRange("A2:N5000");
    m.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$J2<>""').setBackground("#e3f1e6").setRanges([rng]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$D2="فنان"').setBackground("#efe6f7").setRanges([rng]).build(),
    ]);
    if (!m.getFilter()) m.getRange(1, 1, 2, head.length).createFilter();
  } catch (e) {}
}
function allEvents() {
  const sh = SS().getSheetByName("Events");
  if (!sh || sh.getLastRow() < 2) return [];
  return sh
    .getDataRange()
    .getValues()
    .map((r, i) => (i ? evObj(r, i) : null))
    .filter((e) => e && e.id);
}
// ترتيب الأوراق: لوحة المتابعة ← المعارض ← الشيت الجامع ← أوراق المعارض (الأحدث أولاً) ← السجلات ← النسخ الاحتياطية
function orderSheets() {
  const S = SS();
  const evs = allEvents()
    .sort((a, b) => (a.event_date < b.event_date ? 1 : -1))
    .map((e) => e.sheet);
  const order = [DASH, "Events", MASTER].concat(evs, ["Scans"]);
  let pos = 1;
  order.forEach((n) => {
    const sh = n && S.getSheetByName(n);
    if (!sh) return;
    try {
      S.setActiveSheet(sh);
      S.moveActiveSheet(pos++);
    } catch (e) {}
  });
  try {
    S.setActiveSheet(S.getSheetByName(DASH));
  } catch (e) {}
}

/* ================= لوحة المتابعة ================= */
// الأعداد تُحسب من أوراق المعارض وتُكتب في الورقة. تتحدّث: بعد كل تسجيل/مسح (بفاصل 15 ثانية)، وكل 5 دقائق بمشغّل زمني، وعند فتح الملف، ومن قائمة ArtMarks.
function computeStats() {
  const S = SS(),
    scans = {};
  const scSh = S.getSheetByName("Scans");
  if (scSh && scSh.getLastRow() > 1)
    scSh
      .getRange(2, 2, scSh.getLastRow() - 1, 4)
      .getValues()
      .forEach((r) => {
        const e = scans[r[0]] || (scans[r[0]] = {});
        e[r[3]] = (e[r[3]] || 0) + 1;
      });
  return allEvents()
    .sort((a, b) => (a.event_date < b.event_date ? 1 : -1))
    .map((ev) => {
      const st = { ev, guest: { total: 0, inside: 0 }, artist: { total: 0, inside: 0 }, walkin: 0, scans: scans[ev.id] || {} };
      readVisitors(evSheet(ev, false)).forEach((o) => {
        st[o.type].total++;
        if (o.inAt) st[o.type].inside++;
        if (o.source === "walkin") st.walkin++;
      });
      return st;
    });
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) / 100 : 0);
function refreshDashboard() {
  const S = SS(),
    d = S.getSheetByName(DASH) || S.insertSheet(DASH, 0);
  const all = computeStats(),
    cur = all.find((x) => x.ev.active) || null;
  const now = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm:ss");
  const out = [];
  const push = (r) => {
    while (r.length < 11) r.push("");
    out.push(r);
  };
  push(["لوحة المتابعة", "", "", "", "", "", "", "", "", "", ""]);
  push(["آخر تحديث: " + now + "  ·  تُحدَّث تلقائياً بعد كل تسجيل ومسح وكل 5 دقائق (القائمة العلوية ArtMarks ← تحديث الآن)"]);
  push([]);
  const R_CUR = out.length + 1;
  if (cur) {
    const e = cur.ev;
    push(["المعرض الفعّال", e.name_ar, "", "التاريخ", e.event_date + (e.date_end ? " → " + e.date_end : ""), "", "الحالة", e.open ? "مفتوح" : "مغلق (انتهى)"]);
    push(["ورقة المعرض", e.sheet || "—"]);
    push([]);
    push(["", "المسجلون", "الداخلون", "المتبقون", "نسبة الحضور"]);
    const g = cur.guest,
      a = cur.artist;
    push(["الضيوف", g.total, g.inside, g.total - g.inside, pct(g.inside, g.total)]);
    push(["الفنانون", a.total, a.inside, a.total - a.inside, pct(a.inside, a.total)]);
    push(["الإجمالي", g.total + a.total, g.inside + a.inside, g.total + a.total - g.inside - a.inside, pct(g.inside + a.inside, g.total + a.total)]);
    push([]);
    push(["تسجيل ذاتي عند المدخل (ملصق QR)", cur.walkin]);
    push(["بطاقات مكررة (مُسحت سابقاً)", cur.scans.duplicate || 0]);
    push(["بطاقات في بوابة خاطئة", cur.scans.wrong_gate || 0]);
    push(["بطاقات غير صالحة", cur.scans.invalid || 0]);
    push(["مسح بعد إغلاق المعرض", cur.scans.closed || 0]);
  } else {
    push(["المعرض الفعّال", "لا يوجد معرض مفعّل — أضيفي معرضاً من صفحة الإدارة"]);
  }
  push([]);
  const R_ALL = out.length + 1;
  push(["جميع المعارض"]);
  const H_ALL = out.length + 1;
  push(["المعرض", "التاريخ", "الحالة", "ضيوف مسجلون", "ضيوف دخلوا", "فنانون مسجلون", "فنانون دخلوا", "إجمالي المسجلين", "إجمالي الداخلين", "نسبة الحضور", "ورقة المعرض"]);
  all.forEach((x) => {
    const e = x.ev,
      sh = e.sheet && S.getSheetByName(e.sheet),
      tot = x.guest.total + x.artist.total,
      ins = x.guest.inside + x.artist.inside;
    push([
      e.name_ar,
      e.event_date,
      e.active ? (e.open ? "فعّال" : "فعّال — مغلق") : "سابق",
      x.guest.total,
      x.guest.inside,
      x.artist.total,
      x.artist.inside,
      tot,
      ins,
      pct(ins, tot),
      sh ? '=HYPERLINK("#gid=' + sh.getSheetId() + '","' + e.sheet.replace(/"/g, '""') + '")' : "—",
    ]);
  });
  d.clear();
  d.getRange(1, 1, out.length, 11).setValues(out);
  try {
    d.setRightToLeft(true);
    d.setTabColor("#1b7f3b");
    [230, 200, 130, 130, 130, 130, 130, 130, 130, 110, 260].forEach((w, i) => d.setColumnWidth(i + 1, w));
    d.getRange("A1").setFontSize(18).setFontWeight("bold").setFontColor("#035157");
    d.getRange("A2").setFontColor("#666666");
    d.getRange(R_CUR, 1, 2, 1).setFontWeight("bold");
    d.getRange(R_CUR, 4).setFontWeight("bold");
    d.getRange(R_CUR, 7).setFontWeight("bold");
    if (cur) {
      d.getRange(R_CUR + 3, 1, 1, 5).setBackground("#035157").setFontColor("#ffffff").setFontWeight("bold").setHorizontalAlignment("center");
      d.getRange(R_CUR + 4, 1, 3, 1).setFontWeight("bold");
      d.getRange(R_CUR + 4, 2, 3, 4).setFontSize(14).setHorizontalAlignment("center");
      d.getRange(R_CUR + 4, 5, 3, 1).setNumberFormat("0%");
      d.getRange(R_CUR + 6, 1, 1, 5).setBackground("#e3f1e6").setFontWeight("bold");
      d.getRange(R_CUR + 8, 1, 5, 1).setFontWeight("bold");
    }
    d.getRange(R_ALL, 1).setFontSize(14).setFontWeight("bold").setFontColor("#035157");
    d.getRange(H_ALL, 1, 1, 11).setBackground("#035157").setFontColor("#ffffff").setFontWeight("bold").setHorizontalAlignment("center");
    if (all.length) {
      d.getRange(H_ALL + 1, 2, all.length, 9).setHorizontalAlignment("center");
      d.getRange(H_ALL + 1, 10, all.length, 1).setNumberFormat("0%");
    }
    d.setFrozenRows(0);
  } catch (e) {}
  return out.length;
}
// تحديث بعد التغييرات: بفاصل 15 ثانية كي لا يبطّئ البوابة؛ والمشغّل الزمني يلحق ما تأخر
function touch() {
  try {
    const c = CacheService.getScriptCache();
    if (c.get("rf")) return;
    c.put("rf", "1", 15);
    const L = LockService.getScriptLock();
    if (!L.tryLock(3000)) return;
    try {
      refreshDashboard();
    } finally {
      L.releaseLock();
    }
  } catch (e) {
    console.error("dashboard: " + e);
  }
}
function timedRefresh() {
  const L = LockService.getScriptLock();
  if (!L.tryLock(20000)) return;
  try {
    refreshDashboard();
  } finally {
    L.releaseLock();
  }
}
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("ArtMarks")
      .addItem("تحديث لوحة المتابعة الآن", "timedRefresh")
      .addItem("إعادة بناء الشيت الجامع", "rebuildMaster")
      .addItem("إعادة ضبط التنسيق والمشغّل التلقائي", "setup")
      .addToUi();
  } catch (e) {}
}
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === "timedRefresh") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("timedRefresh").timeBased().everyMinutes(5).create();
}

/* ================= الترحيل من الإصدار السابق (مرة واحدة) =================
   الإصدار السابق: ورقتان Guests و Artists فيهما كل المعارض (العمود A = event_id).
   الجديد: ورقة لكل معرض. تُنسخ الصفوف إلى أوراق المعارض وتُعاد تسمية القديمتين نسخة احتياطية. */
function migrateLegacy() {
  const S = SS();
  const legacy = ["Guests", "Artists"].map((n) => S.getSheetByName(n)).filter((sh) => sh && String(sh.getRange(1, 1).getValue()) === "event_id");
  if (!legacy.length) return;
  const evs = {};
  allEvents().forEach((e) => (evs[e.id] = e));
  const byEv = {};
  legacy.forEach((sh) => {
    const typeDefault = sh.getName() === "Artists" ? "artist" : "guest";
    sh.getDataRange()
      .getValues()
      .slice(1)
      .filter((r) => String(r[0]) !== "")
      .forEach((r) => {
        (byEv[String(r[0])] = byEv[String(r[0])] || []).push({
          serial: r[1],
          name: r[2],
          phone: r[3],
          email: r[4],
          ticket: String(r[5]),
          created: r[6],
          inAt: r[7],
          type: typeOfLbl(r[8] || typeDefault),
          source: r[9] || "online",
          mailed: r[10],
          lang: r[11] || "ar",
        });
      });
  });
  let orphan = 0;
  Object.keys(byEv).forEach((id) => {
    const ev = evs[id];
    if (!ev) return (orphan += byEv[id].length);
    const sh = evSheet(ev, true),
      have = {};
    readVisitors(sh).forEach((o) => (have[o.ticket] = 1));
    const rows = byEv[id]
      .filter((o) => !have[o.ticket])
      .sort((a, b) => (a.type === b.type ? a.serial - b.serial : a.type < b.type ? -1 : 1))
      .map(rowArr);
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, NC).setValues(rows);
  });
  if (orphan) console.error("migrate: " + orphan + " صفاً بلا معرض مطابق بقيت في النسخة الاحتياطية");
  legacy.forEach((sh) => {
    let nn = sh.getName() + "_old_backup",
      k = 2;
    while (S.getSheetByName(nn)) nn = sh.getName() + "_old_backup" + k++;
    sh.setName(nn);
    try {
      sh.setTabColor("#999999");
    } catch (e) {}
  });
  const sm = S.getSheetByName("Summary"); // ورقة قديمة مولّدة آلياً، حلّت محلها لوحة المتابعة
  if (sm) S.deleteSheet(sm);
}
function styleSheets() {
  const S = SS();
  try {
    S.setSpreadsheetTimeZone(TZ);
  } catch (e) {}
  const cfg = {
    Events: [EV_H.length, [260, 220, 260, 110, 70, 90, 90, 110, 170, 200, 200, 240]],
    Scans: [SC_H.length, [150, 260, 70, 260, 110, 190, 70, 70]],
  };
  Object.keys(cfg).forEach((name) => {
    try {
      const sh = S.getSheetByName(name);
      if (!sh) return;
      sh.getRange(1, 1, 1, cfg[name][0]).setBackground("#035157").setFontColor("#ffffff").setFontWeight("bold").setHorizontalAlignment("center");
      sh.setFrozenRows(1);
      cfg[name][1].forEach((w, i) => sh.setColumnWidth(i + 1, w));
      sh.setTabColor(name === "Events" ? "#b8860b" : "#7a7a7a");
    } catch (e) {}
  });
}
function setup() {
  const s = SS();
  const ev = s.getSheetByName("Events") || s.insertSheet("Events");
  ev.getRange(1, 1, 1, EV_H.length).setValues([EV_H]);
  ev.getRange("A:D").setNumberFormat("@");
  ev.getRange("I:L").setNumberFormat("@");
  const sc = sheetOf("Scans", SC_H);
  sc.getRange(1, 1, 1, SC_H.length).setValues([SC_H]);
  sc.getRange("B:D").setNumberFormat("@");
  sc.getRange("A:A").setNumberFormat("yyyy-mm-dd hh:mm:ss");
  migrateLegacy();
  allEvents().forEach((e) => initEventSheet(evSheet(e, true))); // ورقة لكل معرض (تُنشأ إن لم توجد وتُنسَّق)
  rebuildMaster();
  styleSheets();
  refreshDashboard();
  orderSheets();
  try {
    installTriggers();
  } catch (e) {
    Logger.log("تعذّر إنشاء المشغّل التلقائي: " + e);
  }
  s.getSheets().forEach((x) => {
    if (x.getLastRow() === 0 && /^(Sheet ?1|ورقة ?1|الورقة ?1)$/.test(x.getName()) && s.getSheets().length > 1)
      s.deleteSheet(x);
  });
  if (!P.getProperty("ADMIN_PASS")) P.setProperty("ADMIN_PASS", rnd(10));
  if (!P.getProperty("GATE_PIN"))
    P.setProperty("GATE_PIN", String(100000 + (parseInt(rnd(6), 16) % 900000)));
  if (!P.getProperty("ARTIST_CODE")) P.setProperty("ARTIST_CODE", rnd(6).toUpperCase());
  Logger.log(
    "ADMIN_PASS (كلمة مرور الإدارة): " +
      P.getProperty("ADMIN_PASS") +
      "\nGATE_PIN (رمز فريق البوابة): " +
      P.getProperty("GATE_PIN") +
      "\nARTIST_CODE (رمز الفنانين): " +
      P.getProperty("ARTIST_CODE"),
  );
  MailApp.getRemainingDailyQuota();
}
function doGet() {
  return ContentService.createTextOutput("ArtMarks check-in API v4.0");
}
function doPost(e) {
  let o;
  try {
    o = route(JSON.parse(e.postData.contents));
  } catch (x) {
    console.error(String((x && x.stack) || x)); // يظهر في «عمليات التنفيذ» داخل Apps Script
    o = { ok: false, err: "server", msg: String((x && x.message) || x).slice(0, 160) };
  }
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
const ft = (v) =>
  v instanceof Date ? Utilities.formatDate(v, TZ, "yyyy-MM-dd HH:mm:ss") : String(v || "");
const fd = (v) => (v instanceof Date ? Utilities.formatDate(v, TZ, "yyyy-MM-dd") : String(v));
// نهاية المعرض: بعد تاريخه بيوم + فترة سماح (GRACE_H) بتوقيت الرياض
const endsAt = (dateStr) => new Date(dateStr + "T00:00:00+03:00").getTime() + (24 + GRACE_H) * 3600 * 1000;
function evObj(v, i) {
  const dt = fd(v[3]),
    de = v[7] ? fd(v[7]) : "",
    last = de && de >= dt ? de : dt; // يُغلق بعد آخر يوم من المعرض (تاريخ النهاية إن وُجد)
  return {
    row: i + 1,
    id: String(v[0]),
    name_ar: v[1],
    name_en: v[2],
    event_date: dt,
    date_end: de,
    time_text: v[8] instanceof Date ? Utilities.formatDate(v[8], SS().getSpreadsheetTimeZone(), "HH:mm") : String(v[8] || ""),
    venue_ar: String(v[9] || ""),
    venue_en: String(v[10] || ""),
    active: isT(v[4]),
    open: !isNaN(endsAt(last)) && Date.now() < endsAt(last),
    seq: { guest: Number(v[5]) || 0, artist: Number(v[6]) || 0 },
    sheet: String(v[11] || ""),
  };
}
// المعرض المُفعَّل في الجدول (حتى لو انتهى تاريخه) — للأعداد والتصدير بعد الحدث
function flagEvent() {
  const v = SS().getSheetByName("Events").getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (isT(v[i][4])) return evObj(v[i], i);
  return null;
}
// المعرض المفتوح فعلاً: مُفعَّل ولم ينتهِ تاريخه (التسجيل والمسح يعتمدان عليه)
function activeEvent() {
  const e = flagEvent();
  return e && e.open ? e : null;
}
const closedErr = () => (flagEvent() ? "ended" : "closed");
function cardOf(ev, o) {
  return {
    name: o.name,
    serial: o.serial,
    ticket: String(o.ticket),
    type: o.type,
    name_ar: ev.name_ar,
    name_en: ev.name_en,
    event_date: ev.event_date,
    date_end: ev.date_end,
    time_text: ev.time_text,
    venue_ar: ev.venue_ar,
    venue_en: ev.venue_en,
  };
}
function nextSerial(ev, type) {
  const n = ev.seq[type] + 1;
  ev.seq[type] = n;
  SS()
    .getSheetByName("Events")
    .getRange(ev.row, type === "artist" ? 7 : 6)
    .setValue(n);
  return n;
}
function route(d) {
  const a = d.a,
    c = CacheService.getScriptCache();
  if (a === "event") {
    const ev = activeEvent(),
      fe = ev ? null : flagEvent();
    return {
      ok: true,
      ev: ev && {
        name_ar: ev.name_ar,
        name_en: ev.name_en,
        event_date: ev.event_date,
        date_end: ev.date_end,
        time_text: ev.time_text,
        venue_ar: ev.venue_ar,
        venue_en: ev.venue_en,
      },
      ended: !!(fe && !fe.open),
    };
  }
  if (a === "send_code") return sendCode(d);
  if (a === "verify") return verify(d);
  if (a === "card_mail") return cardMail(d);
  if ((+c.get("fail") || 0) > 30) return { ok: false, err: "locked" };
  const admin = !!d.pass && d.pass === P.getProperty("ADMIN_PASS"),
    gate = admin || (!!d.pin && d.pin === P.getProperty("GATE_PIN"));
  if (!gate) {
    c.put("fail", (+c.get("fail") || 0) + 1, 300);
    return { ok: false, err: "auth" };
  }
  if (a === "login") return { ok: true, role: admin ? "admin" : "gate" };
  if (a === "checkin") return checkin(String(d.ticket || ""), String(d.gate || ""));
  if (a === "stats") return stats();
  if (!admin) return { ok: false, err: "auth" };
  if (a === "event_stats") return eventStats();
  const sh = SS().getSheetByName("Events");
  if (a === "events") {
    const v = sh
      .getDataRange()
      .getValues()
      .slice(1)
      .map((r, i) => evObj(r, i + 1))
      .map((x) => ({
        id: x.id,
        name_ar: x.name_ar,
        name_en: x.name_en,
        event_date: x.event_date,
        date_end: x.date_end,
        time_text: x.time_text,
        venue_ar: x.venue_ar,
        venue_en: x.venue_en,
        active: x.active,
        ended: !x.open,
        seq: x.seq,
      }));
    return {
      ok: true,
      events: v.reverse(),
      quota: MailApp.getRemainingDailyQuota(),
      brevo: !!P.getProperty("BREVO_KEY"),
      artist_code: P.getProperty("ARTIST_CODE"),
      gate_pin: P.getProperty("GATE_PIN"),
    };
  }
  if (a === "set_artist_code") {
    const code = String(d.code || "")
      .trim()
      .toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) return { ok: false, err: "bad" };
    P.setProperty("ARTIST_CODE", code);
    return { ok: true, artist_code: code };
  }
  if (a === "health") {
    const S = SS(),
      sheets = {};
    ["Events", DASH, MASTER, "Scans"].forEach((n) => (sheets[n] = !!S.getSheetByName(n)));
    const ev = flagEvent(),
      sc = S.getSheetByName("Scans"),
      evsh = ev ? evSheet(ev, false) : null,
      cntOf = (type) => (evsh ? readVisitors(evsh).filter((o) => o.type === type).length : 0);
    const nG = cntOf("guest"),
      nA = cntOf("artist");
    return {
      ok: true,
      version: "4.0",
      sheets: sheets,
      event: ev ? ev.name_ar : null,
      event_open: ev ? ev.open : false,
      event_sheet: evsh ? ev.sheet : null,
      event_sheets: allEvents().filter((e) => e.sheet && S.getSheetByName(e.sheet)).length,
      visitors: nG + nA,
      guests: nG,
      artists: nA,
      scans: sc ? Math.max(0, sc.getLastRow() - 1) : 0,
      quota: MailApp.getRemainingDailyQuota(),
      brevo: !!P.getProperty("BREVO_KEY"),
      artist_code: !!P.getProperty("ARTIST_CODE"),
      gate_pin: !!P.getProperty("GATE_PIN"),
      tz: Session.getScriptTimeZone(),
    };
  }
  if (a === "test_mail") {
    const to = String(d.to || "")
      .trim()
      .toLowerCase();
    if (!okMail(to)) return { ok: false, err: "bad" };
    if (!throttle(c)) return { ok: false, err: "busy" };
    const sent = mail(
      to,
      "ArtMarks | اختبار الإرسال · Test message",
      "هذه رسالة اختبار من نظام الدخول إلى معرض بصمات فن. إن وصلتك فالإرسال يعمل.\n\nThis is a test message from the ArtMarks check-in system. If you received it, email sending works.",
      null,
      emailShell(
        "<p style='margin:0 0 10px;font-size:18px;font-weight:700;color:#035157'>رسالة اختبار</p><p style='margin:0'>هذه رسالة اختبار من نظام الدخول إلى معرض بصمات فن. إن وصلتك فالإرسال يعمل.</p>",
        "<p style='margin:0 0 10px;font-size:17px;font-weight:700;color:#035157'>Test message</p><p style='margin:0'>This is a test message from the ArtMarks check-in system. If you received it, email sending works.</p>",
      ),
    );
    return sent ? { ok: true } : { ok: false, err: "mail" };
  }
  if (a === "set_gate_pin") {
    let c = String(d.code || "").trim();
    if (!c) c = String(100000 + (parseInt(rnd(6), 16) % 900000));
    if (!/^\d{4,8}$/.test(c)) return { ok: false, err: "bad" };
    P.setProperty("GATE_PIN", c);
    return { ok: true, gate_pin: c };
  }
  if (a === "save_event" || a === "update_event") {
    const n1 = String(d.name_ar || "").trim(),
      n2 = String(d.name_en || "").trim(),
      dt = String(d.date || ""),
      de = String(d.date_end || "").trim(),
      tm = String(d.time_text || "").trim().slice(0, 60),
      v1 = String(d.venue_ar || "").trim().slice(0, 80),
      v2 = String(d.venue_en || "").trim().slice(0, 80);
    if (!n1 || !n2 || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) return { ok: false, err: "bad" };
    if (de && (!/^\d{4}-\d{2}-\d{2}$/.test(de) || de < dt)) return { ok: false, err: "bad" };
    if (a === "update_event") {
      // تعديل بيانات معرض موجود (الاسم، التواريخ، الوقت، المكان) دون المساس بالتسلسل أو التفعيل
      const v = sh.getDataRange().getValues();
      for (let i = 1; i < v.length; i++)
        if (String(v[i][0]) === String(d.id)) {
          sh.getRange(i + 1, 2, 1, 3).setValues([[n1, n2, dt]]);
          sh.getRange(i + 1, 9).setNumberFormat("@"); // الوقت نص دائماً حتى لا يحوّله Sheets إلى وقت/تاريخ
          sh.getRange(i + 1, 8, 1, 4).setValues([[de, tm, v1, v2]]);
          try {
            const e0 = evObj(sh.getRange(i + 1, 1, 1, EV_H.length).getValues()[0], i),
              es = evSheet(e0, false);
            if (es) {
              const nn = uniqueSheetName(e0, es.getName());
              if (nn !== es.getName()) {
                es.setName(nn);
                sh.getRange(i + 1, 12).setValue(nn);
              }
            }
            rebuildMaster();
            orderSheets();
            touch();
          } catch (x) {
            console.error("rename: " + x);
          }
          return { ok: true };
        }
      return { ok: false, err: "bad" };
    }
    const n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 5, n - 1, 1).setValue(false);
    sh.appendRow([Utilities.getUuid(), n1, n2, dt, true, 0, 0, de, tm, v1, v2, ""]);
    sh.getRange(sh.getLastRow(), 9).setNumberFormat("@").setValue(tm); // الوقت نص دائماً
    try {
      const last = sh.getLastRow();
      evSheet(evObj(sh.getRange(last, 1, 1, EV_H.length).getValues()[0], last - 1), true); // ورقة المعرض الجديدة + تحديث الشيت الجامع
      touch();
    } catch (x) {
      console.error("new sheet: " + x);
    }
    return { ok: true };
  }
  if (a === "activate") {
    const v = sh.getDataRange().getValues();
    let f = false;
    for (let i = 1; i < v.length; i++) {
      const m = String(v[i][0]) === String(d.id);
      if (m) f = true;
      sh.getRange(i + 1, 5).setValue(m);
    }
    if (f) touch();
    return { ok: f };
  }
  if (a === "visitors") {
    // القائمة الكاملة لمعرض: الفعّال افتراضياً (حتى بعد انتهائه)، أو أي معرض بمعرّفه
    const ev = d.event_id ? allEvents().find((e) => e.id === String(d.event_id)) : flagEvent();
    if (!ev) return { ok: true, rows: [] };
    const rows = readVisitors(evSheet(ev, false)).map((o) => ({
      type: o.type,
      serial: o.serial,
      name: o.name,
      phone: o.phone,
      email: o.email,
      source: o.source || "online",
      lang: o.lang || "",
      registered: ft(o.created),
      checked_in: ft(o.inAt),
    }));
    return { ok: true, rows };
  }
  return { ok: false, err: "auth" };
}

/* ================= الإيميل ================= */
const FONT = "Tahoma,'Segoe UI',Arial,sans-serif";
// قالب موحّد: شعار، شريط تيل، عربي (يمين) ثم إنجليزي (يسار)، تذييل
function emailShell(arHtml, enHtml) {
  const logo =
    '<img src="{{LOGO}}" width="104" alt="ArtMarks | بصمات فن" style="display:block;margin:0 auto;border:0;outline:0">';
  return (
    '<!doctype html><html><body style="margin:0;padding:0;background:#F1ECDA">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1ECDA"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #c9d9d6;border-radius:18px;overflow:hidden">' +
    '<tr><td style="background:#F1ECDA;padding:26px 20px 20px;text-align:center">' +
    logo +
    "</td></tr>" +
    '<tr><td style="height:4px;background:#035157;font-size:0;line-height:0">&nbsp;</td></tr>' +
    '<tr><td dir="rtl" style="padding:26px 28px 10px;text-align:right;font-family:' +
    FONT +
    ';color:#06211e;font-size:16px;line-height:1.9">' +
    arHtml +
    "</td></tr>" +
    '<tr><td style="padding:6px 28px"><div style="height:1px;background:#c9d9d6;line-height:1px;font-size:0">&nbsp;</div></td></tr>' +
    '<tr><td dir="ltr" style="padding:10px 28px 28px;text-align:left;font-family:' +
    FONT +
    ';color:#06211e;font-size:15px;line-height:1.8">' +
    enHtml +
    "</td></tr>" +
    '<tr><td style="background:#035157;padding:15px 20px;text-align:center;font-family:' +
    FONT +
    ';font-size:13px;color:#F1ECDA">بصمات فن | ArtMarks &nbsp;·&nbsp; <a href="https://artmarks.net" style="color:#F1ECDA;text-decoration:none">artmarks.net</a></td></tr>' +
    "</table></td></tr></table></body></html>"
  );
}
const h1 = (t) => "<p style='margin:0 0 10px;font-size:19px;font-weight:700;color:#035157'>" + t + "</p>";
const para = (t) => "<p style='margin:0 0 10px'>" + t + "</p>";
const codeBox = (code) =>
  '<div style="margin:16px 0;text-align:center"><span style="display:inline-block;direction:ltr;font-family:Consolas,Menlo,monospace;font-size:34px;font-weight:700;line-height:1;letter-spacing:10px;color:#035157;background:#F1ECDA;border:1.5px dashed #035157;border-radius:12px;padding:16px 16px 16px 26px">' +
  esc(code) +
  "</span></div>";
const detailRows = (rows) =>
  '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 12px;border-top:1px solid #c9d9d6">' +
  rows
    .map(
      (r) =>
        '<tr><td style="padding:8px 0;border-bottom:1px solid #e3ece9;color:#2f7f85;width:36%">' +
        r[0] +
        '</td><td style="padding:8px 0;border-bottom:1px solid #e3ece9;font-weight:700;color:#035157">' +
        r[1] +
        "</td></tr>",
    )
    .join("") +
  "</table>";
function logoBlob() {
  return Utilities.newBlob(Utilities.base64Decode(LOGO_B64), "image/png", "logo.png");
}
let LAST_ERR = "";
function mail(to, subject, body, att, html) {
  const k = P.getProperty("BREVO_KEY");
  if (k) {
    const site = String(P.getProperty("SITE_URL") || "").replace(/\/$/, "");
    const pl = {
      sender: {
        name: P.getProperty("SENDER_NAME") || "ArtMarks",
        email: P.getProperty("SENDER_EMAIL"),
      },
      to: [{ email: to }],
      subject: subject,
      textContent: body,
    };
    if (html) {
      // Brevo لا يدعم الصور المضمّنة بـ cid: نستخدم رابط الشعار من موقعكم (SITE_URL) إن وُجد
      pl.htmlContent = site
        ? html.replace(/\{\{LOGO\}\}/g, site + "/logo-email.png")
        : html.replace(/<img[^>]*\{\{LOGO\}\}[^>]*>/, '<div style="font-family:' + FONT + ';font-size:22px;font-weight:700;color:#035157;text-align:center">بصمات فن | ArtMarks</div>');
    }
    if (att) pl.attachment = [{ name: att.name, content: att.b64 }];
    const r = UrlFetchApp.fetch("https://api.brevo.com/v3/smtp/email", {
      method: "post",
      contentType: "application/json",
      headers: { "api-key": k },
      muteHttpExceptions: true,
      payload: JSON.stringify(pl),
    });
    return r.getResponseCode() < 300;
  }
  const o = { to: to, subject: subject, body: body, name: "ArtMarks | بصمات فن" };
  if (html) {
    let lb = null;
    try {
      lb = logoBlob();
    } catch (e) {
      LAST_ERR = "logo: " + String((e && e.message) || e).slice(0, 80);
    }
    if (lb) {
      o.htmlBody = html.replace(/\{\{LOGO\}\}/g, "cid:logo");
      o.inlineImages = { logo: lb };
    } else {
      // بلا شعار مضمّن: نرسل الإيميل بنص الاسم بدل الصورة بدل أن يفشل الإرسال كله
      o.htmlBody = html.replace(
        /<img[^>]*\{\{LOGO\}\}[^>]*>/,
        '<div style="font-family:' + FONT + ';font-size:22px;font-weight:700;color:#035157;text-align:center">بصمات فن | ArtMarks</div>',
      );
    }
  }
  if (att)
    o.attachments = [Utilities.newBlob(Utilities.base64Decode(att.b64), "image/png", att.name)];
  try {
    MailApp.sendEmail(o);
  } catch (e) {
    LAST_ERR = "mail: " + String((e && e.message) || e).slice(0, 140);
    return false;
  }
  return true;
}
function throttle(c) {
  const mk = "g" + Math.floor(Date.now() / 60000),
    g = +c.get(mk) || 0;
  if (g > 40) return false;
  c.put(mk, g + 1, 120);
  return true;
}
function sendCode(d) {
  const ev = activeEvent();
  if (!ev) return { ok: false, err: closedErr() };
  const type = d.type === "artist" ? "artist" : "guest";
  const lang = d.lang === "en" ? "en" : "ar";
  const src = d.src === "walkin" && type === "guest" ? "walkin" : "online";
  const name = String(d.name || "")
      .trim()
      .replace(/\s+/g, " "),
    phone = normPhone(d.phone || ""),
    email = String(d.email || "")
      .trim()
      .toLowerCase();
  // اللغة المفروضة: الاسم يجب أن يطابق لغة الصفحة (عربي = حروف عربية، إنجليزي = حروف لاتينية)
  if (!okNameLang(name, lang) || !okPhone(phone) || !okMail(email)) return { ok: false, err: "bad" };
  if (
    type === "artist" &&
    String(d.acode || "")
      .trim()
      .toUpperCase() !== P.getProperty("ARTIST_CODE")
  )
    return { ok: false, err: "acode" };
  const c = CacheService.getScriptCache();
  if (!throttle(c)) return { ok: false, err: "busy" };
  const rk = "r" + email,
    r = +c.get(rk) || 0;
  if (r >= 5) return { ok: false, err: "rate" };
  c.put(rk, r + 1, 3600);
  if (!P.getProperty("BREVO_KEY") && MailApp.getRemainingDailyQuota() < 1)
    return { ok: false, err: "quota" };
  const code = String(
    100000 + (parseInt(Utilities.getUuid().replace(/-/g, "").slice(0, 8), 16) % 900000),
  );
  // المفتاح يشمل النوع: يمكن لنفس البريد أن يسجّل ضيفاً وفناناً بدون أن يمحو أحدهما الآخر
  c.put(
    "c" + type + ":" + email,
    JSON.stringify({ code: code, name: name, phone: phone, type: type, lang: lang, src: src, t: 0 }),
    600,
  );
  const ok = mail(
    email,
    "ArtMarks | " + code + " — رمز التحقق · Verification code",
    "رمز التحقق الخاص بك في بصمات فن: " +
      code +
      "\nصالح لمدة 10 دقائق.\n\nYour ArtMarks verification code: " +
      code +
      "\nValid for 10 minutes.",
    null,
    emailShell(
      h1("رمز التحقق") +
        para("أهلاً " + esc(name) + "، أدخل هذا الرمز في صفحة التسجيل لإصدار بطاقة دخولك:") +
        codeBox(code) +
        para("<span style='color:#2f7f85;font-size:14px'>الرمز صالح لمدة 10 دقائق. إن لم تطلبه فتجاهل هذه الرسالة.</span>"),
      h1("Verification code") +
        para("Hello " + esc(name) + ", enter this code on the registration page to get your entry pass:") +
        codeBox(code) +
        para("<span style='color:#2f7f85;font-size:13px'>Valid for 10 minutes. If you did not request it, please ignore this message.</span>"),
    ),
  );
  return ok ? { ok: true } : { ok: false, err: "mail", msg: LAST_ERR };
}
function verify(d) {
  const email = String(d.email || "")
      .trim()
      .toLowerCase(),
    type = d.type === "artist" ? "artist" : "guest",
    c = CacheService.getScriptCache(),
    k = "c" + type + ":" + email,
    raw = c.get(k);
  if (!raw) return { ok: false, err: "code" };
  const o = JSON.parse(raw);
  if (o.t >= 5) {
    c.remove(k);
    return { ok: false, err: "code" };
  }
  if (String(d.code || "").trim() !== o.code) {
    o.t++;
    c.put(k, JSON.stringify(o), 600);
    return { ok: false, err: "code" };
  }
  c.remove(k);
  let fresh = false;
  const L = LockService.getScriptLock();
  L.waitLock(20000);
  try {
    const ev = activeEvent();
    if (!ev) return { ok: false, err: closedErr() };
    const sh = evSheet(ev, true), // ورقة هذا المعرض
      rows = readVisitors(sh);
    let o2 = rows.find((r) => r.type === o.type && String(r.email).toLowerCase() === email) || null;
    if (!o2) {
      const serial = nextSerial(ev, o.type);
      o2 = {
        type: o.type,
        serial: serial,
        name: o.name,
        phone: o.phone,
        email: email,
        ticket: Utilities.getUuid(),
        created: new Date(),
        inAt: "",
        source: o.src || "online",
        mailed: "",
        lang: o.lang || "ar",
      };
      sh.appendRow(rowArr(o2));
      fresh = true;
    }
    return { ok: true, card: cardOf(ev, o2) };
  } finally {
    L.releaseLock();
    if (fresh) touch();
  }
}
function cardMail(d) {
  const t = String(d.ticket || ""),
    img = String(d.image || ""),
    pre = "data:image/png;base64,";
  if (!/^[0-9a-f-]{36}$/i.test(t) || img.indexOf(pre) !== 0 || img.length > 4000000)
    return { ok: false, err: "bad" };
  const c = CacheService.getScriptCache();
  if (!throttle(c)) return { ok: false, err: "busy" };
  if (!P.getProperty("BREVO_KEY") && MailApp.getRemainingDailyQuota() < 1)
    return { ok: false, err: "quota" };
  const L = LockService.getScriptLock();
  L.waitLock(20000);
  try {
    const ev = activeEvent();
    if (!ev) return { ok: false, err: closedErr() };
    const f = findTicket(ev, t);
    if (f) {
      const o = f.o;
      {
        if (!o.email) return { ok: false, err: "noemail" };
        if (o.mailed) return { ok: true, already: true };
        const isArt = o.type === "artist",
          pass = passOf(o.type, o.serial);
        const ok = mail(
          String(o.email),
          "بطاقة دخولك | Your entry pass – ArtMarks",
          "أهلاً " +
            o.name +
            "،\nمرفقة بطاقة دخولك إلى " +
            ev.name_ar +
            ". أبرزي الباركود عند البوابة.\n\nHello " +
            o.name +
            ",\nYour entry pass for " +
            ev.name_en +
            " is attached. Show the QR code at the gate.\n\nhttps://artmarks.net",
          { name: "ArtMarks-" + pass + ".png", b64: img.slice(pre.length) },
          emailShell(
            h1("بطاقة دخولك جاهزة") +
              para("أهلاً " + esc(o.name) + "، مرفقة بطاقة دخولك. اعرض الباركود الموجود فيها عند البوابة.") +
              detailRows(
                [
                  ["المعرض", esc(ev.name_ar)],
                  ["التاريخ", esc(ev.event_date + (ev.date_end ? " → " + ev.date_end : ""))],
                ]
                  .concat(ev.time_text ? [["الوقت", esc(fmtTime(ev.time_text, true))]] : [])
                  .concat(ev.venue_ar ? [["المكان", esc(ev.venue_ar)]] : [])
                  .concat([
                    ["النوع", isArt ? "فنان مشارك" : "ضيف"],
                    ["رقم البطاقة", '<span dir="ltr">' + pass + "</span>"],
                  ]),
              ) +
              para("<span style='color:#2f7f85;font-size:14px'>احفظ الصورة المرفقة في هاتفك لتفتحها بسرعة عند الوصول.</span>"),
            h1("Your entry pass is ready") +
              para("Hello " + esc(o.name) + ", your pass is attached. Show its QR code at the gate.") +
              detailRows(
                [
                  ["Exhibition", esc(ev.name_en)],
                  ["Date", esc(ev.event_date + (ev.date_end ? " → " + ev.date_end : ""))],
                ]
                  .concat(ev.time_text ? [["Time", esc(fmtTime(ev.time_text, false))]] : [])
                  .concat(ev.venue_en || ev.venue_ar ? [["Venue", esc(ev.venue_en || ev.venue_ar)]] : [])
                  .concat([
                    ["Pass type", isArt ? "Participating artist" : "Guest"],
                    ["Pass no.", pass],
                  ]),
              ) +
              para("<span style='color:#2f7f85;font-size:13px'>Save the attached image on your phone so you can open it quickly on arrival.</span>"),
          ),
        );
        if (ok) f.sh.getRange(o.row, 11).setValue(new Date());
        return ok ? { ok: true } : { ok: false, err: "mail", msg: LAST_ERR };
      }
    }
    return { ok: false, err: "bad" };
  } finally {
    L.releaseLock();
  }
}
function checkin(t, gate) {
  let changed = false;
  const L = LockService.getScriptLock();
  L.waitLock(10000);
  try {
    const ev = activeEvent();
    if (!ev) {
      // انتهى تاريخ المعرض: لا يُسمح بالدخول، ونُبلغ البوابة بسبب واضح
      const ended = closedErr() === "ended";
      logScan(null, gate, t, ended ? "closed" : "invalid", null);
      return { ok: true, status: ended ? "closed" : "invalid" };
    }
    const f = findTicket(ev, t);
    if (f) {
      const o = f.o,
        base = { ok: true, type: o.type, name: o.name, serial: o.serial };
      if (gate && gate !== o.type) {
        logScan(ev, gate, t, "wrong_gate", o);
        return Object.assign(base, { status: "wrong_gate" });
      }
      if (o.inAt) {
        logScan(ev, gate, t, "duplicate", o);
        return Object.assign(base, { status: "duplicate" });
      }
      f.sh.getRange(o.row, 9).setValue(new Date());
      f.sh.getRange(o.row, 13).setValue(ST_IN);
      logScan(ev, gate, t, "ok", o);
      changed = true;
      return Object.assign(base, { status: "ok" });
    }
    logScan(ev, gate, t, "invalid", null);
    return { ok: true, status: "invalid" };
  } finally {
    L.releaseLock();
    if (changed) touch(); // بعد تحرير القفل كي لا يؤخر البوابة
  }
}
// أعداد كل معرض: المسجّلون والداخلون (ضيوف وفنانون) — تظهر في لوحة الإدارة بعد كل معرض
function eventStats() {
  const m = {};
  computeStats().forEach((x) => (m[x.ev.id] = { guest: x.guest, artist: x.artist }));
  return { ok: true, stats: m };
}
function stats() {
  const ev = flagEvent();
  const z = { total: 0, inside: 0 },
    o = { ok: true, guest: Object.assign({}, z), artist: Object.assign({}, z) };
  if (!ev) return o;
  readVisitors(evSheet(ev, false)).forEach((r) => {
    o[r.type].total++;
    if (r.inAt) o[r.type].inside++;
  });
  return o;
}
