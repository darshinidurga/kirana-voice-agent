// ═══════════════════════════════════════════════════════════════════════════════
// KiranaVoice Frontend App — Paychain Fintech UI + Continuous Voice Co-Pilot
// ═══════════════════════════════════════════════════════════════════════════════

let currentRole = "owner"; // "owner" | "staff"
let isOnline = true;
let offlineQueue = JSON.parse(localStorage.getItem("kirana_offline_queue") || "[]");
let pendingContext = null;
let alertsExpanded = false;
let currentCsvPreview = null;

// Continuous Speech Recognition State
let speechRecognition = null;
let isSessionActive = false;
let isSpeakingTTS = false;
let timerInterval = null;
let sessionSeconds = 0;

// ─── INITIALIZATION ──────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  initWebSpeech();
  loadSystemStatus();
  loadSettings();
  refreshAllData();
  updateOfflineUI();
});

async function refreshAllData() {
  await Promise.all([
    loadDashboard(),
    loadInventory(),
    loadCustomers(),
    loadTransactions(),
    loadApprovals(),
    loadAuditLogs()
  ]);
}

async function loadSystemStatus() {
  try {
    const res = await fetch("/api/status");
    const data = await res.json();
    const modeText = data.engine?.mode || "Local Voice Engine (Zero-Key)";
    document.getElementById("engineStatusText").textContent = modeText;
    document.getElementById("voiceEngineSubtext").textContent = modeText;
  } catch (e) {
    console.error("Status error", e);
  }
}

async function loadSettings() {
  try {
    const res = await fetch("/api/settings");
    const s = await res.json();
    if (s.shop_name) document.getElementById("headerShopName").textContent = s.shop_name;
    if (s.location) document.getElementById("headerShopLocation").textContent = s.location;
    if (s.default_language) {
      const sel = document.getElementById("voiceLanguageSelect");
      if (sel) sel.value = s.default_language;
    }
  } catch (e) {}
}

// ─── NAVIGATION ──────────────────────────────────────────────────────────────
function showSection(name) {
  const sections = ["home", "stock", "khata", "audit"];
  sections.forEach(s => {
    document.getElementById(`${s}Section`)?.classList.toggle("hidden", s !== name);
    document.getElementById(`nav${s.charAt(0).toUpperCase() + s.slice(1)}`)?.classList.toggle("active", s === name);
  });

  const isHome = name === "home";
  document.getElementById("heroSection").classList.toggle("hidden", !isHome);
  document.getElementById("subpageHeader").classList.toggle("hidden", isHome);

  const titles = {
    stock: "Stock & CSV Import",
    khata: "Customer Khata (Udhaar)",
    audit: "Approvals & Audit Trail"
  };
  if (!isHome) {
    document.getElementById("subpageTitle").textContent = titles[name] || "";
  }
}

// ─── ROLE & ONLINE/OFFLINE TOGGLES ───────────────────────────────────────────
function toggleRole() {
  currentRole = currentRole === "owner" ? "staff" : "owner";
  const label = currentRole === "owner" ? "👤 Owner" : "🧑‍💼 Staff";
  ["roleToggleBtn", "subRoleBadge"].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = label;
      el.classList.toggle("role-staff", currentRole === "staff");
    }
  });
}

async function toggleOnline() {
  isOnline = !isOnline;
  updateOfflineUI();
  if (isOnline && offlineQueue.length > 0) {
    await syncOfflineQueue();
  }
}

function updateOfflineUI() {
  const btn = document.getElementById("onlineToggleBtn");
  const txt = document.getElementById("onlineStatusText");
  const banner = document.getElementById("offlineSyncBanner");
  const countEl = document.getElementById("offlineQueueCount");

  btn.classList.toggle("is-offline", !isOnline);
  txt.textContent = isOnline ? "Online" : "Offline";
  banner.classList.toggle("hidden", isOnline && offlineQueue.length === 0);
  countEl.textContent = `${offlineQueue.length} entr${offlineQueue.length === 1 ? "y" : "ies"} queued locally (Pending Sync)`;
}

async function syncOfflineQueue() {
  if (offlineQueue.length === 0) return;
  try {
    const res = await fetch("/api/sync/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: offlineQueue, role: currentRole })
    });
    const data = await res.json();
    if (data.success) {
      offlineQueue = [];
      localStorage.setItem("kirana_offline_queue", "[]");
      updateOfflineUI();
      refreshAllData();
      alert(`✅ Synced ${data.synced_count || "all"} offline entries cleanly!`);
    }
  } catch (e) {
    console.error("Sync failed", e);
  }
}

async function resetDemo() {
  if (!confirm("Restore clean demo seed data?")) return;
  const res = await fetch("/api/demo/reset", { method: "POST" });
  const data = await res.json();
  if (data.success) {
    pendingContext = null;
    document.getElementById("voiceFeedContainer").innerHTML = "";
    refreshAllData();
  }
}

// ─── DASHBOARD, ALERTS & TRANSACTIONS ────────────────────────────────────────
async function loadDashboard() {
  try {
    const res = await fetch("/api/dashboard/summary");
    const d = await res.json();
    document.getElementById("heroTodaySales").textContent = `₹${Math.round(d.today_sales || 0)}`;
    document.getElementById("heroEstProfit").textContent = `₹${Math.round(d.estimated_gross_profit || 0)}`;
    document.getElementById("kpiLowStock").textContent = d.low_stock_count ?? 0;
    document.getElementById("kpiOverdueCredit").textContent = `₹${Math.round(d.overdue_credit_total || 0)}`;
    document.getElementById("kpiPendingApprovals").textContent = d.pending_approvals ?? 0;

    const alerts = d.smart_alerts || [];
    document.getElementById("alertsCountBadge").textContent = alerts.length;
    const list = document.getElementById("smartAlertsList");
    list.innerHTML = alerts.length
      ? alerts.map(a => {
          const cls = a.severity === "Critical" ? "alert-critical" : a.severity === "Important" ? "alert-important" : "alert-info";
          return `<div class="alert-item ${cls}">
            <span>${a.severity === "Critical" ? "🔴" : a.severity === "Important" ? "🟠" : "🔵"}</span>
            <div><strong>${a.severity}: ${a.title}</strong><div>${a.detail || a.message || ""}</div></div>
          </div>`;
        }).join("")
      : `<div style="font-size:12px;color:var(--text-secondary);">All clear — no active alerts.</div>`;
  } catch (e) {
    console.error("Dashboard load error", e);
  }
}

function toggleAlertsExpand() {
  alertsExpanded = !alertsExpanded;
  document.getElementById("smartAlertsList").classList.toggle("hidden", !alertsExpanded);
  document.getElementById("alertsToggleBtn").textContent = alertsExpanded ? "Hide" : "Show";
}

async function loadTransactions() {
  try {
    const res = await fetch("/api/transactions?limit=8");
    const txs = await res.json();
    const container = document.getElementById("recentTransactionsList");
    if (!txs.length) {
      container.innerHTML = `<div style="font-size:12px;color:var(--text-secondary);">No transactions yet.</div>`;
      return;
    }
    container.innerHTML = txs.map(t => {
      const iconCls = t.type === "sale" ? "sale" : t.type.includes("credit") ? "credit" : "expense";
      const icon = t.type === "sale" ? "🛒" : t.type.includes("credit") ? "📒" : "💸";
      return `<div class="list-item">
        <div class="list-item-left">
          <div class="list-icon ${iconCls}">${icon}</div>
          <div>
            <div class="list-title">${escapeHtml(t.details || t.type)}</div>
            <div class="list-sub">${t.role.toUpperCase()} • ${formatTime(t.timestamp)}</div>
          </div>
        </div>
        <div class="list-amount">₹${Math.round(t.amount)}</div>
      </div>`;
    }).join("");
  } catch (e) {}
}

// ─── INVENTORY & CSV ─────────────────────────────────────────────────────────
let cachedInventory = [];

async function loadInventory() {
  const res = await fetch("/api/inventory");
  cachedInventory = await res.json();
  renderInventory();
}

function renderInventory() {
  const q = (document.getElementById("inventorySearch")?.value || "").toLowerCase();
  const filtered = cachedInventory.filter(i => i.name.toLowerCase().includes(q) || (i.category || "").toLowerCase().includes(q));
  const card = document.getElementById("inventoryListCard");
  if (!filtered.length) {
    card.innerHTML = `<div style="font-size:12px;color:var(--text-secondary);">No matching items.</div>`;
    return;
  }
  card.innerHTML = filtered.map(item => {
    const isLow = item.quantity <= item.min_stock_alert;
    return `<div class="list-item">
      <div style="min-width:0;">
        <div class="list-title">${escapeHtml(item.name)}</div>
        <div class="list-sub">
          ₹${item.selling_price}/${item.unit} •
          <span class="badge ${isLow ? "badge-danger" : "badge-success"}">${item.quantity} ${item.unit} ${isLow ? "LOW" : "OK"}</span>
        </div>
      </div>
      <button class="btn btn-danger btn-sm" onclick="deleteInventoryItem(${item.id})">🗑️</button>
    </div>`;
  }).join("");
}

async function deleteInventoryItem(id) {
  const res = await fetch(`/api/inventory/${id}?role=${currentRole}`, { method: "DELETE" });
  const data = await res.json();
  if (data.queued) {
    alert(`🛡️ Staff Guardrail: ${data.message}`);
  }
  refreshAllData();
}

async function previewCSV() {
  const input = document.getElementById("csvFileInput");
  if (!input.files.length) return alert("Please select a CSV file first.");
  const fd = new FormData();
  fd.append("file", input.files[0]);
  const res = await fetch("/api/inventory/csv-preview", { method: "POST", body: fd });
  const data = await res.json();
  currentCsvPreview = data;

  const box = document.getElementById("csvPreviewContainer");
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="alert-item ${data.anomalies_detected > 0 ? "alert-important" : "alert-info"}">
      <div>
        <strong>Preview: ${data.total_rows_parsed} rows parsed</strong> •
        ${data.anomalies_detected} pricing/cost anomalies flagged.
      </div>
    </div>
    <button class="btn btn-success btn-sm" onclick="approveCSV()">✓ Confirm & Merge Stock (Owner)</button>
  `;
}

async function approveCSV() {
  if (currentRole === "staff") {
    return alert("🛡️ Staff Guardrail: Only Owner can approve CSV stock merges.");
  }
  if (!currentCsvPreview) return;
  const res = await fetch("/api/inventory/csv-confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: currentCsvPreview.preview_rows || currentCsvPreview.items || [], role: currentRole })
  });
  const data = await res.json();
  alert(data.message || "CSV merged!");
  document.getElementById("csvPreviewContainer").classList.add("hidden");
  refreshAllData();
}

// ─── CUSTOMERS / KHATA / SIMULATED UPI ───────────────────────────────────────
let cachedCustomers = [];

async function loadCustomers() {
  const res = await fetch("/api/customers");
  cachedCustomers = await res.json();

  // Render Frequent Khata Row on Home
  const row = document.getElementById("frequentKhataRow");
  row.innerHTML = cachedCustomers.map(c => {
    const initials = c.name.split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase();
    return `<div class="khata-avatar-chip" onclick="showSection('khata')">
      <div class="avatar-circle ${c.is_overdue ? "overdue" : ""}">${initials}</div>
      <div class="avatar-name">${escapeHtml(c.name.split(" ")[0])}</div>
      <div class="avatar-balance ${c.is_overdue ? "overdue" : ""}">₹${Math.round(c.balance)}</div>
    </div>`;
  }).join("");

  // Render Khata Section
  const total = cachedCustomers.reduce((sum, c) => sum + (c.balance || 0), 0);
  document.getElementById("khataTotalBalance").textContent = `₹${Math.round(total)}`;

  const list = document.getElementById("customersListContainer");
  list.innerHTML = cachedCustomers.map(c => `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
        <div>
          <div style="font-size:15px;font-weight:700;">${escapeHtml(c.name)}</div>
          <div style="font-size:11px;color:var(--text-secondary);">Limit: ₹${c.credit_limit} ${c.is_overdue ? '• <span class="badge badge-danger">OVERDUE</span>' : ""}</div>
        </div>
        <div style="font-size:18px;font-weight:800;color:${c.balance > 0 ? "var(--danger)" : "var(--success)"};">₹${Math.round(c.balance)}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn btn-success btn-sm" onclick="recordCustomerPayment(${c.id}, '${escapeHtml(c.name)}')">💵 Record Payment</button>
        <button class="btn btn-outline btn-sm" onclick="simulateUPI(${c.id}, ${Math.max(100, c.balance || 100)})">📲 Simulated UPI Check</button>
        <button class="btn btn-outline btn-sm" onclick="editCreditLimit(${c.id}, ${c.credit_limit})">✏️ Limit</button>
      </div>
    </div>
  `).join("");
}

async function recordCustomerPayment(id, name) {
  const amt = prompt(`Enter payment received from ${name} (₹):`, "200");
  if (!amt || isNaN(amt)) return;
  const res = await fetch(`/api/customers/${id}/record-payment?role=${currentRole}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount: parseFloat(amt), mode: "Cash" })
  });
  const data = await res.json();
  alert(data.message);
  refreshAllData();
}

async function simulateUPI(customerId, amount) {
  if (!isOnline) {
    return alert("📶 Offline Mode: Live UPI verification is disabled while offline.");
  }
  const res = await fetch("/api/upi/simulate-check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer_id: customerId, amount })
  });
  const d = await res.json();
  alert(`⚠️ ${d.disclaimer}\n\nUTR: ${d.transaction_id}\nAmount: ₹${d.requested_amount}\nStatus: ${d.status}`);
}

async function editCreditLimit(id, current) {
  const val = prompt("New credit limit (₹):", current);
  if (!val || isNaN(val)) return;
  const res = await fetch(`/api/customers/${id}/credit-limit?role=${currentRole}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credit_limit: parseFloat(val) })
  });
  const data = await res.json();
  alert(data.message);
  refreshAllData();
}

// ─── APPROVALS & AUDIT TRAIL ─────────────────────────────────────────────────
async function loadApprovals() {
  const res = await fetch("/api/approvals");
  const items = await res.json();
  const pending = items.filter(i => i.status === "pending");
  document.getElementById("approvalQueueBadge").textContent = `${pending.length} Pending`;

  const el = document.getElementById("approvalQueueList");
  if (!items.length) {
    el.innerHTML = `<div style="font-size:12px;color:var(--text-secondary);">No items in approval queue.</div>`;
    return;
  }
  el.innerHTML = items.map(item => `
    <div class="list-item">
      <div>
        <div class="list-title">${escapeHtml(item.action_type)} <span class="badge ${item.status === "pending" ? "badge-warning" : "badge-success"}">${item.status}</span></div>
        <div class="list-sub">${escapeHtml(item.note || "")}</div>
      </div>
      ${item.status === "pending" ? `<div style="display:flex;gap:4px;">
        <button class="btn btn-success btn-sm" onclick="handleApproval(${item.id}, 'approve')">✓</button>
        <button class="btn btn-danger btn-sm" onclick="handleApproval(${item.id}, 'reject')">✕</button>
      </div>` : ""}
    </div>
  `).join("");
}

async function handleApproval(id, action) {
  if (currentRole !== "owner") return alert("Only Owner can approve or reject queued actions.");
  const res = await fetch(`/api/approvals/decide`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ approval_id: id, decision: action, role: currentRole })
  });
  const d = await res.json();
  alert(d.message || "Updated");
  refreshAllData();
}

async function loadAuditLogs() {
  const res = await fetch("/api/audit-logs?limit=25");
  const logs = await res.json();
  const el = document.getElementById("auditLogList");
  el.innerHTML = logs.map(l => `
    <div class="list-item">
      <div>
        <div class="list-title">${escapeHtml(l.action)} • <span class="badge badge-primary">${l.role}</span></div>
        <div class="list-sub">${escapeHtml(l.details || "")} • ${formatTime(l.timestamp)}</div>
      </div>
      <span class="badge badge-success">${l.status}</span>
    </div>
  `).join("");
}

// ─── VOICE OVERLAY & CONTINUOUS SPEECH RECOGNITION ───────────────────────────
function openVoiceOverlay(autoStart = false) {
  document.getElementById("voiceOverlay").classList.add("open");
  if (autoStart && !isSessionActive) {
    startListening();
  }
}

function closeVoiceOverlay() {
  document.getElementById("voiceOverlay").classList.remove("open");
  stopListening();
}

function initWebSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;

  speechRecognition = new SR();
  speechRecognition.continuous = true;     // Stay open continuously
  speechRecognition.interimResults = true; // Stream interim words live
  speechRecognition.maxAlternatives = 1;

  speechRecognition.onresult = (event) => {
    let interim = "";
    let finalChunk = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalChunk += transcript + " ";
      } else {
        interim += transcript;
      }
    }
    updateLiveTranscript(finalChunk.trim(), interim.trim());
    if (finalChunk.trim()) {
      processVoiceUtterance(finalChunk.trim());
    }
  };

  speechRecognition.onend = () => {
    // Auto-restart loop unless user tapped Stop or TTS is currently speaking
    if (isSessionActive && !isSpeakingTTS) {
      setTimeout(() => {
        if (isSessionActive && !isSpeakingTTS) {
          try {
            speechRecognition.lang = document.getElementById("voiceLanguageSelect").value;
            speechRecognition.start();
          } catch (e) {}
        }
      }, 250);
    } else if (!isSessionActive) {
      updateMicUI(false);
    }
  };

  speechRecognition.onerror = (event) => {
    if (["no-speech", "audio-capture", "network"].includes(event.error)) {
      if (isSessionActive && !isSpeakingTTS) {
        setTimeout(() => {
          if (isSessionActive && !isSpeakingTTS) {
            try { speechRecognition.start(); } catch (e) {}
          }
        }, 400);
      }
    } else {
      isSessionActive = false;
      updateMicUI(false);
    }
  };
}

function toggleListening() {
  if (isSessionActive) {
    stopListening();
  } else {
    startListening();
  }
}

function startListening() {
  if (!speechRecognition) {
    alert("Browser Web Speech API unavailable here. Use the 1-click chips or text input below!");
    return;
  }
  isSessionActive = true;
  const lang = document.getElementById("voiceLanguageSelect").value;
  speechRecognition.lang = lang;
  document.getElementById("liveLangTag").textContent = lang;
  try { speechRecognition.start(); } catch (e) {}
  startSessionTimer();
  updateMicUI(true);
}

function stopListening() {
  isSessionActive = false;
  if (speechRecognition) {
    try { speechRecognition.stop(); } catch (e) {}
  }
  stopSessionTimer();
  document.getElementById("liveTranscriptBox").classList.add("hidden");
  updateMicUI(false);
}

function updateMicUI(active) {
  const btn = document.getElementById("mainMicBtn");
  const fab = document.getElementById("mainMicFab");
  const label = document.getElementById("micStatusLabel");
  const wave = document.getElementById("voiceWaveform");
  const timer = document.getElementById("recTimer");

  btn.classList.toggle("active", active);
  btn.textContent = active ? "⏹" : "🎙️";
  fab.classList.toggle("listening", active);
  label.textContent = active ? "Listening Continuously... Tap to Stop" : "Tap to Start Continuous Listening";
  wave.classList.toggle("active", active);
  timer.classList.toggle("hidden", !active);
}

function startSessionTimer() {
  stopSessionTimer();
  sessionSeconds = 0;
  document.getElementById("recTimer").textContent = "00:00";
  timerInterval = setInterval(() => {
    sessionSeconds++;
    const mins = String(Math.floor(sessionSeconds / 60)).padStart(2, "0");
    const secs = String(sessionSeconds % 60).padStart(2, "0");
    document.getElementById("recTimer").textContent = `${mins}:${secs}`;
  }, 1000);
}

function stopSessionTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function updateLiveTranscript(finalTxt, interimTxt) {
  const box = document.getElementById("liveTranscriptBox");
  const finalEl = document.getElementById("finalTranscriptText");
  const interimEl = document.getElementById("interimTranscriptText");
  if (finalTxt) finalEl.textContent = finalTxt;
  interimEl.textContent = interimTxt || (finalTxt ? "" : "Listening...");
  box.classList.remove("hidden");
}

// ─── PROCESS UTTERANCE & RENDER 3-STAGE PROOF + CONFIRMATION CARD ────────────
function sendSampleChip(text, lang) {
  document.getElementById("voiceLanguageSelect").value = lang;
  processVoiceUtterance(text);
}

function sendTextVoice() {
  const input = document.getElementById("voiceTextInput");
  const txt = input.value.trim();
  if (!txt) return;
  input.value = "";
  processVoiceUtterance(txt);
}

async function processVoiceUtterance(text) {
  appendUserBubble(text);

  const lang = document.getElementById("voiceLanguageSelect").value;

  // Offline Queue Support
  if (!isOnline) {
    offlineQueue.push({
      id: Date.now(),
      type: "sale",
      text,
      role: currentRole,
      created_at: new Date().toISOString()
    });
    localStorage.setItem("kirana_offline_queue", JSON.stringify(offlineQueue));
    updateOfflineUI();
    appendAssistantCard({
      intent: "offline_queued",
      confidence: 1.0,
      language: lang,
      response_text: `📶 Saved offline ("Pending Sync"): "${text}". It will sync automatically when back online.`,
      entities: {}
    });
    return;
  }

  try {
    const res = await fetch("/api/voice/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        language: lang,
        pending_context: pendingContext,
        role: currentRole
      })
    });
    const data = await res.json();
    pendingContext = data.requires_clarification ? data.pending_context : null;

    appendAssistantCard({ ...data, language: lang });
    speakTTS(data.response_text, lang);
    refreshAllData();
  } catch (e) {
    console.error("Voice process error", e);
  }
}

function appendUserBubble(text) {
  const feed = document.getElementById("voiceFeedContainer");
  const div = document.createElement("div");
  div.className = "feed-msg";
  div.innerHTML = `<div class="user-bubble">${escapeHtml(text)}</div>`;
  feed.prepend(div);
}

function appendAssistantCard(data) {
  const feed = document.getElementById("voiceFeedContainer");
  const div = document.createElement("div");
  div.className = "feed-msg";

  const confPct = Math.round((data.confidence || 0.9) * 100);
  const itemsSold = data.extra_data?.items_sold || [];
  const totalAmt = data.extra_data?.total_amount;

  let confirmHtml = "";
  if (itemsSold.length > 0 && !data.requires_clarification) {
    const rows = itemsSold.map(i => `
      <div class="confirmation-item-row">
        <span><strong>${escapeHtml(i.product.split("(")[0].trim())}</strong>: -${i.qty} ${i.unit} ${i.stock_after !== null ? `(${i.stock_after} left)` : ""}</span>
        <span><strong>₹${Math.round(i.subtotal)}</strong></span>
      </div>
    `).join("");

    confirmHtml = `
      <div class="confirmation-card">
        <div class="confirmation-title">
          <span>✓ Recorded & Updated</span>
          <span>Total: ₹${Math.round(totalAmt || 0)}</span>
        </div>
        ${rows}
      </div>
    `;
  }

  // 3-Stage Proof
  const entities = data.entities || {};
  const entityBadges = [];
  entityBadges.push(`<span class="badge badge-primary">Action: ${data.intent || "unknown"}</span>`);
  if (entities.customer) entityBadges.push(`<span class="badge badge-primary">Customer: ${escapeHtml(entities.customer)}</span>`);
  if (entities.product) entityBadges.push(`<span class="badge badge-primary">Item: ${escapeHtml(entities.product)}</span>`);
  if (entities.quantity) entityBadges.push(`<span class="badge badge-primary">Qty: ${entities.quantity} ${entities.unit || ""}</span>`);
  if (entities.amount || totalAmt) entityBadges.push(`<span class="badge badge-success">₹${Math.round(entities.amount || totalAmt)}</span>`);

  let beforeAfter = "";
  if (itemsSold.length > 0) {
    beforeAfter = itemsSold
      .filter(i => i.stock_before !== null)
      .map(i => `${i.product.split("(")[0].trim()}: ${i.stock_before}→${i.stock_after} ${i.unit}`)
      .join(" | ");
  } else if (data.extra_data?.new_balance !== undefined) {
    beforeAfter = `Khata Balance → ₹${Math.round(data.extra_data.new_balance)}`;
  }

  div.innerHTML = `
    <div class="assistant-card">
      <div style="font-size:13px;font-weight:600;color:var(--text-primary);">${escapeHtml(data.response_text)}</div>
      ${confirmHtml}
      <div class="proof-stages">
        <div class="proof-row">
          <span><strong>1.</strong> ${data.language || "en-IN"} · ${confPct}% Confidence</span>
        </div>
        <div class="proof-row">${entityBadges.join("")}</div>
        ${beforeAfter ? `<div class="proof-row" style="justify-content:space-between;">
          <span><strong>3.</strong> ${escapeHtml(beforeAfter)}</span>
          <span class="time-saved-badge">⚡ 40s saved</span>
        </div>` : ""}
      </div>
    </div>
  `;
  feed.prepend(div);
}

// ─── TTS READBACK WITH HANDS-FREE AUTO-RESUME ────────────────────────────────
function speakTTS(text, lang) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();

  isSpeakingTTS = true;
  if (isSessionActive && speechRecognition) {
    try { speechRecognition.stop(); } catch (e) {}
  }

  const stopBtn = document.getElementById("stopTtsBtn");
  stopBtn.classList.remove("hidden");

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = lang || "en-IN";
  utter.onend = () => {
    isSpeakingTTS = false;
    stopBtn.classList.add("hidden");
    const autoResume = document.getElementById("handsFreeToggle")?.checked;
    if (isSessionActive && autoResume && speechRecognition) {
      setTimeout(() => {
        if (isSessionActive && !isSpeakingTTS) {
          try { speechRecognition.start(); } catch (e) {}
        }
      }, 350);
    }
  };
  window.speechSynthesis.speak(utter);
}

function stopTTS() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  isSpeakingTTS = false;
  document.getElementById("stopTtsBtn").classList.add("hidden");
}

// ─── MODALS (ADD ITEM, ADD CUSTOMER, SETTINGS) ───────────────────────────────
function openModal(html) {
  document.getElementById("modalContent").innerHTML = html;
  document.getElementById("modalContainer").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modalContainer").classList.add("hidden");
}

function openAddItemModal() {
  openModal(`
    <h3 style="margin-bottom:12px;">📦 Add Inventory Item</h3>
    <div class="form-group"><label class="form-label">Product Name</label><input id="mProdName" class="input" placeholder="e.g. Nandini Curd 500ml" /></div>
    <div class="form-group"><label class="form-label">Quantity & Unit</label>
      <div style="display:flex;gap:8px;"><input id="mProdQty" type="number" class="input" value="10" /><input id="mProdUnit" class="input" value="packet" /></div>
    </div>
    <div class="form-group"><label class="form-label">Selling Price (₹)</label><input id="mProdPrice" type="number" class="input" value="30" /></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitNewItem()">Save Item</button>
    </div>
  `);
}

async function submitNewItem() {
  const payload = {
    name: document.getElementById("mProdName").value,
    quantity: parseFloat(document.getElementById("mProdQty").value || 0),
    unit: document.getElementById("mProdUnit").value || "pcs",
    selling_price: parseFloat(document.getElementById("mProdPrice").value || 0),
    category: "General"
  };
  await fetch(`/api/inventory/add?role=${currentRole}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  closeModal();
  refreshAllData();
}

function openAddCustomerModal() {
  openModal(`
    <h3 style="margin-bottom:12px;">📒 New Khata Customer</h3>
    <div class="form-group"><label class="form-label">Name</label><input id="mCustName" class="input" placeholder="e.g. Mahesh Rao" /></div>
    <div class="form-group"><label class="form-label">Phone</label><input id="mCustPhone" class="input" placeholder="9876543210" /></div>
    <div class="form-group"><label class="form-label">Credit Limit (₹)</label><input id="mCustLimit" type="number" class="input" value="2000" /></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitNewCustomer()">Add Customer</button>
    </div>
  `);
}

async function submitNewCustomer() {
  const payload = {
    name: document.getElementById("mCustName").value,
    phone: document.getElementById("mCustPhone").value,
    credit_limit: parseFloat(document.getElementById("mCustLimit").value || 2000)
  };
  await fetch(`/api/customers?role=${currentRole}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  closeModal();
  refreshAllData();
}

function openSettingsModal() {
  openModal(`
    <h3 style="margin-bottom:12px;">⚙️ Shop Setup</h3>
    <div class="form-group"><label class="form-label">Shop Name</label><input id="mShopName" class="input" value="${escapeHtml(document.getElementById("headerShopName").textContent)}" /></div>
    <div class="form-group"><label class="form-label">Location</label><input id="mShopLoc" class="input" value="${escapeHtml(document.getElementById("headerShopLocation").textContent)}" /></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveSettings()">Save Setup</button>
    </div>
  `);
}

async function saveSettings() {
  if (currentRole !== "owner") return alert("Only Owner can update shop settings.");
  await fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      shop_name: document.getElementById("mShopName").value,
      location: document.getElementById("mShopLoc").value
    })
  });
  closeModal();
  loadSettings();
}

// ─── UTILS ───────────────────────────────────────────────────────────────────
function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch { return ""; }
}
