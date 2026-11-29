// ═══════════════════════════════════════════════════════════════════════════════
// KiranaVoice
// ═══════════════════════════════════════════════════════════════════════════════

let currentRole = "owner"; // "owner" | "staff"
let isOnline = true;
let offlineQueue = JSON.parse(localStorage.getItem("kirana_offline_queue") || "[]");
let pendingContext = null;
let currentCsvPreview = null;
let cachedShopSettings = {
  shop_name: "Sri Lakshmi Kirana",
  owner_name: "Ramesh",
  location: "8th Cross, Malleshwaram, Bengaluru",
  default_language: "en-IN"
};

// Continuous Speech Recognition State
let speechRecognition = null;
let isSessionActive = false;
let isSpeakingTTS = false;
let timerInterval = null;
let sessionSeconds = 0;

// Cached data
let cachedInventory = [];
let cachedCustomers = [];
let latestHeardText = "";
let speechSilenceTimer = null;
let lastReceiptData = null;
let currentTheme = localStorage.getItem("kirana_theme") || "cyber";

function applyTheme(theme) {
  currentTheme = theme;
  localStorage.setItem("kirana_theme", theme);
  const root = document.documentElement;
  const label = document.getElementById("themeToggleLabel");
  if (theme === "light") {
    root.setAttribute("data-theme", "light");
    if (label) label.textContent = "Prism";
  } else {
    root.removeAttribute("data-theme");
    if (label) label.textContent = "Cyber";
  }
}

function toggleTheme() {
  applyTheme(currentTheme === "cyber" ? "light" : "cyber");
}

// ─── INITIALIZATION ──────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", async () => {
  applyTheme(currentTheme);
  initWebSpeech();
  renderSampleCommandsGuide();
  await loadShopSettings();
  updateGreeting();
  await refreshAllData();
  updateOfflineUI();
});

async function refreshAllData() {
  await Promise.all([
    loadDashboardSummary(),
    loadInventory(),
    loadCustomers(),
    loadApprovals(),
    loadAuditLogs(),
    renderCounterSnapshot()
  ]);
}

// ─── SHOP SETTINGS & GREETING ────────────────────────────────────────────────
async function loadShopSettings() {
  try {
    const res = await fetch("/api/settings");
    const s = await res.json();
    if (s.shop_name) cachedShopSettings.shop_name = s.shop_name;
    if (s.owner_name) cachedShopSettings.owner_name = s.owner_name;
    if (s.location) cachedShopSettings.location = s.location;
    if (s.default_language) {
      cachedShopSettings.default_language = s.default_language;
      const sel = document.getElementById("voiceLangSelect");
      if (sel) sel.value = s.default_language;
    }

    // Populate Settings form
    document.getElementById("settingsShopName").value = cachedShopSettings.shop_name;
    document.getElementById("settingsOwnerName").value = cachedShopSettings.owner_name;
    document.getElementById("settingsLocation").value = cachedShopSettings.location;
    document.getElementById("settingsDefaultLang").value = cachedShopSettings.default_language;
  } catch (e) {
    console.error("Settings load error", e);
  }
}

function updateGreeting() {
  const hour = new Date().getHours();
  let timeSalutation = "Namaste";
  if (hour >= 4 && hour < 12) timeSalutation = "Good morning";
  else if (hour >= 12 && hour < 17) timeSalutation = "Good afternoon";
  else if (hour >= 17) timeSalutation = "Good evening";

  const owner = cachedShopSettings.owner_name || "Ramesh";
  const shop = cachedShopSettings.shop_name || "Sri Lakshmi Kirana";

  document.getElementById("greetingHeading").textContent = `Namaste, ${owner}! 👋`;
  document.getElementById("greetingSubtext").textContent = `${timeSalutation}! Ready for a great day at ${shop}`;
}

async function saveShopSettings() {
  if (currentRole !== "owner") {
    return alert("🛡️ Staff Guardrail: Only the Owner can modify shop settings.");
  }
  const payload = {
    shop_name: document.getElementById("settingsShopName").value.trim() || cachedShopSettings.shop_name,
    owner_name: document.getElementById("settingsOwnerName").value.trim() || cachedShopSettings.owner_name,
    location: document.getElementById("settingsLocation").value.trim() || cachedShopSettings.location,
    default_language: document.getElementById("settingsDefaultLang").value
  };

  try {
    const res = await fetch(`/api/settings?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.status === "ok" || data.success) {
      cachedShopSettings = { ...cachedShopSettings, ...payload };
      updateGreeting();
      alert("✓ Shop profile updated successfully!");
    }
  } catch (e) {
    console.error("Error saving settings", e);
  }
}

// ─── DASHBOARD SUMMARY & ATTENTION ALERTS ───
async function loadDashboardSummary() {
  try {
    const res = await fetch("/api/dashboard/summary");
    const d = await res.json();

    document.getElementById("todaySalesVal").textContent = `₹${Math.round(d.today_sales || 0)}`;
    document.getElementById("estProfitVal").textContent = `₹${Math.round(d.estimated_gross_profit || 0)}`;

    renderAttentionAlerts(d.smart_alerts || d.alerts || []);
  } catch (e) {
    console.error("Dashboard error", e);
  }
}

function renderAttentionAlerts(alerts) {
  const container = document.getElementById("alertsStrip");
  if (!alerts || alerts.length === 0) {
    container.innerHTML = `
      <div class="alert-card success-all-clear">
        <span class="alert-icon">✓</span>
        <div class="alert-content">
          <div class="alert-title">All Caught Up!</div>
          <div class="alert-detail">Inventory levels and customer credit balances are healthy.</div>
        </div>
      </div>
    `;
    return;
  }

  // Display top 2-3 most critical alerts
  const topAlerts = alerts.slice(0, 3);
  container.innerHTML = topAlerts.map(a => {
    const isCritical = a.severity === "Critical" || (a.title && a.title.toLowerCase().includes("critical"));
    const cls = isCritical ? "critical" : "important";
    const icon = isCritical ? "🔴" : "🟠";
    return `
      <div class="alert-card ${cls}" onclick="handleAlertClick('${escapeHtml(a.title || "")}')" style="cursor:pointer;">
        <span class="alert-icon">${icon}</span>
        <div class="alert-content">
          <div class="alert-title">${escapeHtml(a.title || "Attention Required")}</div>
          <div class="alert-detail">${escapeHtml(a.detail || a.message || "")}</div>
        </div>
      </div>
    `;
  }).join("");
}

function handleAlertClick(title) {
  if (title.toLowerCase().includes("stock") || title.toLowerCase().includes("expiry")) {
    switchMainTab("records");
    switchRecordsSubtab("stock");
  } else if (title.toLowerCase().includes("credit") || title.toLowerCase().includes("overdue") || title.toLowerCase().includes("limit")) {
    switchMainTab("records");
    switchRecordsSubtab("khata");
  }
}

// ─── 3 SPACIOUS MAIN TABS NAVIGATION ───
function switchMainTab(tabName) {
  const tabs = ["voice", "records", "activity"];
  tabs.forEach(t => {
    const elId = t === "voice" ? "tabVoiceFlow" : t === "records" ? "tabRecords" : "tabActivity";
    const btnId = t === "voice" ? "navTabVoice" : t === "records" ? "navTabRecords" : "navTabActivity";
    document.getElementById(elId)?.classList.toggle("hidden", t !== tabName);
    document.getElementById(btnId)?.classList.toggle("active", t === tabName);
  });

  // Scroll to top smoothly
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function switchRecordsSubtab(sub) {
  document.getElementById("subviewStock").classList.toggle("hidden", sub !== "stock");
  document.getElementById("subviewKhata").classList.toggle("hidden", sub !== "khata");

  document.getElementById("subtabStockBtn").classList.toggle("active", sub === "stock");
  document.getElementById("subtabKhataBtn").classList.toggle("active", sub === "khata");
}

// ─── ROLE & ONLINE / OFFLINE TOGGLE ───
function toggleRole() {
  currentRole = currentRole === "owner" ? "staff" : "owner";
  const btn = document.getElementById("roleToggleBtn");
  btn.textContent = currentRole === "owner" ? "👤 Owner" : "🧑‍💼 Staff";
  btn.classList.toggle("role-staff", currentRole === "staff");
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

  btn.classList.toggle("is-offline", !isOnline);
  txt.textContent = isOnline ? "Online" : "Offline";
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
    if (data.status === "ok" || data.success) {
      offlineQueue = [];
      localStorage.setItem("kirana_offline_queue", "[]");
      updateOfflineUI();
      refreshAllData();
      alert(`✓ Synced ${data.synced_count || data.synced || "all"} offline queue entries!`);
    }
  } catch (e) {
    console.error("Sync error", e);
  }
}

async function resetDemo() {
  if (!confirm("Reset database to clean seed state?")) return;
  try {
    const res = await fetch("/api/demo/reset", { method: "POST" });
    const data = await res.json();
    if (data.status === "ok" || data.success) {
      pendingContext = null;
      const receiptContainer = document.getElementById("latestReceiptContainer");
      if (receiptContainer) {
        receiptContainer.innerHTML = `
          <div class="receipt-card receipt-idle" id="receiptIdlePlaceholder">
            <div class="receipt-idle-icon">⚡</div>
            <div class="receipt-idle-text">Demo reset to fresh seed state. Ready for counter voice commands.</div>
          </div>
        `;
      }
      refreshAllData();
    }
  } catch (e) {
    console.error("Demo reset error", e);
  }
}

// ─── CONTINUOUS SPEECH RECOGNITION PIPELINE ───
function initWebSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;

  speechRecognition = new SR();
  speechRecognition.continuous = true;
  speechRecognition.interimResults = true;
  speechRecognition.maxAlternatives = 1;

  speechRecognition.onstart = () => {
    updateHearingBox("", "Listening... Speak now");
  };

  speechRecognition.onspeechstart = () => {
    updateHearingBox("", "Hearing sound...");
  };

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

    const currentSpoken = (finalChunk + " " + interim).trim();
    if (currentSpoken) {
      latestHeardText = currentSpoken;
    }

    updateHearingBox(finalChunk.trim(), interim.trim());

    // If browser gave a finalized chunk, execute immediately
    if (finalChunk.trim()) {
      const clean = finalChunk.trim();
      if (!isNoiseFragment(clean)) {
        if (speechSilenceTimer) clearTimeout(speechSilenceTimer);
        latestHeardText = "";
        processUtterance(clean);
        return;
      }
    }

    // Auto-submit after 1.3 seconds of silence when the user finishes speaking
    if (interim.trim() && !isNoiseFragment(interim.trim())) {
      if (speechSilenceTimer) clearTimeout(speechSilenceTimer);
      speechSilenceTimer = setTimeout(() => {
        if (latestHeardText && !isNoiseFragment(latestHeardText)) {
          const toSend = latestHeardText;
          latestHeardText = "";
          updateHearingBox(toSend, "Processing...");
          processUtterance(toSend);
        }
      }, 1300);
    }
  };

  speechRecognition.onend = () => {
    // Auto-restart loop to keep mic listening continuously unless stopped explicitly or TTS speaking
    if (isSessionActive && !isSpeakingTTS) {
      setTimeout(() => {
        if (isSessionActive && !isSpeakingTTS) {
          try {
            speechRecognition.lang = document.getElementById("voiceLangSelect").value;
            speechRecognition.start();
          } catch (e) { }
        }
      }, 250);
    } else if (!isSessionActive) {
      updateMicUI(false);
    }
  };

  speechRecognition.onerror = (event) => {
    console.warn("Speech recognition error:", event.error);
    if (["no-speech", "audio-capture", "network"].includes(event.error)) {
      if (isSessionActive && !isSpeakingTTS) {
        setTimeout(() => {
          if (isSessionActive && !isSpeakingTTS) {
            try { speechRecognition.start(); } catch (e) { }
          }
        }, 350);
      }
    } else if (event.error === "not-allowed") {
      isSessionActive = false;
      updateMicUI(false);
      alert("Microphone permission was not allowed. Please allow microphone access in your browser address bar, or use the 1-click test chips / text box below!");
    } else {
      isSessionActive = false;
      updateMicUI(false);
    }
  };
}

function changeVoiceLanguage() {
  const lang = document.getElementById("voiceLangSelect").value;
  document.getElementById("liveLangLabel").textContent = lang;
  if (speechRecognition && isSessionActive) {
    speechRecognition.lang = lang;
  }
  renderSampleCommandsGuide();
}

function toggleContinuousListening() {
  if (isSessionActive) {
    stopListening();
  } else {
    startListening();
  }
}

function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    alert("Speech recognition is not supported in this browser. Please use Google Chrome or Microsoft Edge, or use the 1-click test chips / text input below!");
    return;
  }
  if (!speechRecognition) {
    initWebSpeech();
  }
  isSessionActive = true;
  latestHeardText = "";
  const lang = document.getElementById("voiceLangSelect").value;
  if (speechRecognition) {
    speechRecognition.lang = lang;
  }
  document.getElementById("liveLangLabel").textContent = lang;

  try {
    speechRecognition.start();
  } catch (e) {
    console.warn("speechRecognition.start retry:", e);
    initWebSpeech();
    try { speechRecognition.start(); } catch (err) {}
  }
  startTimer();
  updateMicUI(true);
  document.getElementById("liveHearingCard").classList.remove("hidden");
  updateHearingBox("", "Listening... Speak now");
}

function stopListening() {
  if (speechSilenceTimer) clearTimeout(speechSilenceTimer);
  isSessionActive = false;
  if (speechRecognition) {
    try { speechRecognition.stop(); } catch (e) { }
  }
  stopTimer();
  updateMicUI(false);

  // If the user spoke and clicked Stop, process whatever was heard right away!
  if (latestHeardText && !isNoiseFragment(latestHeardText)) {
    const toSend = latestHeardText;
    latestHeardText = "";
    updateHearingBox(toSend, "Processing...");
    processUtterance(toSend);
  } else {
    document.getElementById("liveHearingCard").classList.add("hidden");
  }
}

function updateMicUI(active) {
  const btn = document.getElementById("mainMicBtn");
  const txt = document.getElementById("micStatusText");
  const timerPill = document.getElementById("micTimerPill");

  btn.classList.toggle("listening", active);
  btn.textContent = active ? "⏹" : "🎙️";
  txt.textContent = active ? "Listening continuously... Tap to Stop" : "Tap to Speak";
  timerPill.classList.toggle("hidden", !active);
}

function startTimer() {
  stopTimer();
  sessionSeconds = 0;
  document.getElementById("micTimer").textContent = "00:00";
  timerInterval = setInterval(() => {
    sessionSeconds++;
    const m = String(Math.floor(sessionSeconds / 60)).padStart(2, "0");
    const s = String(sessionSeconds % 60).padStart(2, "0");
    document.getElementById("micTimer").textContent = `${m}:${s}`;
  }, 1000);
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function updateHearingBox(finalTxt, interimTxt) {
  const card = document.getElementById("liveHearingCard");
  const finalEl = document.getElementById("hearingFinal");
  const interimEl = document.getElementById("hearingInterim");

  card.classList.remove("hidden");
  finalEl.textContent = finalTxt ? finalTxt + " " : "";
  interimEl.textContent = interimTxt || (finalTxt ? "" : "Listening...");
}

// ─── NOISE FRAGMENT FILTER (< 3 CHARACTERS OR 1-WORD FILLERS) ───
function isNoiseFragment(text) {
  if (!text) return true;
  const cleaned = text.trim();
  if (cleaned.length < 3) return true;
  const fillers = ["go", "go.", "ok", "yes", "no", "uh", "um", "ah", "ha", "the", "a", "an", "and", "so", "oh"];
  if (fillers.includes(cleaned.toLowerCase())) return true;
  return false;
}

// ─── SAMPLE COMMANDS GUIDE DATA (16 TOTAL, 4 PER LANGUAGE) ───
const SAMPLE_COMMANDS_DATA = {
  "en-IN": [
    {
      action: "Record a Sale",
      icon: "🛒",
      phrase: "Sold 2 packets of milk and 1 kg sugar",
      meaning: "Multi-item sale with automatic stock deduction"
    },
    {
      action: "Add Incoming Stock",
      icon: "📥",
      phrase: "Received 20 packets of milk today",
      meaning: "Wholesale restock arrival"
    },
    {
      action: "Record Customer Credit",
      icon: "📒",
      phrase: "Ravi bought goods worth 500 on credit",
      meaning: "Record ₹500 udhaar for Ravi"
    },
    {
      action: "Daily Summary",
      icon: "📊",
      phrase: "What are today's sales and profit?",
      meaning: "Sales, expenses and estimated gross profit"
    }
  ],
  "kn-IN": [
    {
      action: "ಮಾರಾಟ ದಾಖಲಿಸಿ (Sale)",
      icon: "🛒",
      phrase: "2 ಪ್ಯಾಕೆಟ್ ಹಾಲು ಮಾರಾಟವಾಗಿದೆ",
      meaning: "Sold 2 packets of milk"
    },
    {
      action: "ಸ್ಟಾಕ್ ಸೇರಿಸಿ (Restock)",
      icon: "📥",
      phrase: "ಹಾಲು 10 ಪ್ಯಾಕೆಟ್ ಬಂತು",
      meaning: "Received 10 packets of milk"
    },
    {
      action: "ಉದ್ಧಾರ ಬರೆಯಿರಿ (Credit)",
      icon: "📒",
      phrase: "Suresh ge 300 rupayi udhar bari",
      meaning: "Record ₹300 credit for Suresh"
    },
    {
      action: "ಸ್ಟಾಕ್ ಪರಿಶೀಲಿಸಿ (Stock Check)",
      icon: "🥛",
      phrase: "ಹಾಲು ಎಷ್ಟು ಉಳಿದಿದೆ?",
      meaning: "Check milk stock remaining"
    }
  ],
  "hi-IN": [
    {
      action: "बिक्री दर्ज करें (Sale)",
      icon: "🛒",
      phrase: "5 packet maggi becha 70 rupaye mein",
      meaning: "Sold 5 packets Maggi for ₹70"
    },
    {
      action: "स्टॉक आवक (Restock)",
      icon: "📥",
      phrase: "15 packet doodh aaya",
      meaning: "Received 15 packets milk"
    },
    {
      action: "उधार खाता लिखें (Credit)",
      icon: "📒",
      phrase: "Ramesh ko 200 rupaye ka udhaar likho",
      meaning: "Record ₹200 credit for Ramesh"
    },
    {
      action: "उधार बाकी चेक (Balance)",
      icon: "📊",
      phrase: "Ravi का कितना उधार बाकी है",
      meaning: "Check Ravi's outstanding balance"
    }
  ],
  "ta-IN": [
    {
      action: "விற்பனை பதிவு (Sale)",
      icon: "🛒",
      phrase: "2 பாக்கெட் பால் விற்றது",
      meaning: "Sold 2 packets of milk"
    },
    {
      action: "சரக்கு வரவு (Restock)",
      icon: "📥",
      phrase: "பால் 10 பாக்கெட் வந்தது",
      meaning: "Received 10 packets of milk"
    },
    {
      action: "கடன் எழுது (Credit)",
      icon: "📒",
      phrase: "ரமேஷ்க்கு 200 ரூபாய் கடன் எழுது",
      meaning: "Record ₹200 credit for Ramesh"
    },
    {
      action: "இருப்பு சரிபார் (Stock Check)",
      icon: "🥛",
      phrase: "பால் எவ்வளவு கையிருப்பு உள்ளது?",
      meaning: "Check milk stock remaining"
    }
  ]
};

function renderSampleCommandsGuide() {
  const selectEl = document.getElementById("voiceLangSelect");
  const lang = selectEl ? selectEl.value : "en-IN";
  const listEl = document.getElementById("sampleGuideList");
  if (!listEl) return;

  const commands = SAMPLE_COMMANDS_DATA[lang] || SAMPLE_COMMANDS_DATA["en-IN"];
  listEl.innerHTML = commands.map(cmd => {
    return `
      <div class="sample-guide-item clickable" onclick="runTestChip('${escapeHtml(cmd.phrase)}', '${lang}')" title="Tap to execute this command">
        <div class="sample-guide-item-main">
          <div class="sample-guide-badge">
            <span>${cmd.icon}</span>
            <span>${escapeHtml(cmd.action)}</span>
          </div>
          <div class="sample-guide-phrase">“${escapeHtml(cmd.phrase)}”</div>
          <div class="sample-guide-meaning">${escapeHtml(cmd.meaning)}</div>
        </div>
        <div class="sample-guide-run-pill">
          <span>Tap to Run</span> <span>▶</span>
        </div>
      </div>
    `;
  }).join("");
}

let isSampleGuideOpen = true;
function toggleSampleGuide() {
  isSampleGuideOpen = !isSampleGuideOpen;
  const body = document.getElementById("sampleGuideBody");
  const btn = document.getElementById("sampleGuideToggleBtn");
  if (body) {
    body.classList.toggle("hidden", !isSampleGuideOpen);
  }
  if (btn) {
    btn.textContent = isSampleGuideOpen ? "Hide Guide ▴" : "Show Guide ▾";
  }
}

// ─── PROCESS VOICE / TEXT UTTERANCE (ZERO CHAT BUBBLES, IN-PLACE RECEIPT) ───
function runTestChip(text, lang) {
  if (lang) {
    document.getElementById("voiceLangSelect").value = lang;
    document.getElementById("liveLangLabel").textContent = lang;
    if (speechRecognition && isSessionActive) {
      speechRecognition.lang = lang;
    }
  }
  processUtterance(text);
}

function sendTextFallback() {
  const input = document.getElementById("voiceTextInput");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  processUtterance(text);
}

async function processUtterance(text) {
  if (isNoiseFragment(text)) return;
  const lang = document.getElementById("voiceLangSelect").value;

  // Offline Simulator handling
  if (!isOnline) {
    offlineQueue.push({
      id: Date.now(),
      type: "voice_query",
      text,
      preferred_lang: lang,
      role: currentRole,
      created_at: new Date().toISOString()
    });
    localStorage.setItem("kirana_offline_queue", JSON.stringify(offlineQueue));
    updateOfflineUI();
    renderVoiceReceipt({
      requires_clarification: true,
      clarification_question: `📶 Offline Mode: Command queued locally ("Pending Sync"). It will sync automatically when back online.`,
      clarification_subtitle: "Offline storage active"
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
        preferred_lang: lang,
        pending_context: pendingContext,
        role: currentRole
      })
    });
    const data = await res.json();
    pendingContext = data.requires_clarification ? data.pending_context : null;

    renderVoiceReceipt(data);
    speakTTS(data.response_text, lang, data.response_subtitle);
    await refreshAllData();
  } catch (e) {
    console.error("Voice process error", e);
  }
}

// ─── SINGLE "LATEST VOICE RECEIPT" CARD (IN-PLACE WITH 1-TAP UNDO) ───
function renderVoiceReceipt(data) {
  const container = document.getElementById("latestReceiptContainer");
  if (!container) return;

  // 1. Clarification Needed Card (Amber)
  if (data.requires_clarification) {
    const q = data.clarification_question || data.response_text || "Please provide missing details.";
    const sub = data.clarification_subtitle || (data.preferred_lang && data.preferred_lang !== "en-IN" ? "Please clarify quantity, product or amount" : "");
    container.innerHTML = `
      <div class="receipt-card receipt-clarify">
        <div class="receipt-head">
          <div class="receipt-status-wrap">
            <span class="receipt-status-title">⚠️ Needs Clarification</span>
          </div>
          <span class="badge badge-warning">Action Paused</span>
        </div>
        <div class="receipt-primary-text">${escapeHtml(q)}</div>
        ${sub ? `<div class="receipt-subtitle-text">${escapeHtml(sub)}</div>` : ""}
      </div>
    `;
    return;
  }

  // 2. Action Confirmed Card (Crisp Green with 1-Tap Undo)
  const extra = data.extra_data || data.data || {};
  const itemsSold = extra.items_sold || [];
  const itemsRestocked = extra.items_restocked || [];
  const creditEntry = extra.credit_entry;
  const paymentEntry = extra.payment_entry;
  const txId = extra.transaction_id;
  const canUndo = (extra.can_undo || txId) && txId;

  let breakdownHtml = "";
  if (itemsSold.length > 0) {
    breakdownHtml = `
      <div class="receipt-breakdown">
        ${itemsSold.map(i => {
          const cleanName = i.product.split("(")[0].trim();
          const leftNote = (i.stock_after !== null && i.stock_after !== undefined) ? ` (${i.stock_after} left)` : "";
          return `
            <div class="receipt-breakdown-row">
              <span><strong>${escapeHtml(cleanName)}</strong>: -${i.qty} ${i.unit}${leftNote}</span>
              <strong>₹${Math.round(i.subtotal)}</strong>
            </div>
          `;
        }).join("")}
        <div class="receipt-breakdown-row" style="font-weight:800;border-top:1px dashed #A6F4C5;padding-top:4px;margin-top:2px;">
          <span>Total Sale Recorded</span>
          <span>₹${Math.round(extra.total_amount || 0)}</span>
        </div>
      </div>
    `;
  } else if (itemsRestocked.length > 0) {
    breakdownHtml = `
      <div class="receipt-breakdown">
        ${itemsRestocked.map(i => {
          const cleanName = i.product.split("(")[0].trim();
          return `
            <div class="receipt-breakdown-row">
              <span><strong>${escapeHtml(cleanName)}</strong>: +${i.qty} ${i.unit} (${i.stock_after} now in stock)</span>
              <strong>Restocked</strong>
            </div>
          `;
        }).join("")}
      </div>
    `;
  } else if (creditEntry) {
    breakdownHtml = `
      <div class="receipt-breakdown">
        <div class="receipt-breakdown-row">
          <span>Customer: <strong>${escapeHtml(creditEntry.customer)}</strong></span>
          <span>+₹${Math.round(creditEntry.amount)} Udhaar</span>
        </div>
        <div class="receipt-breakdown-row" style="font-weight:700;">
          <span>Updated Total Balance:</span>
          <span>₹${Math.round(creditEntry.balance_after)}</span>
        </div>
      </div>
    `;
  } else if (paymentEntry) {
    breakdownHtml = `
      <div class="receipt-breakdown">
        <div class="receipt-breakdown-row">
          <span>Customer: <strong>${escapeHtml(paymentEntry.customer)}</strong></span>
          <span>-₹${Math.round(paymentEntry.amount)} Repaid</span>
        </div>
        <div class="receipt-breakdown-row" style="font-weight:700;">
          <span>Remaining Balance:</span>
          <span>₹${Math.round(paymentEntry.balance_after)}</span>
        </div>
      </div>
    `;
  }

  const primaryText = data.response_text || "Action completed successfully.";
  const subtitleText = data.response_subtitle || "";
  lastReceiptData = { ...data, lang: data.preferred_lang || document.getElementById("voiceLangSelect").value };

  container.innerHTML = `
    <div class="receipt-card receipt-confirmed" id="activeReceiptCard">
      <div class="receipt-head">
        <div class="receipt-status-wrap">
          <span class="receipt-status-title">✓ Recorded & Updated</span>
          <span class="receipt-saved-badge">⚡ 40s saved</span>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="receipt-listen-btn" onclick="replayReceiptAudio()" title="Replay spoken audio aloud">
            🔊 Listen
          </button>
          ${canUndo ? `
            <button class="receipt-undo-btn" onclick="undoTransaction(${txId})" title="Revert this voice action in 1 tap">
              ↶ Undo
            </button>
          ` : ""}
        </div>
      </div>
      <div class="receipt-primary-text">${escapeHtml(primaryText)}</div>
      ${subtitleText ? `<div class="receipt-subtitle-text">${escapeHtml(subtitleText)}</div>` : ""}
      ${breakdownHtml}
    </div>
  `;
}

// ─── 1-TAP UNDO TRANSACTION ───
async function undoTransaction(txId) {
  try {
    const res = await fetch(`/api/transactions/${txId}/undo?role=${currentRole}`, {
      method: "POST"
    });
    const data = await res.json();
    if (res.ok && data.success) {
      const container = document.getElementById("latestReceiptContainer");
      if (container) {
        container.innerHTML = `
          <div class="receipt-card receipt-undone">
            <div class="receipt-head">
              <span class="receipt-status-title">↶ Action Undone</span>
              <span class="badge">Reverted</span>
            </div>
            <div class="receipt-primary-text" style="color:var(--text-secondary);font-size:12px;font-weight:600;">
              ${escapeHtml(data.message || "Transaction was successfully undone. Stock and balances restored.")}
            </div>
          </div>
        `;
      }
      await refreshAllData();
      speakTTS("Action undone. Stock and customer balance restored.", document.getElementById("voiceLangSelect").value);
    } else {
      alert(data.detail || "Could not undo transaction.");
    }
  } catch (e) {
    console.error("Undo error", e);
  }
}

// ─── LIVE KIRANA COUNTER SNAPSHOT (STOCK WATCH & KHATA WATCH) ───
async function renderCounterSnapshot() {
  try {
    const res = await fetch("/api/counter-snapshot");
    if (!res.ok) return;
    const data = await res.json();

    // Card A: Stock Watch (Top 3 Low & Fast-Moving Items)
    const stockContainer = document.getElementById("stockWatchList");
    if (stockContainer && data.stock_watch) {
      if (data.stock_watch.length === 0) {
        stockContainer.innerHTML = `<div class="snapshot-empty">All items well stocked</div>`;
      } else {
        stockContainer.innerHTML = data.stock_watch.map(item => {
          const isLow = item.quantity <= item.min_stock_alert;
          const badgeClass = isLow ? "badge-low" : "badge-ok";
          const cleanName = item.name.split("(")[0].trim();
          return `
            <div class="snapshot-item flash-target clickable" id="stock-item-${item.id}" onclick="quickCheckStock('${escapeHtml(cleanName)}')" title="Tap to check stock aloud">
              <div class="snapshot-item-left">
                <span class="snapshot-item-name">${escapeHtml(cleanName)}</span>
                <span class="snapshot-item-sub">₹${Math.round(item.selling_price)}/${item.unit}</span>
              </div>
              <span class="snapshot-badge ${badgeClass}">${item.quantity} ${item.unit}</span>
            </div>
          `;
        }).join("");
      }
    }

    // Card B: Khata Watch (Top 3 Customers with Pending Udhaar)
    const khataContainer = document.getElementById("khataWatchList");
    if (khataContainer && data.khata_watch) {
      if (data.khata_watch.length === 0) {
        khataContainer.innerHTML = `<div class="snapshot-empty">No pending udhaar</div>`;
      } else {
        khataContainer.innerHTML = data.khata_watch.map(cust => {
          return `
            <div class="snapshot-item flash-target clickable" id="khata-cust-${cust.id}" onclick="quickKhataAction('${escapeHtml(cust.name)}')" title="Tap to check balance / insert customer">
              <div class="snapshot-item-left">
                <span class="snapshot-item-name">${escapeHtml(cust.name)}</span>
                <span class="snapshot-item-sub">Limit: ₹${Math.round(cust.credit_limit)}</span>
              </div>
              <span class="snapshot-badge badge-udhaar">₹${Math.round(cust.balance)}</span>
            </div>
          `;
        }).join("");
      }
    }

    // Trigger green flash animation on items
    document.querySelectorAll(".flash-target").forEach(el => {
      el.classList.add("flash-green");
      setTimeout(() => el.classList.remove("flash-green"), 1400);
    });
  } catch (e) {
    console.error("Counter snapshot error", e);
  }
}

function quickCheckStock(prodName) {
  const lang = document.getElementById("voiceLangSelect").value;
  if (lang === "kn-IN") {
    processUtterance(`${prodName} ಎಷ್ಟು ಉಳಿದಿದೆ?`);
  } else if (lang === "hi-IN") {
    processUtterance(`${prodName} kitna bacha hai?`);
  } else if (lang === "ta-IN") {
    processUtterance(`${prodName} எவ்வளவு கையிருப்பு உள்ளது?`);
  } else {
    processUtterance(`How much ${prodName} left?`);
  }
}

function quickKhataAction(custName) {
  const input = document.getElementById("voiceTextInput");
  if (input) {
    input.value = `${custName} `;
    input.focus();
  }
  const lang = document.getElementById("voiceLangSelect").value;
  if (lang === "kn-IN") {
    processUtterance(`${custName} ಅವರ ಬಾಕಿ ಎಷ್ಟು?`);
  } else if (lang === "hi-IN") {
    processUtterance(`${custName} ka hisab`);
  } else {
    processUtterance(`What is ${custName}'s balance?`);
  }
}

// ─── SPOKEN TTS READ-BACK (EXPLICIT INDIAN DIALECT / ACCENT MATCHING) ───
function speakTTS(text, lang, subtitleText) {
  if (!("speechSynthesis" in window)) {
    console.warn("speechSynthesis not supported in this browser");
    return;
  }

  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
  } catch (e) {}

  if (!text) return;

  isSpeakingTTS = true;
  if (isSessionActive && speechRecognition) {
    try { speechRecognition.stop(); } catch (e) { }
  }

  const targetLang = lang || document.getElementById("voiceLangSelect").value || "en-IN";
  const voices = window.speechSynthesis.getVoices() || [];
  const langPrefix = targetLang.split("-")[0].toLowerCase();

  // Match native voices explicitly for kn, hi, ta, en-IN
  let matchedVoice = voices.find(v => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
                     voices.find(v => v.lang.toLowerCase().startsWith(langPrefix));

  let textToSpeak = text;
  let voiceLang = targetLang;

  // If target language is kn (Kannada) or ta (Tamil), but Windows has no Kannada/Tamil voice installed:
  // Speak the English subtitle so the user actually hears the confirmation spoken aloud!
  if (!matchedVoice && (langPrefix === "kn" || langPrefix === "ta")) {
    textToSpeak = subtitleText || text;
    voiceLang = "en-IN";
    matchedVoice = voices.find(v => v.lang.toLowerCase() === "en-in") ||
                   voices.find(v => v.lang.toLowerCase().startsWith("en")) ||
                   voices[0];
  } else if (!matchedVoice) {
    matchedVoice = voices.find(v => v.lang.toLowerCase().includes("in")) ||
                   voices.find(v => v.lang.toLowerCase().startsWith("en")) ||
                   voices[0];
  }

  const utter = new SpeechSynthesisUtterance(textToSpeak);
  utter.lang = voiceLang;
  if (matchedVoice) {
    utter.voice = matchedVoice;
  }

  utter.rate = 1.0;
  utter.pitch = 1.0;

  // Visual indicator: show speaking pill on the active receipt card
  const activeReceipt = document.getElementById("activeReceiptCard");
  let speakingTag = null;
  if (activeReceipt) {
    speakingTag = document.createElement("div");
    speakingTag.className = "receipt-speaking-pill";
    speakingTag.innerHTML = `🔊 Assistant speaking aloud...`;
    activeReceipt.appendChild(speakingTag);
  }

  const cleanupSpeaking = () => {
    isSpeakingTTS = false;
    if (speakingTag && speakingTag.parentNode) {
      speakingTag.parentNode.removeChild(speakingTag);
    }
    if (isSessionActive && speechRecognition) {
      setTimeout(() => {
        if (isSessionActive && !isSpeakingTTS) {
          try {
            speechRecognition.lang = document.getElementById("voiceLangSelect").value;
            speechRecognition.start();
          } catch (e) { }
        }
      }, 350);
    }
  };

  utter.onend = cleanupSpeaking;
  utter.onerror = (e) => {
    console.warn("TTS error:", e);
    cleanupSpeaking();
  };

  try {
    window.speechSynthesis.speak(utter);
  } catch (e) {
    console.warn("speechSynthesis.speak error:", e);
    cleanupSpeaking();
  }
}

function replayReceiptAudio() {
  if (lastReceiptData) {
    speakTTS(lastReceiptData.response_text, lastReceiptData.lang || document.getElementById("voiceLangSelect").value, lastReceiptData.response_subtitle);
  }
}

// ─── INVENTORY & CSV PREVIEW ───
async function loadInventory() {
  try {
    const res = await fetch("/api/inventory");
    cachedInventory = await res.json();
    document.getElementById("stockCountBadge").textContent = cachedInventory.length;
    renderInventoryList(cachedInventory);
  } catch (e) { }
}

function filterInventoryList() {
  const q = (document.getElementById("inventorySearchInput").value || "").toLowerCase();
  const filtered = cachedInventory.filter(i =>
    i.name.toLowerCase().includes(q) ||
    (i.category || "").toLowerCase().includes(q)
  );
  renderInventoryList(filtered);
}

function renderInventoryList(items) {
  const container = document.getElementById("inventoryItemsContainer");
  if (!items || items.length === 0) {
    container.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:8px 0;">No matching inventory items.</div>`;
    return;
  }

  container.innerHTML = items.map(item => {
    const isLow = item.quantity <= item.min_stock_alert;
    return `
      <div class="list-item">
        <div>
          <div class="item-name">${escapeHtml(item.name)}</div>
          <div class="item-sub">
            ₹${item.selling_price}/${item.unit} •
            <span class="badge ${isLow ? "badge-danger" : "badge-success"}">
              ${item.quantity} ${item.unit} ${isLow ? "(LOW)" : "in stock"}
            </span>
          </div>
        </div>
        <button class="btn btn-danger" style="padding:4px 8px;font-size:11px;" onclick="deleteItem(${item.id})">
          🗑️
        </button>
      </div>
    `;
  }).join("");
}

async function deleteItem(id) {
  const res = await fetch(`/api/inventory/${id}?role=${currentRole}`, { method: "DELETE" });
  const data = await res.json();
  if (data.queued) {
    alert(`🛡️ Staff Guardrail: Action queued for Owner Approval.`);
  }
  refreshAllData();
}

async function uploadCsvPreview() {
  const input = document.getElementById("csvFileInput");
  if (!input.files || input.files.length === 0) {
    return alert("Please select a CSV file first.");
  }

  const fd = new FormData();
  fd.append("file", input.files[0]);

  try {
    const res = await fetch("/api/inventory/csv-preview", { method: "POST", body: fd });
    const data = await res.json();
    currentCsvPreview = data;

    const box = document.getElementById("csvPreviewBox");
    box.classList.remove("hidden");
    box.innerHTML = `
      <div class="alert-card important" style="margin-bottom:8px;">
        <span class="alert-icon">📄</span>
        <div class="alert-content">
          <div class="alert-title">Preview: ${data.total_rows_parsed} rows parsed</div>
          <div class="alert-detail">${data.anomalies_detected} pricing or cost anomalies flagged.</div>
        </div>
      </div>
      <button class="btn btn-success" style="width:100%;" onclick="confirmCsvImport()">
        ✓ Owner Confirm & Merge Stock
      </button>
    `;
  } catch (e) {
    alert("Error reading CSV file.");
  }
}

async function confirmCsvImport() {
  if (currentRole === "staff") {
    return alert("🛡️ Staff Guardrail: Only the Owner can approve CSV stock imports.");
  }
  if (!currentCsvPreview) return;

  try {
    const res = await fetch("/api/inventory/csv-confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: currentCsvPreview.preview_rows || currentCsvPreview.items || [],
        role: currentRole
      })
    });
    const d = await res.json();
    alert(d.message || "CSV merged successfully!");
    document.getElementById("csvPreviewBox").classList.add("hidden");
    refreshAllData();
  } catch (e) {
    alert("Error merging CSV.");
  }
}

// ─── CUSTOMER KHATA & SIMULATED UPI ───
async function loadCustomers() {
  try {
    const res = await fetch("/api/customers");
    cachedCustomers = await res.json();
    document.getElementById("khataCountBadge").textContent = cachedCustomers.length;

    const total = cachedCustomers.reduce((acc, c) => acc + (c.balance || 0), 0);
    document.getElementById("totalKhataOutstanding").textContent = `₹${Math.round(total)}`;

    renderCustomersList(cachedCustomers);
  } catch (e) { }
}

function renderCustomersList(customers) {
  const container = document.getElementById("customersContainer");
  if (!customers || customers.length === 0) {
    container.innerHTML = `<div class="card"><div style="font-size:12px;color:var(--text-muted);">No credit accounts.</div></div>`;
    return;
  }

  container.innerHTML = customers.map(c => `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
        <div>
          <div style="font-size:14px;font-weight:700;">${escapeHtml(c.name)}</div>
          <div style="font-size:11px;color:var(--text-secondary);">
            Limit: ₹${c.credit_limit} ${c.is_overdue ? '• <span class="badge badge-danger">OVERDUE</span>' : ""}
          </div>
        </div>
        <div style="font-size:17px;font-weight:800;color:${c.balance > 0 ? "var(--danger)" : "var(--success)"};">
          ₹${Math.round(c.balance)}
        </div>
      </div>

      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn btn-success" style="padding:5px 9px;font-size:11px;" onclick="recordCustomerPayment(${c.id}, '${escapeHtml(c.name)}')">
          💵 Record Payment
        </button>
        <button class="btn btn-outline" style="padding:5px 9px;font-size:11px;" onclick="simulateUpiCheck(${c.id}, ${Math.max(100, c.balance || 100)})">
          📲 Verify UPI (Simulated)
        </button>
        <button class="btn btn-outline" style="padding:5px 9px;font-size:11px;" onclick="editCreditLimit(${c.id}, ${c.credit_limit})">
          ✏️ Limit
        </button>
      </div>
    </div>
  `).join("");
}

async function recordCustomerPayment(id, name) {
  const amt = prompt(`Enter repayment amount received from ${name} (₹):`, "200");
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

async function simulateUpiCheck(customerId, amount) {
  if (!isOnline) {
    return alert("📶 Offline Mode: Live UPI verification disabled while offline.");
  }
  const res = await fetch("/api/upi/simulate-check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer_id: customerId, amount })
  });
  const d = await res.json();
  openModal(`
    <h3 style="font-size:15px;font-weight:800;margin-bottom:8px;color:var(--primary);">📲 Simulated UPI Payment Check</h3>
    <div class="alert-card important" style="margin-bottom:12px;">
      <span class="alert-icon">⚠️</span>
      <div class="alert-content">
        <div class="alert-title">${d.disclaimer}</div>
      </div>
    </div>
    <div style="font-size:12px;line-height:1.6;color:var(--text-secondary);margin-bottom:14px;">
      <div><strong>Status:</strong> ${d.status}</div>
      <div><strong>Mock UTR:</strong> <code>${d.transaction_id}</code></div>
      <div><strong>Customer:</strong> ${escapeHtml(d.customer_name)}</div>
      <div><strong>Amount:</strong> ₹${d.requested_amount}</div>
      <div><strong>Payer VPA:</strong> ${d.payer_vpa}</div>
    </div>
    <button class="btn btn-primary" style="width:100%;" onclick="closeModal()">Close</button>
  `);
}

async function editCreditLimit(id, current) {
  const val = prompt("Enter new credit limit (₹):", current);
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

// ─── APPROVALS & AUDIT LOG ───
async function loadApprovals() {
  try {
    const res = await fetch("/api/approvals");
    const items = await res.json();
    const pending = items.filter(i => i.status === "pending");
    document.getElementById("pendingApprovalsBadge").textContent = `${pending.length} Pending`;

    const container = document.getElementById("approvalsListContainer");
    if (!items || items.length === 0) {
      container.innerHTML = `<div style="font-size:12px;color:var(--text-muted);">No pending approval requests.</div>`;
      return;
    }

    container.innerHTML = items.map(item => `
      <div class="list-item">
        <div>
          <div class="item-name">${escapeHtml(item.action_type)} <span class="badge ${item.status === "pending" ? "badge-warning" : "badge-success"}">${item.status}</span></div>
          <div class="item-sub">${escapeHtml(item.note || "")}</div>
        </div>
        ${item.status === "pending" ? `
          <div style="display:flex;gap:4px;">
            <button class="btn btn-success" style="padding:4px 8px;" onclick="decideApproval(${item.id}, 'approve')">✓</button>
            <button class="btn btn-danger" style="padding:4px 8px;" onclick="decideApproval(${item.id}, 'reject')">✕</button>
          </div>
        ` : ""}
      </div>
    `).join("");
  } catch (e) { }
}

async function decideApproval(id, decision) {
  if (currentRole !== "owner") {
    return alert("🛡️ Only the Owner can approve or reject queued actions.");
  }
  const res = await fetch("/api/approvals/decide", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ approval_id: id, decision, role: currentRole })
  });
  const data = await res.json();
  alert(data.message || "Approval processed.");
  refreshAllData();
}

async function loadAuditLogs() {
  try {
    const res = await fetch("/api/audit-logs?limit=20");
    const logs = await res.json();
    const container = document.getElementById("auditLogContainer");
    if (!logs || logs.length === 0) {
      container.innerHTML = `<div style="font-size:12px;color:var(--text-muted);">No activity recorded.</div>`;
      return;
    }

    container.innerHTML = logs.map(l => `
      <div class="list-item">
        <div>
          <div class="item-name">${escapeHtml(l.action)} • <span class="badge badge-primary">${l.role}</span></div>
          <div class="item-sub">${escapeHtml(l.details || "")} • ${formatTime(l.timestamp)}</div>
        </div>
        <span class="badge badge-success">${l.status}</span>
      </div>
    `).join("");
  } catch (e) { }
}

// ─── MODALS ───
function openModal(html) {
  document.getElementById("modalContent").innerHTML = html;
  document.getElementById("modalOverlay").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modalOverlay").classList.add("hidden");
}

function openAddProductModal() {
  openModal(`
    <h3 style="font-size:15px;font-weight:800;margin-bottom:12px;">📦 Add Inventory Product</h3>
    <div class="form-group">
      <label class="form-label">Product Name</label>
      <input id="newProdName" class="form-input" placeholder="e.g. Nandini Curd 500ml" />
    </div>
    <div class="form-group">
      <label class="form-label">Quantity & Unit</label>
      <div style="display:flex;gap:6px;">
        <input id="newProdQty" type="number" class="form-input" value="10" />
        <input id="newProdUnit" class="form-input" value="packet" />
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Selling Price (₹)</label>
      <input id="newProdPrice" type="number" class="form-input" value="30" />
    </div>
    <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitNewProduct()">Save Product</button>
    </div>
  `);
}

async function submitNewProduct() {
  const payload = {
    name: document.getElementById("newProdName").value.trim(),
    quantity: parseFloat(document.getElementById("newProdQty").value || 0),
    unit: document.getElementById("newProdUnit").value.trim() || "pcs",
    selling_price: parseFloat(document.getElementById("newProdPrice").value || 0),
    category: "General"
  };
  if (!payload.name) return alert("Product name is required.");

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
    <h3 style="font-size:15px;font-weight:800;margin-bottom:12px;">📒 New Customer Khata</h3>
    <div class="form-group">
      <label class="form-label">Customer Name</label>
      <input id="newCustName" class="form-input" placeholder="e.g. Anand Gowda" />
    </div>
    <div class="form-group">
      <label class="form-label">Phone Number</label>
      <input id="newCustPhone" class="form-input" placeholder="9876543210" />
    </div>
    <div class="form-group">
      <label class="form-label">Credit Limit (₹)</label>
      <input id="newCustLimit" type="number" class="form-input" value="2000" />
    </div>
    <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitNewCustomer()">Create Khata</button>
    </div>
  `);
}

async function submitNewCustomer() {
  const payload = {
    name: document.getElementById("newCustName").value.trim(),
    phone: document.getElementById("newCustPhone").value.trim(),
    credit_limit: parseFloat(document.getElementById("newCustLimit").value || 2000)
  };
  if (!payload.name) return alert("Customer name is required.");

  await fetch(`/api/customers?role=${currentRole}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  closeModal();
  refreshAllData();
}

// ─── UTILITIES ───
function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch { return ""; }
}
