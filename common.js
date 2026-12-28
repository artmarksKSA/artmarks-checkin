window.AM = (function () {
  const api = async (a, d = {}) => {
    try {
      const r = await fetch(CFG.API, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ a, ...d }),
      });
      const tx = await r.text();
      try {
        return JSON.parse(tx);
      } catch (e) {
        return { ok: false, err: "net", msg: "رد غير JSON: " + tx.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) };
      }
    } catch (e) {
      return { ok: false, err: "net", msg: "لا اتصال: " + String((e && e.message) || e).slice(0, 60) };
    }
  };
  const pad = (c) => (c.type === "artist" ? "A-" : "G-") + String(c.serial).padStart(6, "0");
  const ld = (s) =>
    s
      ? new Promise((o) => {
          const i = new Image();
          i.onload = () => o(i);
          i.onerror = () => o(null);
          i.src = s;
        })
      : Promise.resolve(null);
  /* ====== تصميم البطاقة (1080×1800) — تصميم دبدوب المعتمد ======
     الفاتح #EEF5F0 للفنانين والغامق #12201A للضيوف، لمسة برتقالية #E86B2E للصفة — الخط: Almarai */
  const CFGCR = (window.CFG && window.CFG.CR) || "";
  const INVERT_QR_ON_DARK = true; // بطاقة الضيف: باركودات بيضاء بلا صندوق. false = لوحة سكرية بباركود داكن
  const QRR = [0.5, 0.25, 0.25]; // استدارة محدِّدات الـQR (بالوحدات) — مختبرة، لا تكبّريها
  const INK = "#06211E",
    TEAL = "#035157",
    SOFT = "rgba(3,81,87,.74)",
    CREAM = "#F5F0E1",
    SAND = "#F0CC98",
    FF = 'Almarai, "Almarai Local", "Segoe UI", Tahoma, Arial, sans-serif';
  const LINKS = { site: "https://artmarks.net/", gallery: "https://artmarksgallary.shop/store/" };
  const rr = (x, a, b, w, h, r) => {
    x.beginPath();
    x.roundRect ? x.roundRect(a, b, w, h, r) : x.rect(a, b, w, h);
  };
  // الوقت: يُحفظ بصيغة 24 ساعة «HH:MM – HH:MM» وفترتان تُفصلان بـ « | » ويُعرض بنظام 12 ساعة
  const hm12 = (t, ar) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return t;
    const h = +m[1] % 24;
    return (h % 12 || 12) + ":" + m[2] + " " + (h >= 12 ? (ar ? "م" : "PM") : ar ? "ص" : "AM");
  };
  const timeLines = (raw, ar) => {
    const src = latinDigits(String(raw || "")).trim(),
      out = [],
      re = /(\d{1,2}:\d{2})\s*[–—~-]\s*(\d{1,2}:\d{2})/g;
    let m;
    while ((m = re.exec(src))) out.push(hm12(m[1], ar) + " – " + hm12(m[2], ar));
    if (out.length) return out;
    const one = /^(\d{1,2}:\d{2})$/.exec(src);
    return one ? [hm12(one[1], ar)] : src ? [src] : [];
  };
  const mkQR = (data, ecl, tn) => {
    const q = qrcode(tn || 0, ecl);
    q.addData(data);
    q.make();
    return { q, n: q.getModuleCount() };
  };
  // رسم QR بمواصفات احترافية: وحدة صحيحة بالبكسل، محدِّدات بحواف ناعمة جداً. ink = لون الوحدات
  function drawQR(x, o, cx, top, m, ink) {
    const { q, n } = o,
      ox = Math.round(cx - (n * m) / 2),
      inF = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    x.fillStyle = ink || INK;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) if (!inF(r, c) && q.isDark(r, c)) x.fillRect(ox + c * m, top + r * m, m, m);
    const pr = (p, a, b, w, h, r) => (p.roundRect ? p.roundRect(a, b, w, h, r) : p.rect(a, b, w, h));
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r, c]) => {
      const fx = ox + c * m,
        fy = top + r * m,
        ring = new Path2D(),
        core = new Path2D();
      pr(ring, fx, fy, 7 * m, 7 * m, QRR[0] * m);
      pr(ring, fx + m, fy + m, 5 * m, 5 * m, QRR[1] * m);
      pr(core, fx + 2 * m, fy + 2 * m, 3 * m, 3 * m, QRR[2] * m);
      x.fill(ring, "evenodd");
      x.fill(core);
    });
  }
  // لوحة خلف الـQR (تُستخدم فقط إن عطّلتِ INVERT_QR_ON_DARK)
  function plate(x, cx, top, size, r, shadow, fill, stroke) {
    x.save();
    if (shadow) {
      x.shadowColor = "rgba(3,81,87,.16)";
      x.shadowBlur = 30;
      x.shadowOffsetY = 10;
    }
    x.fillStyle = fill || "#fff";
    rr(x, Math.round(cx - size / 2), top, size, size, r);
    x.fill();
    x.restore();
    x.strokeStyle = stroke || "rgba(3,81,87,.16)";
    x.lineWidth = 2;
    rr(x, Math.round(cx - size / 2), top, size, size, r);
    x.stroke();
  }
  // أيقونات خطية: ساعة وموقع
  function iconClock(x, cx, cy, col) {
    x.save();
    x.strokeStyle = col;
    x.lineWidth = 3;
    x.lineCap = "round";
    x.beginPath();
    x.arc(cx, cy, 16, 0, Math.PI * 2);
    x.stroke();
    x.beginPath();
    x.moveTo(cx, cy - 9);
    x.lineTo(cx, cy);
    x.lineTo(cx + 7, cy + 5);
    x.stroke();
    x.restore();
  }
  function iconPin(x, cx, cy, col) {
    x.save();
    x.strokeStyle = col;
    x.lineWidth = 3;
    x.lineJoin = "round";
    x.beginPath();
    x.moveTo(cx, cy + 20);
    x.bezierCurveTo(cx - 22, cy + 1, cx - 17, cy - 19, cx, cy - 19);
    x.bezierCurveTo(cx + 17, cy - 19, cx + 22, cy + 1, cx, cy + 20);
    x.closePath();
    x.stroke();
    x.beginPath();
    x.arc(cx, cy - 5, 5.5, 0, Math.PI * 2);
    x.stroke();
    x.restore();
  }
  async function drawCard(cv, c, lang) {
    // تصميم دبدوب المعتمد (2026-12-28): الفاتح للفنانين والغامق للضيوف، 1080×1800
    const W = 1080,
      H = 1800,
      ar = lang === "ar",
      art = c.type === "artist",
      dk = !art,
      x = cv.getContext("2d");
    cv.width = W;
    cv.height = H;
    await Promise.all([300, 400, 700, 800].map((w) => document.fonts.load(w + " 40px Almarai")));
    try {
      await document.fonts.load("400 40px 'Almarai Local'");
    } catch (e) {}
    const [lg, vis] = await Promise.all([
      ld(dk ? "logo-cream.png" : "logo-teal.png"),
      ld(dk ? "vision-light.png" : "vision-dark.png"),
    ]);
    const C = dk
      ? { bg0: "#16261E", bg1: "#0E1B14", head: "#EEF5F0", soft: "rgba(238,245,240,.72)", frame: "rgba(183,206,194,.55)", frame2: "rgba(183,206,194,.28)", rule: "rgba(183,206,194,.6)", ink: "#EEF5F0" }
      : { bg0: "#F2F7F3", bg1: "#E4EFE7", head: "#12201A", soft: "rgba(18,32,26,.66)", frame: "rgba(41,66,57,.5)", frame2: "rgba(41,66,57,.25)", rule: "rgba(41,66,57,.55)", ink: "#12201A" };
    const ACC = "#E86B2E";
    const bg = x.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, C.bg0);
    bg.addColorStop(1, C.bg1);
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);
    // خشونة كانفاس خفيفة ثابتة (لا عشوائية حتى لا تتغير البطاقة بين إصدارين)
    x.save();
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 5200; i++) {
      x.fillStyle = dk ? "rgba(238,245,240,.045)" : "rgba(18,32,26,.04)";
      x.fillRect(rnd() * W, rnd() * H, 2, 2);
    }
    x.restore();
    // علامة مائية: الشعار كبيراً أسفل اليسار كما في التصميم
    if (lg) {
      const wh = 980,
        ww = (wh * lg.width) / lg.height;
      x.save();
      x.globalAlpha = dk ? 0.07 : 0.06;
      x.drawImage(lg, -ww * 0.34, H - wh * 0.82, ww, wh);
      x.restore();
    }
    // إطار مزدوج رفيع
    x.strokeStyle = C.frame;
    x.lineWidth = 2;
    x.strokeRect(30, 30, W - 60, H - 60);
    x.strokeStyle = C.frame2;
    x.lineWidth = 1;
    x.strokeRect(39, 39, W - 78, H - 78);

    const cx = W / 2,
      mw = 900;
    const isAr = (s) => /[\u0600-\u06FF]/.test(s);
    const font = (w, sz) => w + " " + sz + "px " + FF;
    const arDig = (s) => (ar ? String(s).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]) : String(s));
    const txt = (s, y, sz, col, w, o = {}) => {
      if (!s) return;
      x.textAlign = o.al || "center";
      x.direction = (o.rtl !== undefined ? o.rtl : isAr(s)) ? "rtl" : "ltr";
      x.fillStyle = col;
      let f = sz;
      const maxw = o.maxw || mw;
      x.font = font(w, f);
      while (x.measureText(s).width > maxw && f > (o.min || 16)) {
        f -= 2;
        x.font = font(w, f);
      }
      if (o.ls && "letterSpacing" in x) x.letterSpacing = o.ls;
      x.fillText(s, o.x ?? cx, y);
      if ("letterSpacing" in x) x.letterSpacing = "0px";
    };
    const wrap2 = (s, sz, w, maxw, minSz) => {
      x.direction = isAr(s) ? "rtl" : "ltr";
      let f = sz;
      x.font = font(w, f);
      while (x.measureText(s).width > maxw && f > minSz) {
        f -= 2;
        x.font = font(w, f);
      }
      if (x.measureText(s).width <= maxw) return { f, ls: [s] };
      const p = s.split(" ");
      let best = null;
      for (let i = 1; i < p.length; i++) {
        const A = p.slice(0, i).join(" "),
          B = p.slice(i).join(" "),
          mx = Math.max(x.measureText(A).width, x.measureText(B).width);
        if (!best || mx < best.mx) best = { mx, A, B };
      }
      if (!best) return { f, ls: [s] };
      let g = Math.min(sz, 84);
      x.font = font(w, g);
      while (Math.max(x.measureText(best.A).width, x.measureText(best.B).width) > maxw && g > 36) {
        g -= 2;
        x.font = font(w, g);
      }
      return { f: g, ls: [best.A, best.B] };
    };

    // أعلى اليسار: السجل التجاري — أعلى اليمين: رؤية 2030
    if (CFGCR) txt("C.R. " + CFGCR, 94, 27, C.soft, 400, { rtl: false, al: "left", x: 64, maxw: 320, ls: "1px" });
    if (vis) {
      const vw = 196,
        vh = (vw * vis.height) / vis.width;
      x.drawImage(vis, W - 64 - vw, 56, vw, vh);
    }
    // الشعار في الوسط
    let y = 104;
    if (lg) {
      let lh = 286,
        lw = (lh * lg.width) / lg.height;
      if (lw > 440) {
        lw = 440;
        lh = (lw * lg.height) / lg.width;
      }
      x.drawImage(lg, cx - lw / 2, y, lw, lh);
      y += lh;
    }
    // اسم المعرض ديناميكي: سطر خفيف ثم سطر كبير إن وُجد فاصل، وإلا سطر/سطرا التفاف
    const evName = String((ar ? c.name_ar : c.name_en) || c.name_ar || c.name_en || "").trim();
    const parts = evName.split(/\s*[—–|]\s*/).filter(Boolean);
    y += 62; // توازن فراغات العنوان: أعدنا جزءاً من فصل السطر الصغير إلى ما فوق العنوان
    if (parts.length >= 2) {
      txt(parts[0], y, ar ? 50 : 46, C.soft, 300, { rtl: ar });
      y += 92;
      txt(parts.slice(1).join(" — "), y, 80, C.head, 700, { rtl: ar });
    } else {
      const ev = wrap2(evName, 76, 700, mw, 44);
      ev.ls.forEach((t, i) => txt(t, y + i * (ev.f + 16), ev.f, C.head, 700, { rtl: ar }));
      y += (ev.ls.length - 1) * (ev.f + 16);
    }
    // سطر إنجليزي صغير متباعد الحروف (اسم المعرض بالإنجليزية كما في التصميم)
    // 100 من خط قاعدة العنوان الكبير: قيمة وسطى متوازنة — 84 ضيقة بصرياً مع نزلات
    // الحروف العربية، و124 فصلت السطر الصغير عن العنوان فبدت المسافة مشوّهة
    const smallCaps = String(c.name_en || "").trim().toUpperCase();
    if (smallCaps) {
      y += 100;
      txt(smallCaps, y, 27, C.soft, 400, { rtl: false, maxw: 920, ls: "4px", min: 18 });
    } else {
      y += 36; // بلا سطر صغير: إبعاد الخط الفاصل عن نزلات العنوان الكبير
    }
    y += 40;
    x.fillStyle = C.rule;
    x.fillRect(cx - 175, y, 350, 2);
    // التاريخ والمكان والوقت ديناميكية من بيانات المعرض
    const loc = ar ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB",
      D = (v) => new Date(v + "T00:00:00"),
      d1 = D(c.event_date),
      d2 = c.date_end && c.date_end > c.event_date ? D(c.date_end) : null,
      mon = (d) => d.toLocaleDateString(loc, { month: "long" });
    const range = !d2
      ? d1.getDate() + " " + mon(d1)
      : d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear()
        ? d1.getDate() + " – " + d2.getDate() + " " + mon(d1)
        : d1.getDate() + " " + mon(d1) + " – " + d2.getDate() + " " + mon(d2);
    const year = d2 && d2.getFullYear() !== d1.getFullYear() ? d1.getFullYear() + "–" + d2.getFullYear() : String(d1.getFullYear());
    y += 60; // مسافات أهدأ: تقريب التاريخ من الخط الفاصل دون ضيق
    txt(arDig(range + " " + year), y, 47, C.head, 400, { rtl: ar });
    const periods = timeLines(c.time_text, ar).map((t) =>
      ar ? t.replace(/:00/g, "").replace(/ م/g, " مساءً").replace(/ ص/g, " صباحاً") : t.replace(/:00/g, "")
    );
    const venueTxt = String((ar ? c.venue_ar : c.venue_en) || c.venue_ar || c.venue_en || "").trim();
    const whenWhere = [periods.join(" | "), venueTxt].filter(Boolean).join(" | ");
    if (whenWhere) {
      y += 54;
      txt(arDig(whenWhere), y, 35, C.soft, 300, { rtl: ar, maxw: 920, min: 22 });
    }
    // الصفة برتقالية ثم الاسم كبيراً
    const label = art ? (ar ? "فنان مشارك" : "PARTICIPATING ARTIST") : ar ? "ضيف المعرض" : "EXHIBITION GUEST";
    y += 72; // تقريب الصفة من المكان؛ كان الفراغ هنا مبالغاً فيه
    txt(label, y, 37, ACC, 700, { rtl: ar, ls: ar ? "0px" : "3px" });
    const nm = wrap2(String(c.name || ""), 90, 700, 930, 56);
    y += 26 + Math.round(nm.f * 0.82); // الاسم أقرب إلى الصفة بتوازن
    nm.ls.forEach((t, i) => txt(t, y + i * (nm.f + 14), nm.f, C.head, 700, { maxw: 930 }));
    y += (nm.ls.length - 1) * (nm.f + 14);
    // باركود الدخول: تباين عالٍ ومنطقة هادئة من الخلفية نفسها
    const MQ = mkQR(c.ticket, "Q");
    let QA = mkQR(LINKS.site, "M"),
      QB = mkQR(LINKS.gallery, "M");
    if (QA.n !== QB.n) {
      const tn = Math.max((QA.n - 17) / 4, (QB.n - 17) / 4);
      QA = mkQR(LINKS.site, "M", tn);
      QB = mkQR(LINKS.gallery, "M", tn);
    }
    // الباركود أكبر قليلاً ليملأ الفراغ بدل تركه حوله، وسطر المسح والرقم قريبان منه:
    // mSize يشمل المنطقة الهادئة (4 وحدات أسفل الرمز) فالإزاحة الصغيرة بعدها كافية بصرياً.
    // الحد 1428 يضمن بقاء الرقم فوق كتلة الأسفل حتى مع اسم على سطرين (يصغر الرمز تلقائياً).
    const qrTop = y + 18,
      mM = Math.max(5, Math.min(13, Math.floor(Math.min(440, 1428 - qrTop) / (MQ.n + 8)))),
      mSize = (MQ.n + 8) * mM;
    drawQR(x, MQ, cx, qrTop + 4 * mM, mM, C.ink);
    txt(ar ? "امسح الرمز عند البوابة" : "Scan this code at the gate", qrTop + mSize + 14, 31, C.soft, 300, { rtl: ar });
    txt("No. " + pad(c), qrTop + mSize + 58, 37, C.head, 400, { rtl: false, ls: "1px" });
    // الأسفل: باركودا المنصة والجاليري يساراً، الموقع وسطاً، المنظِّم يميناً
    const sTop = 1534, // كتلة الأسفل أعلى قليلاً: توازن مع الرقم فوقها والسطر الأخير تحتها
      mS = 3,
      sSize = (Math.max(QA.n, QB.n) + 8) * mS;
    const items = [
      [QA, ar ? "المنصة" : "Platform"],
      [QB, ar ? "الجاليري" : "Gallery"],
    ];
    if (ar) items.reverse();
    const xs = [64 + sSize / 2, 64 + sSize * 1.5 + 26].map(Math.round);
    items.forEach((v, i) => {
      drawQR(x, v[0], xs[i], sTop + 4 * mS, mS, C.ink);
      txt(v[1], sTop + sSize + 40, 27, C.soft, 400, { rtl: ar, x: xs[i], maxw: sSize + 30 });
    });
    txt("artmarks.net", sTop + sSize + 40, 34, C.head, 400, { rtl: false });
    const org = ar
      ? ["مؤسسة بصمات فن", "لتنظيم المعارض والملتقيات"]
      : ["Organized by ArtMarks", "Exhibitions & Events"];
    txt(org[0], sTop + 52, 31, C.head, 700, { rtl: ar, al: "right", x: W - 64, maxw: 430 });
    txt(org[1], sTop + 98, 29, C.soft, 300, { rtl: ar, al: "right", x: W - 64, maxw: 430 });
    txt("ARTMARKS · EXHIBITIONS & EVENTS · EST. SAUDI ARABIA", H - 66, 24, C.soft, 400, { rtl: false, maxw: 940, ls: "3px", min: 16 });
    cv.dataset.layout = JSON.stringify({ qrTop, mSize, mM, sTop, sSize });
  }
  const blob = (cv) => new Promise((r) => cv.toBlob(r, "image/png"));
  const fname = (c) => "ArtMarks-" + pad(c) + ".png";
  async function share(cv, c, lang) {
    const b = await blob(cv),
      f = new File([b], fname(c), { type: "image/png" }),
      ar = lang === "ar";
    const text =
      (c.type === "artist"
        ? ar
          ? "أشارك بأعمالي في "
          : "I am exhibiting at "
        : ar
          ? "سأكون في "
          : "I'll be at ") +
      (ar ? c.name_ar : c.name_en) +
      " https://artmarks.net";
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try {
        await navigator.share({ files: [f], text });
        return "shared";
      } catch (e) {
        if (e.name === "AbortError") return "abort";
      }
    }
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
    return "wa";
  }
  async function download(cv, c) {
    const b = await blob(cv),
      a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = fname(c);
    a.click();
  }
  const mailCard = (cv, c) =>
    api("card_mail", { ticket: c.ticket, image: cv.toDataURL("image/png") });
  const okName = (n) =>
    /^[\p{L}\p{M}'.\-]+( [\p{L}\p{M}'.\-]+)+$/u.test(n) &&
    n.length >= 5 &&
    n.length <= 60 &&
    n.split(" ").every((w) => w.length >= 2) &&
    !/(.)\1{3,}/u.test(n);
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
  const okMail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && !BAD.includes(e.split("@")[1]);
  // اللغة المفروضة للاسم: عربي ← حروف عربية فقط، إنجليزي ← حروف لاتينية فقط
  const NAME_LANG = {
    ar: /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF' .\-]+$/,
    en: /^[A-Za-z\u00C0-\u024F' .\-]+$/,
  };
  const NAME_STRIP = {
    ar: /[^\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF' .\-]/g,
    en: /[^A-Za-z\u00C0-\u024F' .\-]/g,
  };
  const nameLangOk = (n, l) => (NAME_LANG[l] || NAME_LANG.ar).test(n);
  const nameFilter = (v, l) => v.replace(NAME_STRIP[l] || NAME_STRIP.ar, "");
  const AR_DIG = "٠١٢٣٤٥٦٧٨٩",
    FA_DIG = "۰۱۲۳۴۵۶۷۸۹";
  const latinDigits = (v) =>
    v.replace(/[٠-٩۰-۹]/g, (d) => String(AR_DIG.indexOf(d) >= 0 ? AR_DIG.indexOf(d) : FA_DIG.indexOf(d)));
  const clean = {
    name: (v) => v.trim().replace(/\s+/g, " "),
    phone: (v) => normPhone(v),
    email: (v) => v.trim().toLowerCase(),
  };
  return { qrR: QRR, api, pad, drawCard, share, download, mailCard, okName, okPhone, okMail, clean, nameLangOk, nameFilter };
})();
