(function () {
  const $ = (i) => document.getElementById(i),
    ART = document.body.dataset.type === "artist",
    TYPE = ART ? "artist" : "guest",
    A = AM;
  const T = {
    ar: {
      titleG: "تسجيل الزوار",
      titleA: "تسجيل الفنانين المشاركين",
      name: "الاسم الكامل",
      phone: "رقم الجوال",
      email: "البريد الإلكتروني",
      acode: "رمز الفنانين",
      send: "احصل على بطاقة الدخول",
      code: "الرمز المرسل إلى بريدك",
      verify: "تأكيد وإصدار البطاقة",
      dl: "حفظ البطاقة",
      share: "مشاركة / واتساب",
      mail: "إرسال نسخة إلى بريدي",
      mailed: "أُرسلت نسخة من البطاقة إلى بريدك",
      again: "تسجيل زائر آخر",
      hint: "على الآيفون: اختر «حفظ الصورة» من قائمة المشاركة.",
      eN: "اكتب اسمك الحقيقي بالحروف العربية فقط (اسمان على الأقل)",
      eD: "انتهى المعرض، التسجيل مغلق",
      phN: "مثال: سارة عبدالله الحربي",
      gate: "اعرض هذه البطاقة عند البوابة ليمسحها فريق التنظيم.",
      eP: "رقم الجوال غير صحيح. اكتب رقماً حقيقياً بصيغة 05xxxxxxxx، أو رقماً دولياً يبدأ بـ +",
      eM: "البريد الإلكتروني غير صحيح",
      eC: "الرمز غير صحيح أو منتهي",
      eE: "التسجيل مغلق حالياً",
      eX: "تعذّر الإرسال، حاول بعد قليل",
      eR: "محاولات كثيرة لهذا البريد، حاول بعد ساعة",
      eB: "النظام مشغول، حاول بعد دقيقة",
      eQ: "تعذّر الإرسال حالياً، راجع فريق التنظيم",
      eA: "رمز الفنانين غير صحيح",
      sent: "أرسلنا رمز التحقق إلى ",
      nHint: "اكتب الاسم بالأحرف العربية فقط (لغة الصفحة الآن: العربية)",
      wLang: "لا يمكن كتابة أحرف إنجليزية هنا لأن لغة الصفحة الآن العربية، والاسم يُكتب بالعربية فقط. لكتابة اسمك بالإنجليزية بدّل اللغة إلى EN.",
      wSym: "الأرقام والرموز غير مسموحة في الاسم، استخدم الحروف فقط.",
      wSw: "التبديل إلى الإنجليزية",
      wClr: "تغيّرت اللغة إلى العربية، فمُسح الاسم الذي كُتب بالإنجليزية. اكتب اسمك بالأحرف العربية.",
    },
    en: {
      titleG: "Visitor registration",
      titleA: "Participating artists registration",
      name: "Full name",
      phone: "Mobile number",
      email: "Email",
      acode: "Artists code",
      send: "Get your entry pass",
      code: "Code sent to your email",
      verify: "Verify and get my pass",
      dl: "Save pass",
      share: "Share / WhatsApp",
      mail: "Email me a copy",
      mailed: "A copy was sent to your email",
      again: "Register another visitor",
      hint: "On iPhone: choose “Save Image” from the share sheet.",
      eN: "Write your real name using English letters only (at least two words)",
      eD: "The exhibition has ended. Registration is closed",
      phN: "e.g. Sarah Abdullah Alharbi",
      gate: "Show this pass at the gate so the team can scan it.",
      eP: "Invalid mobile number. Use a real number like 05xxxxxxxx, or an international number starting with +",
      eM: "Invalid email address",
      eC: "Wrong or expired code",
      eE: "Registration is closed",
      eX: "Could not send. Please try again",
      eR: "Too many attempts for this email. Try again in an hour",
      eB: "System busy. Try again in a minute",
      eQ: "Cannot send right now. Please ask the staff",
      eA: "Invalid artists code",
      sent: "We sent a verification code to ",
      nHint: "Write your name in English letters only (page language: English)",
      wLang: "Arabic letters can't be typed here because the page language is English, and the name must be in English. To write your name in Arabic, switch the language to عربي.",
      wSym: "Digits and symbols are not allowed in names. Please use letters only.",
      wSw: "Switch to Arabic",
      wClr: "The language changed to English, so the name typed in Arabic was cleared. Please write your name in English letters.",
    },
  };
  const SRC = new URLSearchParams(location.search).get("src") === "walkin" ? "walkin" : "online";
  let L = "ar",
    ended = false,
    ev = null,
    last = null,
    nm,
    ph,
    em;
  // تنبيه فوري يشرح سبب عدم قبول الحرف بدل حذفه بصمت
  const OTHER = { ar: /[A-Za-z\u00C0-\u024F]/, en: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/ };
  let warnTimer = 0;
  const warn = (text, withSwitch) => {
    const w = $("nwarn");
    w.textContent = text;
    if (text && withSwitch) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lnk";
      b.textContent = T[L].wSw;
      b.onclick = () => $("lang").click();
      w.append(" ", b);
    }
    clearTimeout(warnTimer);
    if (text) warnTimer = setTimeout(() => (w.textContent = ""), 12000);
  };
  const explainRemoved = (removed) => {
    const hasOther = OTHER[L].test(removed),
      hasSym = removed.replace(new RegExp(OTHER[L].source, "g"), "").trim() !== "";
    const parts = [];
    if (hasOther) parts.push(T[L].wLang);
    if (hasSym) parts.push(T[L].wSym);
    warn(parts.join(" "), hasOther);
  };
  function ui() {
    document.documentElement.lang = L;
    document.documentElement.dir = L == "ar" ? "rtl" : "ltr";
    document.querySelectorAll("[data-i]").forEach((e) => (e.textContent = T[L][e.dataset.i]));
    $("ttl").textContent = T[L][ART ? "titleA" : "titleG"];
    $("lang").textContent = L == "ar" ? "EN" : "عربي";
    const nmEl = $("nm");
    nmEl.placeholder = T[L].phN;
    nmEl.lang = L;
    nmEl.dir = L == "ar" ? "rtl" : "ltr";
    $("nh").textContent = T[L].nHint;
    const before = nmEl.value,
      after0 = A.nameFilter(before, L), // اللغة المفروضة: عربي ← حروف عربية فقط، إنجليزي ← حروف لاتينية فقط
      after = after0.trim() ? after0 : "";
    if (after !== before) {
      nmEl.value = after;
      warn(T[L].wClr, false); // لا نحذف الاسم بصمت: نشرح السبب بلغة الصفحة الجديدة
    } else if (!before) warn("", false);
    if (ev) $("evn").textContent = L == "ar" ? ev.name_ar : ev.name_en;
    if (last) A.drawCard($("cv"), last, L);
  }
  $("lang").onclick = () => {
    L = L == "ar" ? "en" : "ar";
    ui();
  };
  $("nm").addEventListener("input", (e) => {
    const v = e.target.value,
      f = A.nameFilter(v, L);
    if (f !== v) {
      const removed = [...v].filter((ch) => A.nameFilter(ch, L) !== ch).join("");
      e.target.value = f.trim() ? f : "";
      explainRemoved(removed);
    } else warn("", false); // حرف مقبول: يختفي التنبيه السابق
  });
  const MAP = { closed: "eE", ended: "eD", bad: "eN", acode: "eA", rate: "eR", busy: "eB", quota: "eQ" };
  $("go").onclick = async () => {
    nm = A.clean.name($("nm").value);
    ph = A.clean.phone($("ph").value);
    em = A.clean.email($("em").value);
    const e = $("e1");
    e.textContent = "";
    if (!ev) return (e.textContent = T[L][ended ? "eD" : "eE"]);
    if (!A.okName(nm) || !A.nameLangOk(nm, L)) return (e.textContent = T[L].eN);
    if (!A.okPhone(ph)) return (e.textContent = T[L].eP);
    if (!A.okMail(em)) return (e.textContent = T[L].eM);
    if (ART && !$("ac").value.trim()) return (e.textContent = T[L].eA);
    $("go").disabled = true;
    const r = await A.api("send_code", {
      name: nm,
      phone: ph,
      email: em,
      lang: L,
      type: TYPE,
      acode: ART ? $("ac").value : "",
      src: SRC,
    });
    $("go").disabled = false;
    if (!r.ok) return (e.textContent = T[L][MAP[r.err] || "eX"] + (r.msg ? "  [" + r.msg + "]" : ""));
    $("sent").textContent = T[L].sent + em;
    $("s1").classList.add("hide");
    $("s2").classList.remove("hide");
  };
  $("vf").onclick = async () => {
    const e = $("e2");
    e.textContent = "";
    $("vf").disabled = true;
    const r = await A.api("verify", { email: em, code: $("code").value, type: TYPE });
    $("vf").disabled = false;
    if (!r.ok)
      return (e.textContent = T[L][r.err == "closed" ? "eE" : r.err == "ended" ? "eD" : r.err == "code" ? "eC" : "eX"]);
    last = r.card;
    await A.drawCard($("cv"), last, L);
    $("s2").classList.add("hide");
    $("s3").classList.remove("hide");
  };
  $("dl").onclick = () => A.download($("cv"), last);
  $("sh").onclick = () => A.share($("cv"), last, L);
  $("ml").onclick = async () => {
    $("ml").disabled = true;
    const r = await A.mailCard($("cv"), last);
    if (r.ok) {
      $("mm").textContent = T[L].mailed;
      $("ml").classList.add("hide");
    } else {
      $("ml").disabled = false;
      $("mm").textContent = "";
      $("e3").textContent = T[L][r.err == "quota" ? "eQ" : r.err == "busy" ? "eB" : "eX"];
    }
  };
  $("nw").onclick = () => {
    last = null;
    ["nm", "ph", "em", "code", "ac"].forEach((i) => $(i) && ($(i).value = ""));
    $("mm").textContent = "";
    $("e3").textContent = "";
    $("ml").classList.remove("hide");
    $("ml").disabled = false;
    $("s3").classList.add("hide");
    $("s1").classList.remove("hide");
  };
  (async () => {
    ui();
    if (/demo/.test(location.search)) {
      last = {
        name: ART ? "محمد أحمد العتيبي" : "سارة عبدالله الحربي",
        serial: ART ? 12 : 127,
        type: TYPE,
        ticket: "3f2b8c1e-5a7d-4c9e-9b1a-0d6e4f2a7c38",
        name_ar: "معرض بصمات فن 2026 – النسخة 19",
        name_en: "ArtMarks Exhibition 2026 – 19th Edition",
        event_date: "2026-12-01",
      };
      A.drawCard($("cv"), last, L);
      $("s1").classList.add("hide");
      $("s3").classList.remove("hide");
      return;
    }
    const r = await A.api("event");
    ev = r.ok ? r.ev : null;
    ended = !!(r.ok && r.ended);
    ui();
    if (!ev) $("e1").textContent = T[L][ended ? "eD" : "eE"];
  })();
})();
