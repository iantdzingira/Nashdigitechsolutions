/* ==========================================================================
   Nash Digitech Solutions — site script (no dependencies)
   ========================================================================== */

const API_BASE_URL = "https://nashdigitechsolutions-backend.onrender.com/api";
const WHATSAPP_NUMBER = "263787182780";
const CONTACT_EMAIL = "nashdigitechsolutions@gmail.com";

/* Estimator pricing — edit these to change what visitors see. */
const ESTIMATOR = {
  types: [
    { id: "website-design", label: "Website", icon: "fa-laptop-code", base: 250, note: "Business site" },
    { id: "system-web", label: "Web system", icon: "fa-network-wired", base: 700, note: "Store, portal, LMS" },
    { id: "mobile-app", label: "Mobile app", icon: "fa-mobile-screen", base: 500, note: "iOS / Android" },
    { id: "system-non-web", label: "Enterprise", icon: "fa-server", base: 1000, note: "ERP, CRM, desktop" },
    { id: "creative-design", label: "Branding", icon: "fa-palette", base: 75, note: "Logo & identity" },
    { id: "ai-ml", label: "AI solution", icon: "fa-robot", base: 400, note: "Chatbot, automation" },
  ],
  scales: [
    { id: "starter", label: "Starter", note: "Essentials, quick launch", factor: 1 },
    { id: "business", label: "Business", note: "More pages & features", factor: 1.8 },
    { id: "advanced", label: "Advanced", note: "Custom & integrated", factor: 3 },
  ],
  addons: [
    { id: "cms", label: "Content management", price: 100 },
    { id: "payments", label: "Online payments", price: 150 },
    { id: "ecommerce", label: "Product catalogue / shop", price: 250 },
    { id: "chatbot", label: "AI chatbot", price: 200 },
    { id: "seo", label: "SEO & analytics setup", price: 80 },
    { id: "multilingual", label: "Multiple languages", price: 120 },
    { id: "branding", label: "Logo & brand kit", price: 75 },
    { id: "support", label: "Ongoing support & marketing", monthly: 100 },
  ],
  spread: 1.3, // upper bound of the range = total × spread
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const storage = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const isValidEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");

function fetchWithTimeout(url, opts = {}, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("aria-") || k.startsWith("data-") || k === "role") node.setAttribute(k, v);
    else node[k] = v;
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

/* Font Awesome is decorative: load it without blocking first paint. */
function loadIcons() {
  if ($('link[data-fa]')) return;
  const link = el("link", {
    rel: "stylesheet",
    href: "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css",
    crossOrigin: "anonymous",
    referrerPolicy: "no-referrer",
  });
  link.setAttribute("data-fa", "");
  document.head.append(link);
}

/* ---------------- Shared (all pages) ---------------- */

function initTheme() {
  const btn = $("#themeToggle");
  if (!btn) return;
  const sync = () => btn.setAttribute("aria-pressed", String(document.documentElement.dataset.theme === "dark"));
  sync();
  btn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    storage.set("nash_theme", next);
    sync();
  });
}

function initHeader() {
  const header = $("#header");
  const progress = $("#scrollProgress");
  const toTop = $("#backToTop");
  let ticking = false;

  const update = () => {
    const y = window.scrollY;
    header?.classList.toggle("scrolled", y > 24);
    toTop?.classList.toggle("show", y > 600);
    if (progress) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    }
    ticking = false;
  };
  window.addEventListener("scroll", () => {
    if (!ticking) { requestAnimationFrame(update); ticking = true; }
  }, { passive: true });
  update();

  toTop?.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

  // Active link highlighting
  const links = $$(".nav-menu a[href^='#']");
  const sections = links.map((a) => $(a.getAttribute("href"))).filter(Boolean);
  if (sections.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        links.forEach((a) => {
          const on = a.getAttribute("href") === "#" + e.target.id;
          a.classList.toggle("active", on);
          if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
        });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((s) => io.observe(s));
  }
}

function initDrawer() {
  const drawer = $("#drawer");
  const openBtn = $("#menuOpen");
  const closeBtn = $("#menuClose");
  const backdrop = $("#drawerBackdrop");
  if (!drawer || !openBtn) return;

  const open = () => {
    drawer.classList.add("open");
    openBtn.setAttribute("aria-expanded", "true");
    document.body.style.overflow = "hidden";
    closeBtn?.focus();
  };
  const close = () => {
    if (!drawer.classList.contains("open")) return;
    drawer.classList.remove("open");
    openBtn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
    openBtn.focus();
  };
  openBtn.addEventListener("click", open);
  closeBtn?.addEventListener("click", close);
  backdrop?.addEventListener("click", close);
  $$("a", drawer).forEach((a) => a.addEventListener("click", close));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
}

function initReveal() {
  const items = $$(".reveal");
  if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    items.forEach((i) => i.classList.add("in"));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    });
  }, { rootMargin: "0px 0px -60px 0px", threshold: 0.08 });
  items.forEach((i) => io.observe(i));
}

function initConsent() {
  const box = $("#consent");
  if (!box) return;
  const show = () => { box.hidden = false; requestAnimationFrame(() => box.classList.add("show")); };
  const hide = () => { box.classList.remove("show"); setTimeout(() => { box.hidden = true; }, 400); };

  if (!storage.get("nash_consent")) setTimeout(show, 1200);
  $$("[data-consent]", box).forEach((b) =>
    b.addEventListener("click", () => {
      storage.set("nash_consent", JSON.stringify({ choice: b.dataset.consent, at: new Date().toISOString() }));
      hide();
    }),
  );
  $("#privacySettings")?.addEventListener("click", show);
}

function initYear() {
  $$("[data-year]").forEach((n) => (n.textContent = new Date().getFullYear()));
}

/* ---------------- Home page ---------------- */

function initServiceFilter() {
  const buttons = $$(".filter-btn");
  const cards = $$(".service-card");
  buttons.forEach((btn) =>
    btn.addEventListener("click", () => {
      const f = btn.dataset.filter;
      buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      cards.forEach((c) => {
        const cats = c.dataset.category.split(" ");
        c.hidden = !(f === "all" || cats.includes(f));
        if (!c.hidden) c.classList.add("in");
      });
    }),
  );

  // "Enquire" buttons pre-select the service in the contact form.
  $$("[data-service]").forEach((a) =>
    a.addEventListener("click", () => {
      const sel = $("#service");
      if (sel) sel.value = a.dataset.service;
    }),
  );
}

function initEstimator() {
  const form = $("#estimator");
  if (!form) return;

  const choice = (type, name, value, title, note, icon, checked, extra) => {
    const input = el("input", { type, name, value, checked });
    const strong = el("strong", {}, icon ? el("i", { class: `fas ${icon}`, "aria-hidden": "true" }) : null, title);
    return el("label", { class: "choice" }, input, strong, note ? el("small", { text: note }) : null, extra || null);
  };

  ESTIMATOR.types.forEach((t, i) =>
    $("#estType").append(choice("radio", "type", t.id, t.label, `${t.note} · from ${money(t.base)}`, t.icon, i === 0)),
  );
  ESTIMATOR.scales.forEach((s, i) =>
    $("#estScale").append(choice("radio", "scale", s.id, s.label, s.note, null, i === 0)),
  );
  ESTIMATOR.addons.forEach((a) =>
    $("#estAddons").append(
      choice("checkbox", "addon", a.id, a.label, null, null, false,
        el("span", { class: "addon-price", text: a.monthly ? `+${money(a.monthly)}/mo` : `+${money(a.price)}` })),
    ),
  );

  let current = null;
  const calc = () => {
    const data = new FormData(form);
    const type = ESTIMATOR.types.find((t) => t.id === data.get("type"));
    const scale = ESTIMATOR.scales.find((s) => s.id === data.get("scale"));
    const addons = ESTIMATOR.addons.filter((a) => data.getAll("addon").includes(a.id));
    const base = type.base * scale.factor;
    const oneOff = base + addons.reduce((s, a) => s + (a.price || 0), 0);
    const monthly = addons.reduce((s, a) => s + (a.monthly || 0), 0);
    const low = Math.round(oneOff / 10) * 10;
    const high = Math.round((oneOff * ESTIMATOR.spread) / 10) * 10;

    $("#estTotal").textContent = `${money(low)} – ${money(high)}`;
    $("#estMonthly").textContent = monthly ? `+ ${money(monthly)}/month ongoing` : "";
    const summary = $("#estSummary");
    summary.replaceChildren(
      el("li", {}, el("span", { text: `${type.label} (${scale.label})` }), el("span", { text: money(base) })),
      ...addons.map((a) =>
        el("li", {}, el("span", { text: a.label }), el("span", { text: a.monthly ? `${money(a.monthly)}/mo` : money(a.price) })),
      ),
    );
    current = { type, scale, addons, low, high, monthly };
  };
  form.addEventListener("change", calc);
  calc();

  $("#estRequest").addEventListener("click", () => {
    if (!current) return;
    const { type, scale, addons, low, high, monthly } = current;
    $("#service").value = type.id;
    const msg = $("#message");
    const lines = [
      `I used the estimator: ${type.label} (${scale.label})`,
      addons.length ? `Extras: ${addons.map((a) => a.label).join(", ")}` : null,
      `Estimate shown: ${money(low)} – ${money(high)}${monthly ? ` + ${money(monthly)}/month` : ""}`,
      "",
      "About my project: ",
    ].filter((l) => l !== null);
    if (!msg.value.trim()) msg.value = lines.join("\n");
    $("#contact").scrollIntoView({ behavior: "smooth" });
    setTimeout(() => $("#name").focus({ preventScroll: true }), 600);
  });
}

function initOpenStatus() {
  const out = $("#openStatus");
  if (!out) return;
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Harare", weekday: "short", hour: "numeric", minute: "numeric", hour12: false })
        .formatToParts(new Date()).map((p) => [p.type, p.value]),
    );
    const mins = Number(parts.hour) * 60 + Number(parts.minute);
    const day = parts.weekday;
    const open =
      (["Mon", "Tue", "Wed", "Thu", "Fri"].includes(day) && mins >= 480 && mins < 1080) ||
      (day === "Sat" && mins >= 540 && mins < 780);
    out.innerHTML = "";
    out.append(
      el("span", { text: open ? "● Open now" : "● Closed now", style: `color: var(${open ? "--success" : "--muted"}); font-weight: 600` }),
      open ? " — we typically reply within a few hours." : " — leave a message and we'll reply next business day.",
    );
  } catch { /* Intl not available */ }
}

/* ---------------- Testimonials ---------------- */

function stars(rating) {
  const wrap = el("div", { class: "stars", role: "img", "aria-label": `${rating} out of 5 stars` });
  for (let i = 1; i <= 5; i++) wrap.append(el("i", { class: `${i <= rating ? "fas" : "far"} fa-star`, "aria-hidden": "true" }));
  return wrap;
}

let sliderTimer = null;
function renderTestimonials(list) {
  const slider = $("#testimonialSlider");
  const dots = $("#testimonialDots");
  const controls = $("#testimonialControls");
  if (!slider) return;
  clearInterval(sliderTimer);

  if (!list.length) {
    slider.replaceChildren(el("p", { class: "empty-state", text: "Worked with us? Be the first to leave a review." }));
    controls.hidden = true;
    return;
  }

  const slides = list.map((t, i) => {
    const rating = Math.max(1, Math.min(5, Number(t.rating) || 5));
    const name = String(t.name || "Client");
    const meta = [t.position, t.country].filter(Boolean).join(" · ");
    return el("figure", { class: `testimonial-slide${i === 0 ? " active" : ""}`, role: "group", "aria-roledescription": "slide", "aria-label": `${i + 1} of ${list.length}` },
      stars(rating),
      el("blockquote", { text: `“${t.testimonial}”` }),
      el("figcaption", { class: "author" },
        el("span", { class: "avatar", "aria-hidden": "true", text: name.charAt(0).toUpperCase() }),
        el("span", {}, el("strong", { text: name }), el("span", { text: meta })),
      ),
    );
  });
  slider.replaceChildren(...slides);

  const dotBtns = list.map((_, i) =>
    el("button", { type: "button", "aria-label": `Show review ${i + 1}`, "aria-current": String(i === 0) }),
  );
  dots.replaceChildren(...dotBtns);
  controls.hidden = list.length < 2;

  let idx = 0;
  const show = (n) => {
    idx = (n + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle("active", i === idx));
    dotBtns.forEach((d, i) => d.setAttribute("aria-current", String(i === idx)));
  };
  dotBtns.forEach((d, i) => d.addEventListener("click", () => { show(i); restart(); }));
  $("#tPrev").onclick = () => { show(idx - 1); restart(); };
  $("#tNext").onclick = () => { show(idx + 1); restart(); };

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const restart = () => {
    clearInterval(sliderTimer);
    if (!reduce && slides.length > 1) sliderTimer = setInterval(() => show(idx + 1), 7000);
  };
  const wrap = slider.parentElement;
  wrap.addEventListener("mouseenter", () => clearInterval(sliderTimer));
  wrap.addEventListener("mouseleave", restart);
  wrap.addEventListener("focusin", () => clearInterval(sliderTimer));
  restart();
}

async function loadTestimonials() {
  if (!$("#testimonialSlider")) return;
  const statEl = $("#happyClients");
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/testimonials`, {}, 25000);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    if (!data.success) throw new Error("bad response");
    renderTestimonials(Array.isArray(data.testimonials) ? data.testimonials : []);
    if (statEl) statEl.textContent = String(data.stats?.total ?? data.testimonials.length);
  } catch (err) {
    console.warn("Reviews unavailable:", err);
    $("#testimonialSlider").replaceChildren(
      el("p", { class: "empty-state", text: "Reviews are temporarily unavailable. Please check back shortly." }),
    );
    statEl?.closest("div")?.remove();
  }
}

function initReviewDialog() {
  const dialog = $("#reviewDialog");
  const form = $("#reviewForm");
  const status = $("#reviewStatus");
  if (!dialog || !form) return;

  $("#openReview")?.addEventListener("click", () => {
    status.className = "form-status";
    dialog.showModal();
  });
  $("[data-close]", dialog).addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const say = (msg, type) => { status.textContent = msg; status.className = `form-status show ${type}`; };

    if (!form.checkValidity() || !fd.get("rating")) {
      if (!fd.get("rating")) return say("Please choose a star rating.", "error");
      form.reportValidity();
      return;
    }
    const email = String(fd.get("email") || "").trim();
    if (email && !isValidEmail(email)) return say("Please enter a valid email address or leave it blank.", "error");

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = "Submitting…";
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/testimonials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(fd.get("name")).trim(),
          position: String(fd.get("position") || "").trim(),
          country: String(fd.get("country")).trim(),
          rating: Number(fd.get("rating")),
          testimonial: String(fd.get("testimonial")).trim(),
          email,
          consent: true,
        }),
      }, 25000);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Submission failed");
      form.reset();
      say("Thank you! Your review has been received and will appear once it has been checked.", "success");
    } catch (err) {
      say(`Sorry, we couldn't submit your review right now (${err.message}). Please try again later.`, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Submit review";
    }
  });
}

/* ---------------- Contact & newsletter ---------------- */

function initContactForm() {
  const form = $("#contactForm");
  const status = $("#formStatus");
  if (!form) return;

  const say = (msg, type, actions = []) => {
    status.replaceChildren(el("span", { text: msg }), ...actions);
    status.className = `form-status show ${type}`;
    status.focus({ preventScroll: true });
    status.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const setInvalid = (input, bad) => input.setAttribute("aria-invalid", String(bad));
  $$("input, select, textarea", form).forEach((i) => i.addEventListener("input", () => setInvalid(i, false)));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (fd.get("website")) { form.reset(); return say("Thank you! Your message has been sent.", "success"); } // bot honeypot

    const data = {
      name: String(fd.get("name") || "").trim(),
      email: String(fd.get("email") || "").trim(),
      phone: String(fd.get("phone") || "").trim(),
      service: String(fd.get("service") || ""),
      budget: String(fd.get("budget") || ""),
      message: String(fd.get("message") || "").trim(),
      platforms: fd.getAll("platforms").map(String),
      newsletterOptIn: fd.get("newsletterOptIn") === "on",
      privacyConsent: fd.get("privacyConsent") === "on",
    };

    const errors = [];
    if (!data.name) errors.push(["name", "your name"]);
    if (!isValidEmail(data.email)) errors.push(["email", "a valid email"]);
    if (!data.service) errors.push(["service", "a service"]);
    if (data.message.length < 10) errors.push(["message", "a few details about your project"]);
    errors.forEach(([id]) => setInvalid($("#" + id), true));
    if (errors.length) {
      $("#" + errors[0][0]).focus();
      return say(`Please add ${errors.map((x) => x[1]).join(", ")}.`, "error");
    }
    if (!data.privacyConsent) return say("Please agree to the Privacy Policy so we can respond to your enquiry.", "error");
    if (!data.platforms.length) data.platforms = ["email"];

    const serviceLabel = $("#service").selectedOptions[0]?.textContent.trim() || data.service;
    const waText = `Hello Nash Digitech! I'm ${data.name}. I'm interested in: ${serviceLabel}.\n\n${data.message}`;
    const waBtn = () => el("a", {
      class: "btn btn-whatsapp btn-sm",
      href: `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(waText)}`,
      target: "_blank", rel: "noopener noreferrer",
    }, el("i", { class: "fab fa-whatsapp", "aria-hidden": "true" }), " Continue on WhatsApp");

    const btn = $("#contactSubmit");
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Sending…";
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }, 30000);
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.success) throw new Error(out.message || `Server error ${res.status}`);
      form.reset();
      say(
        `Thanks ${data.name.split(" ")[0]}! We've received your enquiry and will contact you via ${data.platforms.join(", ")} within one business day.`,
        "success",
        data.platforms.includes("whatsapp") ? [el("br"), waBtn()] : [],
      );
    } catch (err) {
      console.error("Contact form:", err);
      const mail = el("a", {
        class: "btn btn-ghost btn-sm",
        href: `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Project enquiry from " + data.name)}&body=${encodeURIComponent(waText)}`,
      }, "Send by email");
      say("We couldn't send your message right now. Your details are still in the form — please try again, or reach us directly:", "error", [el("br"), waBtn(), " ", mail]);
    } finally {
      btn.disabled = false;
      btn.innerHTML = original;
    }
  });
}

function initNewsletter() {
  const form = $("#newsletterForm");
  const msg = $("#newsletterMessage");
  if (!form) return;
  const say = (t, type) => { msg.textContent = t; msg.className = `form-status show ${type}`; };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#newsletterEmail").value.trim();
    if (!isValidEmail(email)) return say("Please enter a valid email address.", "error");
    const btn = form.querySelector("button");
    btn.disabled = true;
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/newsletter/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      }, 25000);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message);
      form.reset();
      say(data.message || "You're subscribed — thank you!", "success");
    } catch {
      say("Subscription failed. Please try again shortly.", "error");
    } finally {
      btn.disabled = false;
    }
  });
}

/* ---------------- Contact menu + AI chat ---------------- */

const SYSTEM_PROMPT = `You are the official AI assistant for Nash Digitech Solutions, a software, design and AI company in Victoria Falls, Zimbabwe (tagline: "From Code to Cognition: Your Complete Technology Partner").

Guidelines:
- Be concise, warm and professional. Answer only what was asked.
- Show empathy when a visitor describes a problem, then suggest a solution.
- Plain text only: no asterisks, no markdown bold. Use short lines and "- " for lists.
- Prices are starting points, not quotes. Encourage a free consultation for exact pricing.
- Never invent facts. If unsure, suggest contacting the team.
- Never ask for passwords, ID numbers or payment card details.

Services and starting prices:
- Professional website design (up to 15 pages, CMS, responsive): from $250
- Mobile apps for iOS and Android (Swift, Kotlin, React Native, Flutter): from $500
- Web-based systems (e-commerce, LMS, payments, dashboards): from $700
- Enterprise/desktop systems (ERP, CRM, inventory): from $1,000
- Creative design (logos, brand identity, UI/UX): from $75
- Digital marketing and support: from $100/month
- AI and machine learning solutions, technology consulting and skills training: priced per project

Process: Discover (free consultation, written scope) -> Design -> Build in milestones -> Launch with 30-day warranty and optional support. A 50% deposit starts work. Typical timelines: websites 2-4 weeks; apps and systems 6-12 weeks.

Featured projects: BNB-Hunt (accommodation discovery platform), a Legal Document Management System, SchoolSys (school management system).
Tech: JavaScript, React, React Native, Node.js, Swift, C#/.NET, PHP, MongoDB, SQL Server, SQLite.
Founder & CEO: Ian Tinashe Dzingira, software engineer.
Hours (CAT): Mon-Fri 8:00-18:00, Sat 9:00-13:00, emergency support 24/7.
Contact: phone/WhatsApp +263 78 718 2780, email ${CONTACT_EMAIL}, website https://nashdigitechsolutions.co.zw`;

function initAssistant() {
  const fab = $("#fabToggle");
  const menu = $("#fabMenu");
  const panel = $("#chatPanel");
  if (!fab || !menu || !panel) return;

  const messages = $("#chatMessages");
  const form = $("#chatForm");
  const input = $("#chatInput");
  const quick = $("#quickReplies");
  const history = [];
  let clientChat = null;
  let busy = false;

  const setMenu = (open) => {
    menu.classList.toggle("open", open);
    fab.setAttribute("aria-expanded", String(open));
    if (open) { $(".badge", fab)?.remove(); $("button, a", menu)?.focus(); }
  };
  fab.addEventListener("click", (e) => { e.stopPropagation(); setMenu(!menu.classList.contains("open")); });
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) setMenu(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (menu.classList.contains("open")) { setMenu(false); fab.focus(); }
    if (panel.classList.contains("open")) closeChat();
  });

  const addMsg = (who, text) => {
    const m = el("div", { class: `msg ${who}`, text });
    messages.append(m);
    messages.scrollTop = messages.scrollHeight;
    return m;
  };

  const openChat = () => {
    setMenu(false);
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    $(".fab-stack").style.visibility = "hidden";
    if (!messages.children.length) {
      addMsg("bot", "Hi! 👋 I'm Nash, the Nash Digitech assistant. I can tell you about our websites, apps, systems and pricing. What are you looking to build?");
    }
    fetch(`${API_BASE_URL.replace(/\/api$/, "")}/`, { mode: "cors" }).catch(() => {}); // wake the server
    setTimeout(() => input.focus(), 250);
  };
  const closeChat = () => {
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    $(".fab-stack").style.visibility = "";
    fab.focus();
  };
  $("#openChat").addEventListener("click", openChat);
  $("#chatClose").addEventListener("click", closeChat);

  const clean = (t) => String(t || "").replace(/\*\*/g, "").replace(/^\s*\*\s+/gm, "- ").trim();

  async function askBackend(message) {
    const res = await fetchWithTimeout(`${API_BASE_URL}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history: history.slice(-10) }),
    }, 20000);
    if (!res.ok) throw new Error(`backend ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.reply) throw new Error("no reply");
    return data.reply;
  }

  // Temporary fallback while the backend chat endpoint is rolling out.
  // Remove secureKey.js and this function once GEMINI_API_KEY is set on the server.
  async function askClient(message) {
    if (!clientChat) {
      const [{ GoogleGenAI }, { CONFIG }] = await Promise.all([
        import("https://esm.sh/@google/genai@1.44.0"),
        import("./secureKey.js"),
      ]);
      const ai = new GoogleGenAI({ apiKey: CONFIG.GEMINI_API_KEY });
      clientChat = ai.chats.create({
        model: "gemini-3-flash-preview",
        config: { systemInstruction: SYSTEM_PROMPT },
        history: history.map((h) => ({ role: h.role === "user" ? "user" : "model", parts: [{ text: h.text }] })),
      });
    }
    const r = await clientChat.sendMessage({ message });
    return r.text;
  }

  async function send(text) {
    const message = text.trim().slice(0, 1000);
    if (!message || busy) return;
    busy = true;
    quick.hidden = true;
    addMsg("user", message);
    input.value = "";
    const typing = el("div", { class: "msg bot", "aria-label": "Assistant is typing" },
      el("span", { class: "typing" }, el("span"), el("span"), el("span")));
    messages.append(typing);
    messages.scrollTop = messages.scrollHeight;

    let reply;
    try {
      reply = await askBackend(message);
    } catch (e1) {
      try { reply = await askClient(message); }
      catch (e2) { console.warn("Chat unavailable:", e1, e2); }
    }
    typing.remove();
    if (reply) {
      reply = clean(reply);
      history.push({ role: "user", text: message }, { role: "assistant", text: reply });
      addMsg("bot", reply);
    } else {
      addMsg("bot", "Sorry, I'm having trouble connecting right now. You can reach the team on WhatsApp at +263 78 718 2780 or by email at " + CONTACT_EMAIL + ".");
    }
    busy = false;
    input.focus();
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  $$("button", quick).forEach((b) => b.addEventListener("click", () => send(b.textContent)));
}

/* ---------------- Boot ---------------- */

function boot() {
  loadIcons();
  initTheme();
  initHeader();
  initDrawer();
  initReveal();
  initConsent();
  initYear();
  initServiceFilter();
  initEstimator();
  initOpenStatus();
  initReviewDialog();
  initContactForm();
  initNewsletter();
  initAssistant();
  loadTestimonials();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
