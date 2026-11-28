/* Nash Digitech Solutions admin dashboard.
   Auth is enforced by the server: the key is sent as `x-admin-key` and must
   match ADMIN_KEY on the API server. */

const API = "https://api.nashdigitechsolutions.co.zw/api/admin";
const SESSION_MS = 8 * 60 * 60 * 1000;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDate = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

let contacts = [];
let reviews = [];
let dsrResult = null;

/* ---------- session ---------- */
const store = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
  del: (k) => { try { sessionStorage.removeItem(k); } catch {} },
};
function key() {
  const k = store.get("nash_admin_key");
  const at = Number(store.get("login_time") || 0);
  if (!k || Date.now() - at > SESSION_MS) return null;
  return k;
}

async function api(path, opts = {}) {
  const k = key();
  if (!k) { logout(); throw new Error("Session expired"); }
  const res = await fetch(API + path, {
    ...opts,
    headers: { "Content-Type": "application/json", "x-admin-key": k, ...(opts.headers || {}) },
  });
  if (res.status === 401) { logout("Invalid or expired admin key."); throw new Error("Unauthorized"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "HTTP " + res.status);
  return data;
}

function toast(msg, type = "success") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show " + type;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.classList.remove("show"); t.hidden = true; }, 3500);
}

function showDash(on) {
  $("#loginView").hidden = on;
  $("#dashView").hidden = !on;
  $("#refreshBtn").hidden = !on;
  $("#logoutBtn").hidden = !on;
  if (!on) setTimeout(() => $("#adminKey").focus(), 50);
}

function logout(reason) {
  store.del("nash_admin_key");
  store.del("login_time");
  contacts = [];
  reviews = [];
  $("#contactRows").innerHTML = "";
  $("#reviewRows").innerHTML = "";
  showDash(false);
  if (reason) {
    const e = $("#loginError");
    e.textContent = reason;
    e.className = "form-status show error";
  }
}

/* ---------- login ---------- */
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const k = $("#adminKey").value.trim();
  const err = $("#loginError");
  const btn = $("#loginButton");
  if (!k) return;
  btn.disabled = true;
  btn.textContent = "Checking… (the server may take a moment)";
  err.className = "form-status";
  try {
    const res = await fetch(API + "/verify", { headers: { "x-admin-key": k } });
    if (res.status === 401) throw new Error("Invalid admin key.");
    if (res.status === 503) throw new Error("Admin API is not configured on the server.");
    if (!res.ok) throw new Error("Server error (" + res.status + ").");
    store.set("nash_admin_key", k);
    store.set("login_time", String(Date.now()));
    $("#adminKey").value = "";
    showDash(true);
    load();
  } catch (ex) {
    err.textContent = ex.message === "Failed to fetch" ? "Server unreachable. Try again shortly." : ex.message;
    err.className = "form-status show error";
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign in";
  }
});

/* ---------- data ---------- */
async function load() {
  const btn = $("#refreshBtn");
  btn.disabled = true;
  try {
    const [t, c] = await Promise.all([api("/testimonials/all"), api("/contacts/all")]);
    reviews = t.testimonials || [];
    contacts = c.contacts || [];
    renderStats();
    renderContacts();
    renderReviews();
    $("#lastSync").textContent = "Last updated " + fmtDate(new Date());
  } catch (ex) {
    if (ex.message !== "Unauthorized") toast(ex.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function renderStats() {
  const approved = reviews.filter((r) => r.status === "approved");
  const pending = reviews.filter((r) => r.status === "pending").length;
  const avg = approved.length ? approved.reduce((s, r) => s + Number(r.rating || 0), 0) / approved.length : 0;
  const set = (k, v) => ($(`[data-stat="${k}"]`).textContent = v);
  set("contacts", contacts.length);
  set("newContacts", contacts.filter((c) => (c.status || "new") === "new").length);
  set("pending", pending);
  set("approved", approved.length);
  set("rating", avg.toFixed(1));
  const badge = $("#pendingBadge");
  badge.hidden = !pending;
  badge.textContent = pending;
}

const STATUSES = ["new", "contacted", "in-progress", "completed"];

function filteredContacts() {
  const q = $("#contactSearch").value.trim().toLowerCase();
  const st = $("#contactFilter").value;
  return contacts.filter((c) => {
    if (st && (c.status || "new") !== st) return false;
    if (!q) return true;
    return [c.name, c.email, c.phone, c.service, c.message].some((v) => String(v || "").toLowerCase().includes(q));
  });
}

function renderContacts() {
  const rows = filteredContacts();
  const tb = $("#contactRows");
  if (!rows.length) {
    tb.innerHTML = `<tr><td colspan="6" class="empty-row">${contacts.length ? "No enquiries match your filters." : "No enquiries yet."}</td></tr>`;
    return;
  }
  tb.innerHTML = rows.map((c) => {
    const id = esc(c._id);
    const status = STATUSES.includes(c.status) ? c.status : "new";
    return `<tr>
      <td data-label="Contact">
        <strong>${esc(c.name)}</strong>
        <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>
        ${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : ""}
      </td>
      <td data-label="Project">
        <span class="pill-tag">${esc(c.service || "General")}</span>${c.budget ? ` <span class="pill-tag">${esc(c.budget)}</span>` : ""}
        <p class="msg-text">${esc(c.message)}</p>
      </td>
      <td data-label="Prefers">${esc((c.platforms || []).join(", ") || "email")}${c.newsletterOptIn ? `<br><small class="admin-muted">Newsletter opt-in</small>` : ""}</td>
      <td data-label="Received">${esc(fmtDate(c.createdAt))}</td>
      <td data-label="Status">
        <select class="input input-sm status-${status}" data-act="c-status" data-id="${id}" aria-label="Status">
          ${STATUSES.map((s) => `<option value="${s}"${s === status ? " selected" : ""}>${s.replace("-", " ")}</option>`).join("")}
        </select>
      </td>
      <td data-label="Actions" class="actions">
        ${c.phone ? `<a class="icon-btn" href="https://wa.me/${esc(String(c.phone).replace(/\D/g, ""))}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp ${esc(c.name)}"><i class="fab fa-whatsapp" aria-hidden="true"></i></a>` : ""}
        <button class="icon-btn danger" type="button" data-act="c-delete" data-id="${id}" aria-label="Delete enquiry from ${esc(c.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
      </td>
    </tr>`;
  }).join("");
}

function renderReviews() {
  const st = $("#reviewFilter").value;
  const rows = reviews.filter((r) => !st || r.status === st);
  const tb = $("#reviewRows");
  if (!rows.length) {
    tb.innerHTML = `<tr><td colspan="5" class="empty-row">No ${st ? st + " " : ""}reviews.</td></tr>`;
    return;
  }
  tb.innerHTML = rows.map((r) => {
    const id = esc(r._id);
    const n = Math.max(0, Math.min(5, Number(r.rating) || 0));
    const status = ["pending", "approved", "rejected"].includes(r.status) ? r.status : "pending";
    return `<tr>
      <td data-label="Reviewer">
        <strong>${esc(r.name)}</strong>
        <span class="admin-muted">${esc([r.position, r.country].filter(Boolean).join(" · "))}</span>
        ${r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ""}
      </td>
      <td data-label="Rating"><span class="stars-text" aria-label="${n} out of 5">${"★".repeat(n)}<span>${"★".repeat(5 - n)}</span></span></td>
      <td data-label="Review"><p class="msg-text">${esc(r.testimonial)}</p>${r.consentToPublish ? "" : `<small class="warn">No publish consent recorded</small>`}</td>
      <td data-label="Status"><span class="status-badge status-${status}">${status === "approved" ? "published" : status}</span></td>
      <td data-label="Actions" class="actions">
        ${status !== "approved" ? `<button class="btn btn-primary btn-sm" type="button" data-act="r-status" data-status="approved" data-id="${id}">Publish</button>` : ""}
        ${status !== "rejected" ? `<button class="btn btn-ghost btn-sm" type="button" data-act="r-status" data-status="rejected" data-id="${id}">Reject</button>` : ""}
        <button class="icon-btn danger" type="button" data-act="r-delete" data-id="${id}" aria-label="Delete review by ${esc(r.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
      </td>
    </tr>`;
  }).join("");
}

/* ---------- actions ---------- */
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.tagName === "SELECT") return;
  const id = encodeURIComponent(b.dataset.id);
  try {
    if (b.dataset.act === "r-status") {
      await api(`/testimonials/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: b.dataset.status }) });
      toast(b.dataset.status === "approved" ? "Review published" : "Review rejected");
    } else if (b.dataset.act === "r-delete") {
      if (!confirm("Permanently delete this review?")) return;
      await api(`/testimonials/${id}`, { method: "DELETE" });
      toast("Review deleted");
    } else if (b.dataset.act === "c-delete") {
      if (!confirm("Permanently delete this enquiry? This cannot be undone.")) return;
      await api(`/contacts/${id}`, { method: "DELETE" });
      toast("Enquiry deleted");
    } else return;
    load();
  } catch (ex) {
    if (ex.message !== "Unauthorized") toast(ex.message, "error");
  }
});

document.addEventListener("change", async (e) => {
  const s = e.target.closest('select[data-act="c-status"]');
  if (!s) return;
  try {
    await api(`/contacts/${encodeURIComponent(s.dataset.id)}/status`, { method: "PATCH", body: JSON.stringify({ status: s.value }) });
    const c = contacts.find((x) => x._id === s.dataset.id);
    if (c) c.status = s.value;
    s.className = `input input-sm status-${s.value}`;
    renderStats();
    toast("Status updated");
  } catch (ex) {
    if (ex.message !== "Unauthorized") toast(ex.message, "error");
  }
});

$("#contactSearch").addEventListener("input", renderContacts);
$("#contactFilter").addEventListener("change", renderContacts);
$("#reviewFilter").addEventListener("change", renderReviews);
$("#refreshBtn").addEventListener("click", load);
$("#logoutBtn").addEventListener("click", () => logout());

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("#exportCsv").addEventListener("click", () => {
  const rows = filteredContacts();
  const cols = ["createdAt", "name", "email", "phone", "service", "budget", "platforms", "newsletterOptIn", "status", "message"];
  const cell = (v) => {
    let s = Array.isArray(v) ? v.join("; ") : String(v ?? "");
    if (/^[=+\-@]/.test(s)) s = "'" + s; // prevent spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n");
  download(`nash-enquiries-${new Date().toISOString().slice(0, 10)}.csv`, "﻿" + csv, "text/csv;charset=utf-8");
});

/* ---------- tabs ---------- */
const tabs = $$('[role="tab"]');
function selectTab(tab) {
  tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $("#" + t.getAttribute("aria-controls")).hidden = !on;
  });
}
tabs.forEach((t, i) => {
  t.addEventListener("click", () => selectTab(t));
  t.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next);
    next.focus();
  });
});
selectTab(tabs[0]);

/* ---------- data subject requests ---------- */
const dsrSay = (msg, type) => { const s = $("#dsrStatus"); s.textContent = msg; s.className = `form-status show ${type}`; };
$("#dsrForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#dsrEmail").value.trim().toLowerCase();
  dsrResult = null;
  $("#dsrExport").disabled = $("#dsrErase").disabled = true;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return dsrSay("Enter a valid email address.", "error");
  try {
    dsrResult = await api(`/data-subject?email=${encodeURIComponent(email)}`);
    const n = { c: dsrResult.contacts.length, t: dsrResult.testimonials.length, s: dsrResult.newsletter.length };
    const total = n.c + n.t + n.s;
    dsrSay(total ? `Found ${n.c} enquiries, ${n.t} reviews and ${n.s} newsletter subscriptions for ${email}.` : `Nothing stored for ${email}.`, total ? "success" : "error");
    $("#dsrExport").disabled = $("#dsrErase").disabled = !total;
  } catch (ex) {
    if (ex.message !== "Unauthorized") dsrSay(ex.message, "error");
  }
});
$("#dsrExport").addEventListener("click", () => {
  if (!dsrResult) return;
  download(`data-export-${dsrResult.email}.json`, JSON.stringify(dsrResult, null, 2), "application/json");
});
$("#dsrErase").addEventListener("click", async () => {
  if (!dsrResult) return;
  const email = dsrResult.email;
  if (prompt(`Type the email address to permanently erase all data for it:\n${email}`) !== email) return dsrSay("Erase cancelled.", "error");
  try {
    const r = await api(`/data-subject?email=${encodeURIComponent(email)}`, { method: "DELETE" });
    dsrSay(`Erased ${r.deleted.contacts} enquiries, ${r.deleted.testimonials} reviews and ${r.deleted.newsletter} subscriptions for ${email}.`, "success");
    dsrResult = null;
    $("#dsrExport").disabled = $("#dsrErase").disabled = true;
    load();
  } catch (ex) {
    if (ex.message !== "Unauthorized") dsrSay(ex.message, "error");
  }
});

/* ---------- theme ---------- */
$("#themeToggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("nash_theme", next); } catch {}
});

/* ---------- boot ---------- */
if (key()) { showDash(true); load(); } else { showDash(false); }
setInterval(() => { if (store.get("nash_admin_key") && !key()) logout("Your session expired. Please sign in again."); }, 60000);
