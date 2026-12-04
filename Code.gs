// ArtMarks check-in backend v3.5 — Google Sheet in your Drive = database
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
];
const VI_H = [
  "event_id",
  "serial",
  "name",
  "phone",
  "email",
  "ticket",
  "created_at",
  "checked_in_at",
  "type",
  "source",
  "card_mailed",
  "lang",
];
const isT = (v) => v === true || String(v).toUpperCase() === "TRUE";
const typeOf = (r) => (String(r[8] || "guest") === "artist" ? "artist" : "guest");
// ورقة مستقلة لكل نوع: Guests للضيوف و Artists للفنانين (نفس الأعمدة)
const SHN = { guest: "Guests", artist: "Artists" };
const TYPES = ["guest", "artist"];
const visSheet = (type) => sheetOf(SHN[type], VI_H);
// يبحث عن تذكرة في الورقتين ويُرجع { sh, i, row, type }
function findTicket(ev, t) {
  for (const type of TYPES) {
    const sh = visSheet(type),
      v = sh.getDataRange().getValues();
    for (let i = 1; i < v.length; i++)
      if (String(v[i][5]) === t && String(v[i][0]) === ev.id) return { sh, i, row: v[i], type };
  }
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
function logScan(ev, gate, t, status, row) {
  try {
    sheetOf("Scans", SC_H).appendRow([
      new Date(),
      ev ? ev.id : "",
      gate || "",
      String(t).slice(0, 36),
      status,
      row ? row[2] : "",
      row ? row[1] : "",
      row ? typeOf(row) : "",
    ]);
  } catch (e) {}
}
function buildDashboard() {
  const s = SS();
  const d = s.getSheetByName("Dashboard") || s.insertSheet("Dashboard", 0);
  const rows = [
    ["لوحة المتابعة (تُحدَّث تلقائياً)", "", "", ""],
    ["", "", "", ""],
    [
      "المعرض الفعّال",
      '=IFERROR(INDEX(Events!B:B,MATCH(TRUE,Events!E:E,0)),"لا يوجد معرض مفعّل")',
      "",
      "",
    ],
    ["معرّف المعرض", '=IFERROR(INDEX(Events!A:A,MATCH(TRUE,Events!E:E,0)),"")', "", ""],
    ["", "", "", ""],
    ["", "المسجلون", "الداخلون", "المتبقون"],
    [
      "الضيوف",
      "=COUNTIFS(Guests!A:A,$B$4)",
      '=COUNTIFS(Guests!A:A,$B$4,Guests!H:H,"<>")',
      "=B7-C7",
    ],
    [
      "الفنانون",
      "=COUNTIFS(Artists!A:A,$B$4)",
      '=COUNTIFS(Artists!A:A,$B$4,Artists!H:H,"<>")',
      "=B8-C8",
    ],
    ["الإجمالي", "=B7+B8", "=C7+C8", "=D7+D8"],
    ["", "", "", ""],
    ["تسجيل ذاتي عند المدخل (ملصق QR)", '=COUNTIFS(Guests!A:A,$B$4,Guests!J:J,"walkin")', "", ""],
    ["بطاقات مكررة (مُسحت سابقاً)", '=COUNTIFS(Scans!B:B,$B$4,Scans!E:E,"duplicate")', "", ""],
    ["بطاقات في بوابة خاطئة", '=COUNTIFS(Scans!B:B,$B$4,Scans!E:E,"wrong_gate")', "", ""],
    ["بطاقات غير صالحة", '=COUNTIFS(Scans!B:B,$B$4,Scans!E:E,"invalid")', "", ""],
  ];
  d.getRange(1, 1, rows.length, 4).setValues(rows);
}
// ترحيل مرة واحدة: ورقة Visitors القديمة (ضيوف + فنانون) ← Guests و Artists
function migrateVisitors() {
  const s = SS(),
    old = s.getSheetByName("Visitors");
  const art = s.getSheetByName("Artists");
  // ورقة Artists من الإصدار السابق كانت معادلة عرض (FILTER): نفرّغها لتصير ورقة بيانات حقيقية
  if (art && String(art.getRange("A2").getFormula ? art.getRange("A2").getFormula() : "").indexOf("FILTER") > -1)
    art.clear();
  visSheet("guest");
  visSheet("artist");
  if (!old) return;
  const g = visSheet("guest"),
    a = visSheet("artist"),
    pad = (r) => {
      const x = r.slice(0, VI_H.length);
      while (x.length < VI_H.length) x.push("");
      return x;
    },
    rows = old
      .getDataRange()
      .getValues()
      .slice(1)
      .filter((r) => String(r[0]) !== "");
  const gr = rows.filter((r) => typeOf(r) === "guest").map(pad),
    ar = rows.filter((r) => typeOf(r) === "artist").map(pad);
  if (gr.length) g.getRange(g.getLastRow() + 1, 1, gr.length, VI_H.length).setValues(gr);
  if (ar.length) a.getRange(a.getLastRow() + 1, 1, ar.length, VI_H.length).setValues(ar);
  old.setName("Visitors_old_backup"); // لا نحذف بيانات أحد: تبقى نسخة احتياطية
}
function styleSheets() {
  const S = SS();
  try {
    S.setSpreadsheetTimeZone(TZ);
  } catch (e) {}
  const cfg = {
    Events: [EV_H.length, [260, 220, 260, 110, 70, 90, 90, 110, 170, 200, 200]],
    Guests: [VI_H.length, [260, 70, 190, 130, 220, 260, 150, 150, 70, 90, 150, 60]],
    Artists: [VI_H.length, [260, 70, 190, 130, 220, 260, 150, 150, 70, 90, 150, 60]],
    Scans: [SC_H.length, [150, 260, 70, 260, 110, 190, 70, 70]],
  };
  Object.keys(cfg).forEach((name) => {
    try {
      const sh = S.getSheetByName(name);
      if (!sh) return;
      sh.getRange(1, 1, 1, cfg[name][0])
        .setBackground(name === "Artists" ? "#06211E" : "#035157")
        .setFontColor("#ffffff")
        .setFontWeight("bold")
        .setHorizontalAlignment("center");
      sh.setFrozenRows(1);
      cfg[name][1].forEach((w, i) => sh.setColumnWidth(i + 1, w));
      sh.setTabColor(name === "Artists" ? "#06211E" : "#035157");
    } catch (e) {}
  });
  ["Guests", "Artists"].forEach((n) => {
    try {
      const v = S.getSheetByName(n);
      const rule = SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=$H2<>""')
        .setBackground("#e3f1e6")
        .setRanges([v.getRange("A2:L2000")])
        .build();
      v.setConditionalFormatRules([rule]);
    } catch (e) {}
  });
  try {
    const d = S.getSheetByName("Dashboard");
    [260, 220, 120, 120].forEach((w, i) => d.setColumnWidth(i + 1, w));
    d.getRange("A1").setFontSize(16).setFontWeight("bold").setFontColor("#035157");
    d.getRange("A6:D6").setBackground("#035157").setFontColor("#ffffff").setFontWeight("bold");
    d.getRange("A7:A14").setFontWeight("bold");
    d.getRange("B7:D9").setFontSize(14).setHorizontalAlignment("center");
    d.setRightToLeft(true);
    d.setTabColor("#1b7f3b");
  } catch (e) {}
}
function setup() {
  const s = SS();
  const ev = s.getSheetByName("Events") || s.insertSheet("Events");
  ev.getRange(1, 1, 1, EV_H.length).setValues([EV_H]);
  ev.getRange("A:D").setNumberFormat("@");
  migrateVisitors();
  TYPES.forEach((t) => {
    const vi = visSheet(t);
    vi.getRange(1, 1, 1, VI_H.length).setValues([VI_H]);
    vi.getRange("A:A").setNumberFormat("@");
    vi.getRange("C:F").setNumberFormat("@");
    vi.getRange("I:J").setNumberFormat("@");
    vi.getRange("L:L").setNumberFormat("@");
    vi.getRange("G:H").setNumberFormat("yyyy-mm-dd hh:mm:ss");
    vi.getRange("K:K").setNumberFormat("yyyy-mm-dd hh:mm:ss");
  });
  const sc = sheetOf("Scans", SC_H);
  sc.getRange(1, 1, 1, SC_H.length).setValues([SC_H]);
  sc.getRange("B:D").setNumberFormat("@");
  sc.getRange("A:A").setNumberFormat("yyyy-mm-dd hh:mm:ss");
  buildDashboard();
  styleSheets();
  s.getSheets().forEach((x) => {
    if (x.getLastRow() === 0 && /^(Sheet ?1|ورقة ?1|الورقة ?1)$/.test(x.getName()))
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
  return ContentService.createTextOutput("ArtMarks check-in API v3.5");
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
function cardOf(ev, r) {
  return {
    name: r[2],
    serial: r[1],
    ticket: String(r[5]),
    type: typeOf(r),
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
    ["Events", "Guests", "Artists", "Scans", "Dashboard"].forEach(
      (n) => (sheets[n] = !!S.getSheetByName(n)),
    );
    const ev = flagEvent(),
      sc = S.getSheetByName("Scans"),
      cnt = (n) => (S.getSheetByName(n) ? Math.max(0, S.getSheetByName(n).getLastRow() - 1) : 0);
    return {
      ok: true,
      version: "3.1",
      sheets: sheets,
      event: ev ? ev.name_ar : null,
      event_open: ev ? ev.open : false,
      visitors: cnt("Guests") + cnt("Artists"),
      guests: cnt("Guests"),
      artists: cnt("Artists"),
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
          return { ok: true };
        }
      return { ok: false, err: "bad" };
    }
    const n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 5, n - 1, 1).setValue(false);
    sh.appendRow([Utilities.getUuid(), n1, n2, dt, true, 0, 0, de, tm, v1, v2]);
    sh.getRange(sh.getLastRow(), 9).setNumberFormat("@").setValue(tm); // الوقت نص دائماً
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
    return { ok: f };
  }
  if (a === "visitors") {
    const ev = flagEvent(); // يعمل حتى بعد انتهاء تاريخ المعرض لتنزيل القائمة
    if (!ev) return { ok: true, rows: [] };
    const rows = [];
    TYPES.forEach((type) =>
      visSheet(type)
        .getDataRange()
        .getValues()
        .slice(1)
        .filter((r) => String(r[0]) === ev.id)
        .forEach((r) =>
          rows.push({
            type: type,
            serial: r[1],
            name: r[2],
            phone: r[3],
            email: r[4],
            source: r[9] || "online",
            lang: r[11] || "",
            registered: ft(r[6]),
            checked_in: ft(r[7]),
          }),
        ),
    );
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
  const L = LockService.getScriptLock();
  L.waitLock(20000);
  try {
    const ev = activeEvent();
    if (!ev) return { ok: false, err: closedErr() };
    const sh = visSheet(o.type), // ورقة Guests أو Artists حسب النوع
      v = sh.getDataRange().getValues();
    let row = null;
    for (let i = 1; i < v.length; i++)
      if (String(v[i][0]) === ev.id && String(v[i][4]).toLowerCase() === email) {
        row = v[i];
        break;
      }
    if (!row) {
      const serial = nextSerial(ev, o.type);
      row = [
        ev.id,
        serial,
        o.name,
        o.phone,
        email,
        Utilities.getUuid(),
        new Date(),
        "",
        o.type,
        o.src || "online",
        "",
        o.lang || "ar",
      ];
      sh.appendRow(row);
    }
    return { ok: true, card: cardOf(ev, row) };
  } finally {
    L.releaseLock();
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
      const sh = f.sh,
        i = f.i,
        v = { [i]: f.row };
      {
        if (!v[i][4]) return { ok: false, err: "noemail" };
        if (v[i][10]) return { ok: true, already: true };
        const isArt = f.type === "artist",
          pass = (isArt ? "A-" : "G-") + String(v[i][1]).padStart(6, "0");
        const ok = mail(
          String(v[i][4]),
          "بطاقة دخولك | Your entry pass – ArtMarks",
          "أهلاً " +
            v[i][2] +
            "،\nمرفقة بطاقة دخولك إلى " +
            ev.name_ar +
            ". أبرزي الباركود عند البوابة.\n\nHello " +
            v[i][2] +
            ",\nYour entry pass for " +
            ev.name_en +
            " is attached. Show the QR code at the gate.\n\nhttps://artmarks.net",
          { name: "ArtMarks-" + pass + ".png", b64: img.slice(pre.length) },
          emailShell(
            h1("بطاقة دخولك جاهزة") +
              para("أهلاً " + esc(v[i][2]) + "، مرفقة بطاقة دخولك. اعرض الباركود الموجود فيها عند البوابة.") +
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
              para("Hello " + esc(v[i][2]) + ", your pass is attached. Show its QR code at the gate.") +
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
        if (ok) sh.getRange(i + 1, 11).setValue(new Date());
        return ok ? { ok: true } : { ok: false, err: "mail", msg: LAST_ERR };
      }
    }
    return { ok: false, err: "bad" };
  } finally {
    L.releaseLock();
  }
}
function checkin(t, gate) {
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
      const type = f.type,
        row = f.row,
        base = { ok: true, type: type, name: row[2], serial: row[1] };
      if (gate && gate !== type) {
        logScan(ev, gate, t, "wrong_gate", row);
        return Object.assign(base, { status: "wrong_gate" });
      }
      if (row[7]) {
        logScan(ev, gate, t, "duplicate", row);
        return Object.assign(base, { status: "duplicate" });
      }
      f.sh.getRange(f.i + 1, 8).setValue(new Date());
      logScan(ev, gate, t, "ok", row);
      return Object.assign(base, { status: "ok" });
    }
    logScan(ev, gate, t, "invalid", null);
    return { ok: true, status: "invalid" };
  } finally {
    L.releaseLock();
  }
}
// أعداد كل معرض: المسجّلون والداخلون (ضيوف وفنانون) — تظهر في لوحة الإدارة بعد كل معرض
function eventStats() {
  const m = {};
  TYPES.forEach((type) =>
    visSheet(type)
      .getDataRange()
      .getValues()
      .slice(1)
      .forEach((r) => {
        const id = String(r[0] || "");
        if (!id) return;
        const e = m[id] || (m[id] = { guest: { total: 0, inside: 0 }, artist: { total: 0, inside: 0 } });
        e[type].total++;
        if (r[7]) e[type].inside++;
      }),
  );
  try {
    writeSummary(m);
  } catch (e) {
    console.error("summary: " + e);
  }
  return { ok: true, stats: m };
}
// ورقة Summary: إجمالي كل معرض (مسجّلون / دخلوا) محفوظة في الشيت حتى بعد حجب المعارض السابقة من لوحة الإدارة
function writeSummary(m) {
  const ss = SS(),
    ev = ss.getSheetByName("Events").getDataRange().getValues().slice(1).filter((v) => v[0]);
  const rows = ev
    .map((v) => {
      const s = m[String(v[0])] || { guest: { total: 0, inside: 0 }, artist: { total: 0, inside: 0 } };
      return [
        String(v[1]),
        fd(v[3]),
        s.guest.total,
        s.guest.inside,
        s.artist.total,
        s.artist.inside,
        s.guest.total + s.artist.total,
        s.guest.inside + s.artist.inside,
      ];
    })
    .sort((a, b) => (a[1] < b[1] ? 1 : -1)); // الأحدث أولاً
  const head = ["المعرض", "التاريخ", "الضيوف المسجّلون", "الضيوف الذين دخلوا", "الفنانون المسجّلون", "الفنانون الذين دخلوا", "إجمالي المسجّلين", "إجمالي من دخل"];
  const sh = ss.getSheetByName("Summary") || ss.insertSheet("Summary");
  sh.clearContents();
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
  if (rows.length) sh.getRange(2, 1, rows.length, head.length).setValues(rows);
  sh.setFrozenRows(1);
}
function stats() {
  const ev = flagEvent();
  const z = { total: 0, inside: 0 },
    o = { ok: true, guest: Object.assign({}, z), artist: Object.assign({}, z) };
  if (!ev) return o;
  TYPES.forEach((type) =>
    visSheet(type)
      .getDataRange()
      .getValues()
      .slice(1)
      .filter((r) => String(r[0]) === ev.id)
      .forEach((r) => {
        o[type].total++;
        if (r[7]) o[type].inside++;
      }),
  );
  return o;
}
