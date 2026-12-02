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
  /* ====== تصميم البطاقة (1080×1920) ======
     ألوان الهوية: #035157 · #06211E · #D5CCAB · #F0CC98 — الخط: Almarai */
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
  const mkQR = (data, ecl) => {
    const q = qrcode(0, ecl);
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
    const W = 1080,
      H = 1920,
      ar = lang === "ar",
      art = c.type === "artist",
      dk = !art, // الضيف داكنة على نمط غلاف دليل الهوية، والفنان فاتحة
      x = cv.getContext("2d");
    cv.width = W;
    cv.height = H;
    await Promise.all([300, 400, 700, 800].map((w) => document.fonts.load(w + " 40px Almarai")));
    try {
      await document.fonts.load("400 40px 'Almarai Local'");
    } catch (e) {}
    const [lg, band, wm, vis] = await Promise.all([
      ld(dk ? "logo-cream.png" : "logo-teal.png"),
      ld(art ? "band-artist.png" : null),
      ld(dk ? "logo-cream.png" : null),
      ld(dk ? "vision-light.png" : "vision-dark.png"),
    ]);
    const C = dk
      ? { name: CREAM, head: CREAM, soft: "rgba(245,240,225,.74)", rule: "rgba(213,204,171,", acc: SAND, ink: CREAM, plate: "#FBF8EF", pstroke: "rgba(213,204,171,.55)" }
      : { name: TEAL, head: TEAL, soft: SOFT, rule: "rgba(3,81,87,", acc: TEAL, ink: INK, plate: "#fff", pstroke: "rgba(3,81,87,.16)" };
    if (dk) {
      const bg = x.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#035157");
      bg.addColorStop(1, "#06211E");
      x.fillStyle = bg;
      x.fillRect(0, 0, W, H);
      if (wm) {
        const wh = 1750,
          ww = (wh * wm.width) / wm.height;
        x.save();
        x.globalAlpha = 0.07;
        x.drawImage(wm, W - ww * 0.62, 330, ww, wh);
        x.restore();
      }
    } else {
      x.fillStyle = "#F1ECDA";
      x.fillRect(0, 0, W, H);
      const gr = x.createRadialGradient(W / 2, 900, 0, W / 2, 900, 1250);
      gr.addColorStop(0, "rgba(255,252,242,.6)");
      gr.addColorStop(1, "rgba(255,252,242,0)");
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }
    const cx = W / 2,
      mw = 860;
    let limit = H - 60;
    if (art) {
      if (band) x.drawImage(band, 0, H - band.height);
      limit = H - (band ? band.height : 210) - 30;
    }
    const isAr = (s) => /[\u0600-\u06FF]/.test(s);
    const firstStrongRtl = (s) => {
      const m = s.match(/[A-Za-z\u0600-\u06FF]/);
      return !!m && isAr(m[0]);
    };
    const font = (w, sz) => w + " " + sz + "px " + FF;
    const txt = (s, y, sz, col, w, o = {}) => {
      x.textAlign = o.al || "center";
      x.direction = (o.rtl !== undefined ? o.rtl : isAr(s)) ? "rtl" : "ltr";
      x.fillStyle = col;
      let f = sz;
      const maxw = o.maxw || mw;
      do {
        x.font = font(w, f);
        f -= 2;
      } while (x.measureText(s).width > maxw && f > (o.min || 12));
      if (o.ls && "letterSpacing" in x) x.letterSpacing = o.ls;
      x.fillText(s, o.x ?? cx, y);
      if ("letterSpacing" in x) x.letterSpacing = "0px";
    };
    const lines = (s, sz, w, maxw, minSz) => {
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
      let g = Math.min(sz, 72);
      x.font = font(w, g);
      while (Math.max(x.measureText(best.A).width, x.measureText(best.B).width) > maxw && g > 36) {
        g -= 2;
        x.font = font(w, g);
      }
      return { f: g, ls: [best.A, best.B] };
    };
    // يرسم كل كلمة/رقم منفصلاً من اليسار لليمين بترتيب ثابت (لتجنّب انقلاب الأرقام بجانب الكلمات العربية)
    const tokens = (s, sz, w, maxw) => {
      let f = sz,
        sp = 0,
        toks = [],
        width = 0;
      const measure = () => {
        x.font = font(w, f);
        x.direction = "ltr";
        sp = x.measureText(" ").width;
        toks = s
          .split(/\s+/)
          .filter(Boolean)
          .map((t) => ({ t, w: x.measureText(t).width, rtl: isAr(t) }));
        width = toks.reduce((p, k) => p + k.w, 0) + sp * Math.max(0, toks.length - 1);
      };
      measure();
      while (width > maxw && f > 14) {
        f -= 2;
        measure();
      }
      return { f, w, toks, sp, width };
    };
    const paintTokens = (L, left, y, col) => {
      x.fillStyle = col;
      x.font = font(L.w, L.f);
      x.textAlign = "left";
      let px = left;
      L.toks.forEach((k) => {
        x.direction = k.rtl ? "rtl" : "ltr";
        x.fillText(k.t, px, y);
        px += k.w + L.sp;
      });
    };
    const hl = (y, half, a) => {
      x.fillStyle = C.rule + a + ")";
      x.fillRect(cx - half, y, half * 2, 2);
    };
    // ---- التاريخ: «21 – 25 نوفمبر» ثم السنة كبيرة كالملصق ----
    const loc = ar ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB",
      D = (v) => new Date(v + "T00:00:00"),
      d1 = D(c.event_date),
      d2 = c.date_end && c.date_end > c.event_date ? D(c.date_end) : null,
      mon = (d) => {
        const m = d.toLocaleDateString(loc, { month: "long" });
        return ar ? m : m.toUpperCase();
      };
    const range = !d2
      ? d1.getDate() + " " + mon(d1)
      : d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear()
        ? d1.getDate() + " – " + d2.getDate() + " " + mon(d1)
        : d1.getDate() + " " + mon(d1) + " – " + d2.getDate() + " " + mon(d2);
    const year = d2 && d2.getFullYear() !== d1.getFullYear() ? d1.getFullYear() + "–" + d2.getFullYear() : String(d1.getFullYear());
    const timeTxt = String(c.time_text || "").trim(),
      venueTxt = String((ar ? c.venue_ar : c.venue_en) || c.venue_ar || c.venue_en || "").trim();
    const label = art ? (ar ? "فنان مشارك" : "PARTICIPATING ARTIST") : ar ? "ضيف المعرض" : "EXHIBITION GUEST";
    const nm = lines(c.name, 92, 800, mw, 60),
      ev = lines(ar ? c.name_ar : c.name_en, 48, 700, mw, 34);
    const MQ = mkQR(c.ticket, "Q"),
      QA = mkQR(LINKS.site, "M"),
      QB = mkQR(LINKS.gallery, "M");

    // ---- مخطط عمودي: يُجرَّب من الأكبر إلى الأضغط حتى يتّسع ----
    const plan = (o) => {
      const P = {},
        g = o.gx || 0;
      let y = o.top;
      P.logo = y;
      y += o.lh + 28 + g;
      P.label = y + 38;
      y = P.label + 40;
      P.name = y + 66;
      y = P.name + (nm.ls.length - 1) * (nm.f + 16) + 30 + g / 2;
      P.line = y;
      y += 50;
      P.event = y;
      y += (ev.ls.length - 1) * (ev.f + 12) + 54 + g / 2;
      P.range = y;
      y += 14;
      P.year = y + Math.round(o.ys * 0.74);
      y = P.year + 24 + g / 2;
      if (timeTxt) {
        P.time = y + 26;
        y = P.time + 22;
      }
      if (venueTxt) {
        P.venue = y + 26;
        y = P.venue + 22;
      }
      y += 16 + g / 2;
      P.mTop = y;
      P.mSize = (MQ.n + 8) * o.mM;
      y += P.mSize + 10;
      P.scan = y + 22;
      P.serial = P.scan + 56;
      P.mainEnd = P.serial + 22;
      P.sSize = (Math.max(QA.n, QB.n) + 8) * o.mS;
      P.blockH = 26 + P.sSize + 34 + 24;
      P.need = P.mainEnd + P.blockH;
      return P;
    };
    const tiers = art
      ? [
          { lh: 190, ys: 140, mM: 10, mS: 4 },
          { lh: 170, ys: 130, mM: 10, mS: 4 },
          { lh: 150, ys: 120, mM: 10, mS: 4 },
          { lh: 140, ys: 110, mM: 10, mS: 3 },
          { lh: 130, ys: 100, mM: 9, mS: 3 },
        ]
      : [
          { lh: 240, ys: 200, mM: 12, mS: 4 },
          { lh: 220, ys: 190, mM: 12, mS: 4 },
          { lh: 200, ys: 180, mM: 11, mS: 4 },
          { lh: 190, ys: 170, mM: 10, mS: 4 },
          { lh: 170, ys: 150, mM: 10, mS: 3 },
        ];
    const top0 = art ? 60 : 64;
    let T = tiers[tiers.length - 1],
      P = null;
    for (const t of tiers) {
      const p = plan({ ...t, top: top0, gx: 0 });
      if (p.need <= limit) {
        T = t;
        P = p;
        break;
      }
    }
    if (!P) P = plan({ ...T, top: top0, gx: 0 });
    const gx = Math.max(0, Math.min(28, Math.round((limit - P.need) / 5)));
    P = plan({ ...T, top: top0, gx });
    // الكتلة السفلية (باركودات المنصة والجاليري + المنظِّم) مثبّتة أسفل البطاقة
    P.bTop = limit - P.blockH;
    P.sTop = P.bTop + 26;
    P.sLab = P.sTop + P.sSize + 30;
    P.sDom = P.sLab + 22;
    Object.keys(P).forEach((k) => (P[k] = Math.round(P[k])));

    // ================= الرسم =================
    // أعلى اليمين: شعار رؤية 2030 — أعلى اليسار: السجل التجاري
    if (vis) {
      const vw = 200,
        vh = (vw * vis.height) / vis.width;
      x.drawImage(vis, W - 56 - vw, 60, vw, vh);
    }
    if (CFGCR) txt("C.R: " + CFGCR, 100, 26, C.soft, 700, { rtl: false, al: "left", x: 56, maxw: 300, ls: "1px" });
    // الشعار
    if (lg) {
      const w = (T.lh * lg.width) / lg.height;
      x.drawImage(lg, cx - w / 2, P.logo, w, T.lh);
    }
    txt(label, P.label, art ? 54 : 56, C.head, 700, { rtl: ar, ls: ar ? "0px" : "2px" });
    x.textAlign = "center";
    x.fillStyle = C.name;
    nm.ls.forEach((s, i) => {
      x.direction = isAr(s) ? "rtl" : "ltr";
      x.font = font(800, nm.f);
      x.fillText(s, cx, P.name + i * (nm.f + 16));
    });
    hl(P.line, 260, 0.55);
    ev.ls.forEach((s, i) => {
      x.textAlign = "center";
      x.direction = ar ? "rtl" : "ltr";
      x.fillStyle = C.head;
      x.font = font(700, ev.f);
      x.fillText(s, cx, P.event + i * (ev.f + 12));
    });
    // التاريخ كملصق المعرض: اليوم/الشهر بلون مميز ثم السنة كبيرة
    {
      const L = tokens(range, 44, 700, mw);
      paintTokens(L, cx - L.width / 2, P.range, C.acc);
    }
    txt(year, P.year, T.ys, C.name, 800, { rtl: false, ls: "2px", maxw: 700 });
    // الوقت والمكان بأيقونات
    const iconRow = (kind, s, y, rtl, tok) => {
      let L = null,
        tw;
      if (tok) {
        L = tokens(s, 32, 700, mw - 80);
        tw = L.width;
      } else {
        x.direction = rtl ? "rtl" : "ltr";
        let f = 32;
        x.font = font(700, f);
        while (x.measureText(s).width > mw - 80 && f > 20) {
          f -= 2;
          x.font = font(700, f);
        }
        tw = x.measureText(s).width;
      }
      const gw = 34 + 18 + tw,
        left = cx - gw / 2,
        iy = y - 11,
        ic = kind === "clock" ? iconClock : iconPin;
      let textLeft;
      if (ar) {
        ic(x, left + gw - 17, iy, C.acc);
        textLeft = left;
      } else {
        ic(x, left + 17, iy, C.acc);
        textLeft = left + 52;
      }
      if (tok) paintTokens(L, textLeft, y, C.head);
      else {
        x.fillStyle = C.head;
        x.textAlign = "left";
        x.fillText(s, textLeft, y);
      }
    };
    if (timeTxt) iconRow("clock", timeTxt, P.time, false, true);
    if (venueTxt) iconRow("pin", venueTxt, P.venue, firstStrongRtl(venueTxt));
    // باركود الدخول (الأكبر) بلا صندوق
    const flat = !dk || INVERT_QR_ON_DARK,
      QINK = C.ink;
    if (!flat) plate(x, cx, P.mTop, P.mSize, 30, true, C.plate, C.pstroke);
    drawQR(x, MQ, cx, P.mTop + 4 * T.mM, T.mM, QINK);
    txt(ar ? "امسح هذا الرمز عند البوابة" : "SCAN THIS CODE AT THE GATE", P.scan, 28, C.head, 700, { rtl: ar });
    txt("No. " + pad(c), P.serial, 50, C.head, 800, { rtl: false, ls: "1px" });
    // الكتلة السفلية
    x.fillStyle = C.rule + ".4)";
    x.fillRect(56, P.bTop, W - 112, 1);
    const X0 = 44,
      gap = 12,
      items = [
        [QA, ar ? "المنصة" : "Platform", "artmarks.net"],
        [QB, ar ? "الجاليري" : "Gallery", "artmarksgallary.shop"],
      ];
    if (ar) items.reverse(); // العربية: المنصة على يمين الجاليري
    const xs = [X0 + P.sSize / 2, X0 + P.sSize * 1.5 + gap].map(Math.round);
    items.forEach((v, i) => {
      if (!flat) plate(x, xs[i], P.sTop, P.sSize, 18, false, C.plate, C.pstroke);
      drawQR(x, v[0], xs[i], P.sTop + 4 * T.mS, T.mS, QINK);
      txt(v[1], P.sLab, 24, C.head, 700, { rtl: ar, x: xs[i], maxw: P.sSize });
      txt(v[2], P.sDom, 16, C.soft, 400, { rtl: false, x: xs[i], maxw: P.sSize + 8 });
    });
    // المنظِّم (أسفل اليمين)
    const rx = W - 56,
      org = ar
        ? [["تنظيم", 22, 400, C.soft], ["مؤسسة بصمات فن", 36, 800, C.head], ["لتنظيم المعارض والملتقيات", 24, 700, C.head], ["artmarks.net", 22, 400, C.soft]]
        : [["ORGANIZED BY", 20, 400, C.soft], ["ArtMarks", 38, 800, C.head], ["Exhibitions & Events", 26, 700, C.head], ["artmarks.net", 22, 400, C.soft]];
    let oy = P.sTop + 36;
    org.forEach((l, i) => {
      txt(l[0], oy, l[1], l[3], l[2], { rtl: ar && i < 3, al: "right", x: rx, maxw: 560, ls: !ar && i === 0 ? "3px" : "0px" });
      oy += i === 1 ? 40 : i === 0 ? 38 : 34;
    });
    cv.dataset.layout = JSON.stringify({ cx, xs, sSize: P.sSize, sTop: P.sTop, mTop: P.mTop, mSize: P.mSize, mM: T.mM, mS: T.mS, ys: T.ys, need: P.need, limit, gx, bTop: P.bTop });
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
  const okPhone = (p) => {
    const d = p.replace(/\D/g, "");
    return (
      /^\+?\d{8,15}$/.test(p) &&
      !/^(\d)\1+$/.test(d) &&
      !/(012345|123456|234567|345678|456789)/.test(d) &&
      !(/^05/.test(p) && p.length != 10)
    );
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
    phone: (v) => latinDigits(v).replace(/[\s-]/g, "").replace(/^00/, "+"),
    email: (v) => v.trim().toLowerCase(),
  };
  return { qrR: QRR, api, pad, drawCard, share, download, mailCard, okName, okPhone, okMail, clean, nameLangOk, nameFilter };
})();
