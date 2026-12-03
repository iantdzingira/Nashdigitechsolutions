const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const mongoose = require("mongoose");
const rateLimit = require("express-rate-limit");
const helmet = require("helmet");
const { GoogleGenAI } = require("@google/genai");
const nodemailer = require("nodemailer");
require("dotenv").config();

/*
 * Environment variables (set in /opt/nash/deploy/hetzner/.env on the server):
 *   MONGODB_URI     MongoDB connection string
 *   ADMIN_KEY       Long random secret used by admin.html (admin API is disabled without it)
 *   GEMINI_API_KEY  Google Gemini key for the website chat assistant (/api/chat)
 * Optional:
 *   GEMINI_MODEL    defaults to gemini-3-flash-preview
 *   RESEND_API_KEY  Resend API key for notification emails (preferred; free tier)
 *   MAIL_FROM       sender, e.g. "Nash Digitech Website <notifications@yourdomain>" (domain verified in Resend)
 *   SMTP_HOST       alternative to Resend, e.g. smtppro.zoho.com (needs a paid Zoho plan)
 *   SMTP_PORT       465 (SSL, default) or 587 (STARTTLS)
 *   SMTP_USER       the Zoho mailbox that sends notifications
 *   SMTP_PASS       Zoho app-specific password for that mailbox
 *   NOTIFY_TO       where notifications go (defaults to SMTP_USER; comma-separate several)
 */

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3-flash-preview";

app.set("trust proxy", 1); // behind the Caddy reverse proxy; needed for correct client IPs and rate limiting
app.use(helmet());
app.use(
  cors({
    origin: [
      "https://nashdigitechsolutions.co.zw",
      "https://www.nashdigitechsolutions.co.zw",
      "https://iantdzingira.github.io",
      "http://localhost:5500",
      "http://127.0.0.1:5500",
    ],
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "x-admin-key"],
  }),
);
app.use(express.json({ limit: "20kb" }));

// ---------- Rate limiting ----------
const limiter = (windowMin, max) =>
  rateLimit({
    windowMs: windowMin * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many requests. Please try again later." },
  });

app.use("/api/", limiter(15, 150));
const writeLimiter = limiter(60, 10); // public form submissions
const chatLimiter = limiter(15, 40);
const adminLimiter = limiter(15, 60);

// ---------- Helpers ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isEmail = (v) => typeof v === "string" && v.length <= 200 && EMAIL_RE.test(v);
const bad = (res, message, code = 400) => res.status(code).json({ success: false, message });

function requireAdmin(req, res, next) {
  if (!ADMIN_KEY) return bad(res, "Admin API disabled: ADMIN_KEY is not configured on the server.", 503);
  const given = Buffer.from(String(req.get("x-admin-key") || ""));
  const expected = Buffer.from(ADMIN_KEY);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return bad(res, "Unauthorized", 401);
  }
  next();
}

// ---------- Database ----------
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/nash-digitech";

const Testimonial = mongoose.model(
  "Testimonial",
  new mongoose.Schema({
    name: { type: String, required: true, maxlength: 80 },
    position: { type: String, maxlength: 100 },
    country: { type: String, required: true, maxlength: 60 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    testimonial: { type: String, required: true, maxlength: 1000 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    email: { type: String, maxlength: 200 },
    consentToPublish: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  }),
);

const Contact = mongoose.model(
  "Contact",
  new mongoose.Schema({
    name: { type: String, required: true, maxlength: 100 },
    email: { type: String, required: true, maxlength: 200 },
    phone: { type: String, maxlength: 30 },
    service: { type: String, maxlength: 60 },
    budget: { type: String, maxlength: 30 },
    message: { type: String, required: true, maxlength: 4000 },
    platforms: [{ type: String, maxlength: 20 }],
    newsletterOptIn: { type: Boolean, default: false },
    privacyConsentAt: Date,
    status: { type: String, enum: ["new", "contacted", "in-progress", "completed"], default: "new" },
    createdAt: { type: Date, default: Date.now },
  }),
);

const Newsletter = mongoose.model(
  "Newsletter",
  new mongoose.Schema({
    email: { type: String, required: true, unique: true, lowercase: true, maxlength: 200 },
    subscribedAt: { type: Date, default: Date.now },
    active: { type: Boolean, default: true },
  }),
);

const dbReady = () => mongoose.connection.readyState === 1;
const requireDb = (req, res, next) => (dbReady() ? next() : bad(res, "Service temporarily unavailable", 503));

// ---------- Public routes ----------
app.get("/", (req, res) => {
  res.json({
    message: "Nash Digitech Backend API",
    status: "running",
    version: "2.0.0",
    mongodb: dbReady() ? "connected" : "disconnected",
    chat: process.env.GEMINI_API_KEY ? "enabled" : "disabled",
  });
});
app.get("/api", (req, res) => res.json({ success: true, status: "ok" }));

async function testimonialStats() {
  const [total, avg, countries] = await Promise.all([
    Testimonial.countDocuments({ status: "approved" }),
    Testimonial.aggregate([{ $match: { status: "approved" } }, { $group: { _id: null, avg: { $avg: "$rating" } } }]),
    Testimonial.distinct("country", { status: "approved" }),
  ]);
  return { total, averageRating: avg[0]?.avg?.toFixed(1) || "0.0", countriesCount: countries.length };
}

// Approved testimonials only, and never the reviewer's email.
app.get("/api/testimonials", requireDb, async (req, res) => {
  try {
    const testimonials = await Testimonial.find({ status: "approved" })
      .select("name position country rating testimonial createdAt")
      .sort({ createdAt: -1 })
      .limit(12)
      .lean();
    res.json({ success: true, testimonials, stats: await testimonialStats() });
  } catch (err) {
    console.error("GET testimonials:", err.message);
    bad(res, "Could not load testimonials", 500);
  }
});

app.get("/api/testimonials/stats", requireDb, async (req, res) => {
  try {
    const s = await testimonialStats();
    res.json({ success: true, ...s, happyClients: s.total });
  } catch (err) {
    bad(res, "Could not load stats", 500);
  }
});

// ---------- Email notifications (Resend API, or SMTP fallback) ----------
// Resend is used when RESEND_API_KEY is set; otherwise SMTP (e.g. a paid Zoho plan).
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const MAIL_FROM = process.env.MAIL_FROM || (SMTP_USER ? `Nash Digitech Website <${SMTP_USER}>` : "");
const NOTIFY_TO = process.env.NOTIFY_TO || SMTP_USER;
const smtp =
  !RESEND_API_KEY && SMTP_USER && process.env.SMTP_PASS
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST || "smtppro.zoho.com",
        port: SMTP_PORT,
        secure: SMTP_PORT === 465,
        auth: { user: SMTP_USER, pass: process.env.SMTP_PASS },
      })
    : null;
const mailer = (RESEND_API_KEY && MAIL_FROM && NOTIFY_TO) || smtp ? { via: RESEND_API_KEY ? "Resend" : "SMTP" } : null;

async function sendMail({ subject, text, html, replyTo }) {
  const to = NOTIFY_TO.split(",").map((s) => s.trim()).filter(Boolean);
  if (RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: MAIL_FROM,
        to,
        subject,
        text,
        html,
        ...(replyTo ? { reply_to: `${replyTo.name} <${replyTo.address}>` } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(`Resend ${res.status}: ${body.message || res.statusText}`);
    }
    return;
  }
  await smtp.sendMail({ from: MAIL_FROM, to, subject, text, html, ...(replyTo ? { replyTo } : {}) });
}

const escHtml = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const oneLine = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").slice(0, 120); // safe for subject lines

const SERVICE_LABELS = {
  "website-design": "Website design",
  "mobile-app": "Mobile app",
  "system-web": "Web-based system",
  "system-non-web": "Enterprise / desktop system",
  "creative-design": "Creative design",
  "digital-marketing": "Digital marketing & support",
  "ai-ml": "AI & machine learning",
  consulting: "Technology consulting",
  training: "Skills training",
};

function emailLayout(title, rows, bodyText, footer) {
  const tr = rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#526079;white-space:nowrap;vertical-align:top">${escHtml(k)}</td><td style="padding:6px 0;color:#0f172a">${v}</td></tr>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#f7f9fc;font-family:Segoe UI,Roboto,Arial,sans-serif">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#0f1b4d;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0;font-weight:700;font-size:16px">Nash Digitech Solutions · ${escHtml(title)}</div>
  <div style="background:#fff;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 12px 12px;padding:22px">
    <table style="border-collapse:collapse;font-size:14px;width:100%">${tr}</table>
    ${bodyText ? `<div style="margin-top:16px;padding:14px 16px;background:#f0f3f9;border-radius:8px;white-space:pre-wrap;font-size:14px;color:#0f172a">${escHtml(bodyText)}</div>` : ""}
    <p style="margin:20px 0 0;font-size:13px;color:#526079">${footer}</p>
  </div>
</div></body></html>`;
}

// Fire-and-forget: a mail failure must never break the visitor's submission.
function notify(message) {
  if (!mailer) return;
  sendMail(message)
    .then(() => console.log("📧 Notification sent:", message.subject))
    .catch((err) => console.error("📧 Notification failed:", err.message));
}

function notifyEnquiry(c) {
  const service = SERVICE_LABELS[c.service] || c.service || "General";
  const phoneDigits = String(c.phone || "").replace(/\D/g, "");
  const contactLinks = [
    `<a href="mailto:${escHtml(c.email)}">${escHtml(c.email)}</a>`,
    c.phone ? `<a href="tel:${escHtml(c.phone)}">${escHtml(c.phone)}</a>` : "",
    phoneDigits ? `<a href="https://wa.me/${phoneDigits}">WhatsApp</a>` : "",
  ].filter(Boolean).join(" · ");
  notify({
    replyTo: { name: oneLine(c.name), address: c.email },
    subject: `New enquiry: ${oneLine(service)} from ${oneLine(c.name)}`,
    text: [
      `New enquiry from the website`,
      ``,
      `Name: ${c.name}`,
      `Email: ${c.email}`,
      c.phone ? `Phone: ${c.phone}` : null,
      `Service: ${service}`,
      c.budget ? `Budget: ${c.budget}` : null,
      `Prefers: ${(c.platforms || []).join(", ") || "email"}`,
      c.newsletterOptIn ? `Newsletter: opted in` : null,
      ``,
      c.message,
      ``,
      `Reply to this email to answer ${c.name} directly. Manage enquiries: https://nashdigitechsolutions.co.zw/admin`,
    ].filter((l) => l !== null).join("\n"),
    html: emailLayout(
      "New enquiry",
      [
        ["Name", `<strong>${escHtml(c.name)}</strong>`],
        ["Contact", contactLinks],
        ["Service", escHtml(service)],
        ["Budget", escHtml(c.budget)],
        ["Prefers", escHtml((c.platforms || []).join(", ") || "email")],
        ["Newsletter", c.newsletterOptIn ? "Opted in" : ""],
      ],
      c.message,
      `Reply to this email to answer ${escHtml(c.name)} directly. <a href="https://nashdigitechsolutions.co.zw/admin">Open the admin dashboard</a>`,
    ),
  });
}

function notifyReview(t) {
  notify({
    subject: `New review to moderate: ${t.rating}★ from ${oneLine(t.name)}`,
    text: `${t.name} (${[t.position, t.country].filter(Boolean).join(", ")}) left a ${t.rating}-star review:\n\n${t.testimonial}\n\nPublish or reject it at https://nashdigitechsolutions.co.zw/admin`,
    html: emailLayout(
      "Review awaiting moderation",
      [
        ["Reviewer", `<strong>${escHtml(t.name)}</strong>`],
        ["Role / country", escHtml([t.position, t.country].filter(Boolean).join(" · "))],
        ["Rating", `<span style="color:#f5a623">${"★".repeat(t.rating)}</span><span style="color:#cbd5e1">${"★".repeat(5 - t.rating)}</span>`],
      ],
      t.testimonial,
      `It stays hidden until you publish it. <a href="https://nashdigitechsolutions.co.zw/admin">Moderate in the admin dashboard</a>`,
    ),
  });
}

app.post("/api/testimonials", writeLimiter, requireDb, async (req, res) => {
  const b = req.body || {};
  const doc = {
    name: str(b.name, 80),
    position: str(b.position, 100) || "Client",
    country: str(b.country, 60),
    rating: Number(b.rating),
    testimonial: str(b.testimonial, 1000),
    email: str(b.email, 200).toLowerCase(),
    consentToPublish: b.consent === true,
    status: "pending", // always moderated, never trust the client
  };
  if (!doc.name || !doc.country || doc.testimonial.length < 10) return bad(res, "Please complete all required fields.");
  if (!Number.isInteger(doc.rating) || doc.rating < 1 || doc.rating > 5) return bad(res, "Rating must be 1–5.");
  if (doc.email && !isEmail(doc.email)) return bad(res, "Invalid email address.");
  if (!doc.consentToPublish) return bad(res, "Consent to publish is required.");
  try {
    await Testimonial.create(doc);
    notifyReview(doc);
    res.status(201).json({ success: true, message: "Thank you! Your review will be published after moderation." });
  } catch (err) {
    console.error("POST testimonial:", err.message);
    bad(res, "Could not save your review.", 500);
  }
});

app.post("/api/contacts", writeLimiter, requireDb, async (req, res) => {
  const b = req.body || {};
  const allowedPlatforms = ["email", "whatsapp", "phone", "instagram", "facebook", "twitter", "youtube"];
  const doc = {
    name: str(b.name, 100),
    email: str(b.email, 200).toLowerCase(),
    phone: str(b.phone, 30),
    service: str(b.service, 60),
    budget: str(b.budget, 30),
    message: str(b.message, 4000),
    platforms: Array.isArray(b.platforms) ? b.platforms.filter((p) => allowedPlatforms.includes(p)).slice(0, 7) : [],
    newsletterOptIn: b.newsletterOptIn === true,
  };
  if (!doc.name || !isEmail(doc.email) || !doc.message) return bad(res, "Please complete all required fields.");
  if (b.privacyConsent !== true) return bad(res, "Privacy consent is required.");
  doc.privacyConsentAt = new Date();
  try {
    await Contact.create(doc);
    notifyEnquiry(doc);
    if (doc.newsletterOptIn) {
      await Newsletter.updateOne({ email: doc.email }, { $set: { active: true }, $setOnInsert: { subscribedAt: new Date() } }, { upsert: true });
    }
    res.status(201).json({ success: true, message: "Enquiry received." });
  } catch (err) {
    console.error("POST contact:", err.message);
    bad(res, "Could not send your message.", 500);
  }
});

app.post("/api/newsletter/subscribe", writeLimiter, requireDb, async (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase();
  if (!isEmail(email)) return bad(res, "Please provide a valid email address.");
  try {
    await Newsletter.updateOne({ email }, { $set: { active: true }, $setOnInsert: { subscribedAt: new Date() } }, { upsert: true });
    res.status(201).json({ success: true, message: "You're subscribed. Thank you!" });
  } catch (err) {
    console.error("Newsletter:", err.message);
    bad(res, "Could not subscribe right now.", 500);
  }
});

app.post("/api/newsletter/unsubscribe", writeLimiter, requireDb, async (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase();
  if (!isEmail(email)) return bad(res, "Please provide a valid email address.");
  await Newsletter.deleteOne({ email }).catch(() => {});
  // Same response whether or not the address existed (no enumeration).
  res.json({ success: true, message: "If that address was subscribed, it has been removed." });
});

// ---------- AI chat proxy (keeps the Gemini key off the browser) ----------
const SYSTEM_PROMPT = `You are the official AI assistant for Nash Digitech Solutions, a software, design and AI company in Victoria Falls, Zimbabwe (tagline: "From Code to Cognition: Your Complete Technology Partner").

Guidelines:
- Be concise, warm and professional. Answer only what was asked.
- Show empathy when a visitor describes a problem, then suggest a solution.
- Plain text only: no asterisks, no markdown bold. Use short lines and "- " for lists.
- Never use em dashes. Use commas, colons or full stops instead.
- Always refer to the company as "Nash Digitech Solutions".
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
Contact: phone/WhatsApp +263 78 718 2780, email nashdigitechsolutions@gmail.com, website https://nashdigitechsolutions.co.zw`;

const genai = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

app.post("/api/chat", chatLimiter, async (req, res) => {
  if (!genai) return bad(res, "Chat is not configured.", 503);
  const message = str(req.body?.message, 1000);
  if (!message) return bad(res, "Message is required.");
  const history = (Array.isArray(req.body?.history) ? req.body.history : [])
    .slice(-10)
    .map((h) => ({ role: h?.role === "user" ? "user" : "model", parts: [{ text: str(h?.text, 2000) }] }))
    .filter((h) => h.parts[0].text);
  try {
    const result = await genai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [...history, { role: "user", parts: [{ text: message }] }],
      config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: 800 },
    });
    // Chats are not stored on the server.
    res.json({ success: true, reply: result.text || "" });
  } catch (err) {
    console.error("Chat:", err.message);
    bad(res, "The assistant is unavailable right now.", 502);
  }
});

// ---------- Admin routes (require x-admin-key) ----------
const admin = express.Router();
admin.use(adminLimiter, requireAdmin, requireDb);

admin.get("/verify", (req, res) => res.json({ success: true }));

// Sends a test notification and reports the SMTP result (admin only).
admin.post("/notify-test", async (req, res) => {
  if (!mailer) return bad(res, "Email notifications are not configured (set RESEND_API_KEY, or SMTP_USER and SMTP_PASS).", 503);
  try {
    await sendMail({
      subject: "Test notification from your website",
      text: "Email notifications are working. You'll get an email like this for every new enquiry and review.",
      html: emailLayout("Test notification", [["Status", "<strong style=\"color:#0f9d6e\">Working</strong>"]], "", "You'll get an email like this for every new enquiry and review."),
    });
    res.json({ success: true, message: `Test email sent to ${NOTIFY_TO} via ${mailer.via}` });
  } catch (err) {
    bad(res, `${mailer.via} error: ` + err.message, 502);
  }
});

admin.get("/testimonials/all", async (req, res) => {
  const testimonials = await Testimonial.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, testimonials });
});

admin.patch("/testimonials/:id/status", async (req, res) => {
  const { status } = req.body || {};
  if (!["pending", "approved", "rejected"].includes(status)) return bad(res, "Invalid status");
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
  const t = await Testimonial.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!t) return bad(res, "Testimonial not found", 404);
  res.json({ success: true, message: "Status updated", testimonial: t });
});

admin.delete("/testimonials/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
  await Testimonial.findByIdAndDelete(req.params.id);
  res.json({ success: true, message: "Testimonial deleted" });
});

admin.get("/contacts/all", async (req, res) => {
  const contacts = await Contact.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, contacts });
});

admin.patch("/contacts/:id/status", async (req, res) => {
  const { status } = req.body || {};
  if (!["new", "contacted", "in-progress", "completed"].includes(status)) return bad(res, "Invalid status");
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
  const c = await Contact.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!c) return bad(res, "Contact not found", 404);
  res.json({ success: true, contact: c });
});

// Right to erasure: delete an enquiry.
admin.delete("/contacts/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
  await Contact.findByIdAndDelete(req.params.id);
  res.json({ success: true, message: "Contact deleted" });
});

// Data subject requests: export or erase everything held for an email address.
admin.get("/data-subject", async (req, res) => {
  const email = str(req.query.email, 200).toLowerCase();
  if (!isEmail(email)) return bad(res, "Valid email required");
  const [contacts, testimonials, newsletter] = await Promise.all([
    Contact.find({ email }).lean(),
    Testimonial.find({ email }).lean(),
    Newsletter.find({ email }).lean(),
  ]);
  res.json({ success: true, email, contacts, testimonials, newsletter });
});

admin.delete("/data-subject", async (req, res) => {
  const email = str(req.query.email, 200).toLowerCase();
  if (!isEmail(email)) return bad(res, "Valid email required");
  const [c, t, n] = await Promise.all([
    Contact.deleteMany({ email }),
    Testimonial.deleteMany({ email }),
    Newsletter.deleteMany({ email }),
  ]);
  res.json({ success: true, deleted: { contacts: c.deletedCount, testimonials: t.deletedCount, newsletter: n.deletedCount } });
});

app.use("/api/admin", admin);

// ---------- Errors ----------
app.use((req, res) => bad(res, "Not found", 404));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("Unhandled:", err.message);
  bad(res, err.type === "entity.too.large" ? "Request too large" : "Server error", err.status || 500);
});

process.on("unhandledRejection", (reason) => console.error("Unhandled rejection:", reason));

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log("✅ Connected to MongoDB");
  } catch (err) {
    console.error("❌ MongoDB connection error:", err.message);
  }
  if (!ADMIN_KEY) console.warn("⚠️ ADMIN_KEY not set: admin API disabled");
  if (!genai) console.warn("⚠️ GEMINI_API_KEY not set: /api/chat disabled");
  console.log(mailer ? `📧 Email notifications on via ${mailer.via} (to ${NOTIFY_TO})` : "📧 Email notifications off (no RESEND_API_KEY or SMTP settings)");
  app.listen(PORT, "0.0.0.0", () => console.log(`🚀 Server running on port ${PORT}`));
}

start();
