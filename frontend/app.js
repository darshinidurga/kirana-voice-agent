/**
 * KiranaVoice Frontend Core Application
 * Mobile-First, Multilingual Voice Assistant & Store Operations
 */

// Global State
let currentRole = "owner"; // "owner" or "staff"
let isOnline = true;
let pendingOfflineQueue = [];
let pendingVoiceContext = null;
let isListening = false;
let autoListenNextTurn = false;
let currentUtterance = null;
let speechRecognitionInstance = null;
let inventoryList = [];
let customerList = [];
let activeTab = "voice";

// Initialize Application on Page Load
document.addEventListener("DOMContentLoaded", async () => {
  // Init Lucide Icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // Load offline queue from localStorage
  loadOfflineQueue();

  // Load system status and shop settings
  await fetchSystemStatus();
  await refreshDashboard();
  await refreshInventory();
  await refreshCustomers();
  await refreshApprovalsAndAudit();

  // Setup Web Speech API
  initWebSpeech();

  // Bind Auto-Listen Toggle
  const autoToggle = document.getElementById("autoListenToggle");
  if (autoToggle) {
    autoToggle.addEventListener("change", (e) => {
      autoListenNextTurn = e.target.checked;
    });
  }
});

// ==========================================
// NAVIGATION & TABS
// ==========================================

function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll(".tab-content").forEach(el => el.classList.add("hidden"));
  document.querySelectorAll(".nav-tab").forEach(el => {
    el.classList.remove("border-amber-500", "text-amber-400", "bg-slate-800/40");
    el.classList.add("border-transparent", "text-slate-400");
  });

  const targetTab = document.getElementById(`tab-${tabId}`);
  const targetBtn = document.getElementById(`tabBtn-${tabId}`);
  if (targetTab) targetTab.classList.remove("hidden");
  if (targetBtn) {
    targetBtn.classList.add("border-amber-500", "text-amber-400", "bg-slate-800/40");
    targetBtn.classList.remove("border-transparent", "text-slate-400");
  }

  if (window.lucide) window.lucide.createIcons();

  // Tab specific refreshes
  if (tabId === "dashboard") refreshDashboard();
  if (tabId === "inventory") refreshInventory();
  if (tabId === "khata") refreshCustomers();
  if (tabId === "approvals") refreshApprovalsAndAudit();
}

// ==========================================
// ROLE SWITCHER (OWNER VS STAFF)
// ==========================================

function setRole(role) {
  currentRole = role;
  const ownerBtn = document.getElementById("roleOwnerBtn");
  const staffBtn = document.getElementById("roleStaffBtn");
  const activeRoleLabel = document.getElementById("activeRoleLabel");

  if (role === "owner") {
    ownerBtn.className = "px-2.5 py-1 rounded-md font-semibold transition-all bg-amber-500 text-slate-950 shadow-sm flex items-center gap-1";
    staffBtn.className = "px-2.5 py-1 rounded-md font-semibold transition-all text-slate-400 hover:text-white flex items-center gap-1";
    if (activeRoleLabel) activeRoleLabel.textContent = "Owner";
  } else {
    staffBtn.className = "px-2.5 py-1 rounded-md font-semibold transition-all bg-amber-500 text-slate-950 shadow-sm flex items-center gap-1";
    ownerBtn.className = "px-2.5 py-1 rounded-md font-semibold transition-all text-slate-400 hover:text-white flex items-center gap-1";
    if (activeRoleLabel) activeRoleLabel.textContent = "Staff";
  }

  // Refresh UI elements that change per role
  refreshInventoryTable();
  refreshApprovalsAndAudit();
}

// ==========================================
// OFFLINE-FIRST SIMULATOR & SYNC
// ==========================================

function toggleOnlineMode() {
  isOnline = !isOnline;
  const toggleBtn = document.getElementById("onlineToggleBtn");
  const toggleText = document.getElementById("onlineToggleText");
  const offlineBanner = document.getElementById("offlineBanner");

  if (isOnline) {
    toggleBtn.className = "px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all bg-emerald-950/40 border-emerald-500/40 text-emerald-400";
    toggleText.textContent = "Online";
    offlineBanner.classList.add("hidden");

    // Automatically sync offline queue
    syncOfflineQueue();
  } else {
    toggleBtn.className = "px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all bg-orange-950/60 border-orange-500/60 text-orange-400";
    toggleText.textContent = "Offline Simulator";
    offlineBanner.classList.remove("hidden");
  }
}

function loadOfflineQueue() {
  try {
    const raw = localStorage.getItem("kirana_offline_queue");
    if (raw) pendingOfflineQueue = JSON.parse(raw);
  } catch (e) {
    pendingOfflineQueue = [];
  }
}

function saveOfflineQueue() {
  localStorage.setItem("kirana_offline_queue", JSON.stringify(pendingOfflineQueue));
}

function queueOfflineAction(actionType, payload) {
  const item = {
    id: `off-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    action_type: actionType,
    payload: payload,
    role: currentRole,
    client_timestamp: new Date().toISOString()
  };
  pendingOfflineQueue.push(item);
  saveOfflineQueue();
  alert(`Action queued locally [Pending Sync]: ${actionType}. Will sync when reconnected online.`);
}

async function syncOfflineQueue() {
  if (pendingOfflineQueue.length === 0) return;

  try {
    const res = await fetch("/api/sync/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actions: pendingOfflineQueue })
    });
    const data = await res.json();
    if (data.success) {
      pendingOfflineQueue = [];
      saveOfflineQueue();
      refreshDashboard();
      refreshInventory();
      refreshCustomers();
      refreshApprovalsAndAudit();
      alert(`Successfully synchronized ${data.synced_count} offline actions with store database!`);
    }
  } catch (err) {
    console.error("Offline sync error:", err);
  }
}

// ==========================================
// SYSTEM STATUS & DEMO RESET
// ==========================================

async function fetchSystemStatus() {
  try {
    const res = await fetch("/api/status");
    const data = await res.json();
    if (data.settings) {
      const headerShopName = document.getElementById("headerShopName");
      const headerShopLocation = document.getElementById("headerShopLocation");
      if (headerShopName && data.settings.shop_name) headerShopName.textContent = data.settings.shop_name;
      if (headerShopLocation && data.settings.location) headerShopLocation.textContent = data.settings.location;

      const setShopName = document.getElementById("settingShopName");
      const setOwnerName = document.getElementById("settingOwnerName");
      const setLocation = document.getElementById("settingLocation");
      const setUpiVpa = document.getElementById("settingUpiVpa");
      const setDefaultLang = document.getElementById("settingDefaultLang");

      if (setShopName) setShopName.value = data.settings.shop_name || "";
      if (setOwnerName) setOwnerName.value = data.settings.owner_name || "";
      if (setLocation) setLocation.value = data.settings.location || "";
      if (setUpiVpa) setUpiVpa.value = data.settings.upi_vpa || "";
      if (setDefaultLang) setDefaultLang.value = data.settings.default_language || "kn-IN";
    }

    if (data.engine) {
      const engineText = document.getElementById("engineStatusText");
      if (engineText) engineText.textContent = data.engine.mode;
    }
  } catch (e) {
    console.error("Error loading status:", e);
  }
}

async function confirmResetDemo() {
  if (confirm("Reset demo database? This will restore all default Kirana inventory, customer khata balances, and past transactions.")) {
    try {
      const res = await fetch("/api/demo/reset", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        alert("Demo database has been successfully restored to pristine state!");
        await refreshDashboard();
        await refreshInventory();
        await refreshCustomers();
        await refreshApprovalsAndAudit();
      }
    } catch (e) {
      alert("Error resetting demo database.");
    }
  }
}

// ==========================================
// WEB SPEECH API & VOICE ASSISTANT
// ==========================================

function initWebSpeech() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    console.warn("Web Speech API not supported in this browser. Text input fallback available.");
    return;
  }

  speechRecognitionInstance = new SpeechRecognition();
  speechRecognitionInstance.continuous = false;
  speechRecognitionInstance.interimResults = false;

  speechRecognitionInstance.onstart = () => {
    isListening = true;
    updateMicUI(true);
  };

  speechRecognitionInstance.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    handleVoiceUtterance(transcript);
  };

  speechRecognitionInstance.onerror = (event) => {
    console.warn("Speech recognition error:", event.error);
    isListening = false;
    updateMicUI(false);
  };

  speechRecognitionInstance.onend = () => {
    isListening = false;
    updateMicUI(false);
  };
}

function toggleSpeechRecognition() {
  if (!speechRecognitionInstance) {
    alert("Speech recognition is not supported in this browser. Please use the text input fallback or sample chips!");
    return;
  }

  if (isListening) {
    speechRecognitionInstance.stop();
  } else {
    // Stop any ongoing TTS audio
    stopTTS();

    const langSelect = document.getElementById("voiceLanguageSelect");
    speechRecognitionInstance.lang = langSelect ? langSelect.value : "kn-IN";
    try {
      speechRecognitionInstance.start();
    } catch (e) {
      console.warn("Could not start recognition:", e);
    }
  }
}

function updateMicUI(listening) {
  const micBtn = document.getElementById("micBtn");
  const micLabel = document.getElementById("micLabel");
  const micStatus = document.getElementById("micStatusText");

  if (listening) {
    micBtn.classList.add("is-listening", "glow-amber");
    micLabel.textContent = "Listening...";
    micStatus.textContent = "Listening to Kirana voice command...";
    micStatus.className = "text-sm font-bold text-amber-400 animate-pulse";
  } else {
    micBtn.classList.remove("is-listening", "glow-amber");
    micLabel.textContent = "Tap to Speak";
    micStatus.textContent = "Ready for voice command";
    micStatus.className = "text-sm font-semibold text-slate-300";
  }
}

function simulateQuery(text) {
  stopTTS();
  handleVoiceUtterance(text);
}

function handleTextSubmit(e) {
  e.preventDefault();
  const input = document.getElementById("voiceTextInput");
  if (!input || !input.value.trim()) return;
  const text = input.value.trim();
  input.value = "";
  stopTTS();
  handleVoiceUtterance(text);
}

async function handleVoiceUtterance(text) {
  appendUserMessage(text);

  const langSelect = document.getElementById("voiceLanguageSelect");
  const selectedLang = langSelect ? langSelect.value : "en-IN";

  // If in offline mode, queue simple sales/credit or notify
  if (!isOnline) {
    const fallbackResponse = `[Offline Mode] Recorded speech locally: "${text}". Queued for sync when online.`;
    appendAssistantMessage({
      intent: "offline_queued",
      confidence: 0.9,
      response_text: fallbackResponse,
      action_executed: true,
      requires_clarification: false
    });
    queueOfflineAction("voice_utterance", { text: text });
    speakTTS(fallbackResponse, selectedLang);
    return;
  }

  try {
    const payload = {
      text: text,
      language: selectedLang,
      role: currentRole,
      pending_context: pendingVoiceContext
    };

    const res = await fetch("/api/voice/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    // Check if clarification is required (Never guess bad data!)
    if (data.requires_clarification) {
      pendingVoiceContext = data.pending_context;
      showClarificationPrompt(data);
    } else {
      pendingVoiceContext = null;
      hideClarificationPrompt();
    }

    appendAssistantMessage(data);

    // Speak audio read-back
    if (data.response_text) {
      speakTTS(data.response_text, selectedLang, () => {
        // If hands-free multi-turn is on, re-activate mic after speaking
        if (autoListenNextTurn && !isListening) {
          setTimeout(() => toggleSpeechRecognition(), 600);
        }
      });
    }

    // Refresh background data if action modified database
    if (data.action_executed) {
      refreshDashboard();
      refreshInventory();
      refreshCustomers();
      refreshApprovalsAndAudit();
    }
  } catch (err) {
    console.error("Voice processing error:", err);
    appendAssistantMessage({
      intent: "error",
      confidence: 0.0,
      response_text: "Connection error communicating with KiranaVoice engine. Please retry.",
      action_executed: false
    });
  }
}

// ==========================================
// CONVERSATION FEED RENDERING
// ==========================================

function appendUserMessage(text) {
  const container = document.getElementById("voiceFeedContainer");
  const msgDiv = document.createElement("div");
  msgDiv.className = "flex justify-end gap-2";
  msgDiv.innerHTML = `
    <div class="bg-amber-500 text-slate-950 rounded-2xl rounded-tr-none px-4 py-2.5 max-w-sm text-xs font-semibold shadow-md">
      ${escapeHtml(text)}
    </div>
    <div class="w-7 h-7 rounded-full bg-slate-700 text-slate-300 font-bold flex items-center justify-center flex-shrink-0 text-xs">
      You
    </div>
  `;
  container.appendChild(msgDiv);
  container.scrollTop = container.scrollHeight;
}

function appendAssistantMessage(data) {
  const container = document.getElementById("voiceFeedContainer");
  const msgDiv = document.createElement("div");
  msgDiv.className = "flex gap-2.5";

  let entitiesHtml = "";
  if (data.entities && Object.keys(data.entities).length > 0) {
    const chips = [];
    if (data.entities.product) chips.push(`<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">📦 ${data.entities.product}</span>`);
    if (data.entities.quantity) chips.push(`<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">🔢 Qty: ${data.entities.quantity} ${data.entities.unit || ''}</span>`);
    if (data.entities.amount) chips.push(`<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">₹ Amount: ${data.entities.amount}</span>`);
    if (data.entities.customer) chips.push(`<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-300">👤 ${data.entities.customer}</span>`);
    entitiesHtml = `<div class="flex flex-wrap gap-1 mt-2 text-[10px] font-mono">${chips.join("")}</div>`;
  }

  const confidencePct = Math.round((data.confidence || 0.95) * 100);

  msgDiv.innerHTML = `
    <div class="w-8 h-8 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center flex-shrink-0 text-xs shadow-md">
      KV
    </div>
    <div class="bg-slate-800/90 border border-slate-700 rounded-2xl rounded-tl-none p-3 max-w-md text-xs leading-relaxed text-slate-200 shadow-md">
      <div class="flex items-center justify-between gap-2 mb-1">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${data.requires_clarification ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'}">
          ${data.intent || 'Response'}
        </span>
        <span class="text-[10px] text-slate-400 font-mono">${confidencePct}% Confidence</span>
      </div>
      
      <p class="font-medium text-white">${escapeHtml(data.response_text || '')}</p>
      ${entitiesHtml}
    </div>
  `;

  container.appendChild(msgDiv);
  container.scrollTop = container.scrollHeight;
  if (window.lucide) window.lucide.createIcons();
}

function showClarificationPrompt(data) {
  const card = document.getElementById("clarificationCard");
  const qText = document.getElementById("clarificationQuestionText");
  const optionsContainer = document.getElementById("quickClarificationOptions");
  if (!card || !qText || !optionsContainer) return;

  qText.textContent = data.clarification_question || "Please clarify the missing detail:";
  optionsContainer.innerHTML = "";

  // Suggest relevant quick reply chips based on field needed
  const field = data.pending_context ? data.pending_context.field : "";
  let quickPicks = [];
  if (field === "quantity_or_amount") {
    quickPicks = ["1 packet", "2 packets", "500 ml", "1 kg", "₹50", "₹100"];
  } else if (field === "customer") {
    quickPicks = ["Ramesh Kumar", "Suresh Gowda", "Lakshmi Amma", "Anita Patel"];
  } else if (field === "product") {
    quickPicks = ["Nandini Milk", "Aashirvaad Atta", "Fortune Oil", "Sugar (1kg)"];
  } else {
    quickPicks = ["1 packet", "₹200", "Ramesh Kumar"];
  }

  quickPicks.forEach(val => {
    const btn = document.createElement("button");
    btn.className = "px-2.5 py-1 text-xs rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition-all";
    btn.textContent = val;
    btn.onclick = () => {
      handleVoiceUtterance(val);
    };
    optionsContainer.appendChild(btn);
  });

  card.classList.remove("hidden");
}

function hideClarificationPrompt() {
  const card = document.getElementById("clarificationCard");
  if (card) card.classList.add("hidden");
}

function clearVoiceHistory() {
  const container = document.getElementById("voiceFeedContainer");
  if (container) {
    container.innerHTML = `
      <div class="flex gap-3">
        <div class="w-8 h-8 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center flex-shrink-0 text-xs">KV</div>
        <div class="bg-slate-800/80 border border-slate-700 rounded-2xl rounded-tl-none p-3.5 max-w-lg text-xs leading-relaxed text-slate-200 shadow-md">
          <p class="font-semibold text-amber-400 mb-1">Feed cleared.</p>
          <p>Ready for your next shop floor instruction.</p>
        </div>
      </div>
    `;
  }
}

// ==========================================
// SPOKEN TTS AUDIO & INTERRUPT CONTROL
// ==========================================

function speakTTS(text, lang = "en-IN", onComplete = null) {
  if (!window.speechSynthesis) return;

  stopTTS();

  currentUtterance = new SpeechSynthesisUtterance(text);
  currentUtterance.lang = lang;
  currentUtterance.rate = 1.0;
  currentUtterance.pitch = 1.0;

  const ttsBanner = document.getElementById("ttsStatusBanner");
  if (ttsBanner) ttsBanner.classList.remove("hidden");

  currentUtterance.onend = () => {
    if (ttsBanner) ttsBanner.classList.add("hidden");
    currentUtterance = null;
    if (onComplete) onComplete();
  };

  currentUtterance.onerror = () => {
    if (ttsBanner) ttsBanner.classList.add("hidden");
    currentUtterance = null;
  };

  window.speechSynthesis.speak(currentUtterance);
}

function stopTTS() {
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  const ttsBanner = document.getElementById("ttsStatusBanner");
  if (ttsBanner) ttsBanner.classList.add("hidden");
  currentUtterance = null;
}

// ==========================================
// DASHBOARD & SMART ALERTS
// ==========================================

async function refreshDashboard() {
  try {
    const res = await fetch("/api/dashboard/summary");
    const data = await res.json();

    document.getElementById("dashTodaySales").textContent = `₹${data.today_sales.toLocaleString('en-IN')}`;
    document.getElementById("dashSalesCount").textContent = data.sales_transactions_count;
    document.getElementById("dashTodayExpenses").textContent = `₹${data.today_expenses.toLocaleString('en-IN')}`;
    document.getElementById("dashEstProfit").textContent = `₹${data.estimated_gross_profit.toLocaleString('en-IN')}`;
    document.getElementById("dashLowStockCount").textContent = data.low_stock_count;
    document.getElementById("dashOverdueCredit").textContent = `₹${data.overdue_credit_total.toLocaleString('en-IN')}`;

    // Render smart alerts
    const alertsContainer = document.getElementById("smartAlertsContainer");
    alertsContainer.innerHTML = "";

    if (data.smart_alerts && data.smart_alerts.length > 0) {
      data.smart_alerts.forEach(alertItem => {
        let badgeClass = "badge-info";
        let iconName = "info";
        if (alertItem.severity === "Critical") {
          badgeClass = "badge-critical";
          iconName = "alert-circle";
        } else if (alertItem.severity === "Important") {
          badgeClass = "badge-important";
          iconName = "alert-triangle";
        }

        const div = document.createElement("div");
        div.className = "flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-xs";
        div.innerHTML = `
          <div class="flex items-start gap-2.5">
            <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase ${badgeClass} mt-0.5">
              ${alertItem.severity}
            </span>
            <div>
              <div class="font-bold text-white">${escapeHtml(alertItem.title)}</div>
              <div class="text-slate-400 mt-0.5">${escapeHtml(alertItem.description)}</div>
            </div>
          </div>
          <button onclick="handleAlertAction('${alertItem.action_text}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold text-[11px] whitespace-nowrap">
            ${escapeHtml(alertItem.action_text)}
          </button>
        `;
        alertsContainer.appendChild(div);
      });
    }

    if (window.lucide) window.lucide.createIcons();
  } catch (err) {
    console.error("Dashboard refresh error:", err);
  }
}

function handleAlertAction(action) {
  if (action === "Check Inventory" || action === "Inspect Expiries") {
    switchTab("inventory");
  } else if (action === "View Khata Ledger") {
    switchTab("khata");
  } else if (action === "Try Mic") {
    switchTab("voice");
    toggleSpeechRecognition();
  }
}

// ==========================================
// INVENTORY & CSV IMPORT
// ==========================================

async function refreshInventory() {
  try {
    const res = await fetch("/api/inventory");
    inventoryList = await res.json();
    refreshInventoryTable();
  } catch (e) {
    console.error("Inventory fetch error:", e);
  }
}

let lowStockFilterActive = false;

function toggleLowStockFilter() {
  lowStockFilterActive = !lowStockFilterActive;
  const btn = document.getElementById("lowStockFilterBtn");
  if (lowStockFilterActive) {
    btn.className = "px-3 py-2 rounded-xl border border-amber-500 bg-amber-950/40 text-xs font-semibold text-amber-300 flex items-center gap-1.5 transition-all";
  } else {
    btn.className = "px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-300 hover:text-white flex items-center gap-1.5 transition-all";
  }
  refreshInventoryTable();
}

function filterInventory() {
  refreshInventoryTable();
}

function refreshInventoryTable() {
  const tbody = document.getElementById("inventoryTableBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const searchInput = document.getElementById("inventorySearchInput");
  const query = searchInput ? searchInput.value.toLowerCase().trim() : "";

  const filtered = inventoryList.filter(item => {
    if (lowStockFilterActive && item.quantity > item.min_stock_alert) return false;
    if (query) {
      const matchName = item.name.toLowerCase().includes(query);
      const matchLocal = item.local_name && item.local_name.toLowerCase().includes(query);
      const matchCat = item.category.toLowerCase().includes(query);
      return matchName || matchLocal || matchCat;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-slate-500">No inventory items matched your criteria.</td></tr>`;
    return;
  }

  filtered.forEach(item => {
    const isLow = item.quantity <= item.min_stock_alert;
    const tr = document.createElement("tr");
    tr.className = "hover:bg-slate-800/40 transition-colors";

    tr.innerHTML = `
      <td class="p-3">
        <div class="font-bold text-white">${escapeHtml(item.name)}</div>
        ${item.local_name ? `<div class="text-[11px] text-amber-400/90 font-medium">${escapeHtml(item.local_name)}</div>` : ''}
      </td>
      <td class="p-3 text-slate-400 font-medium">${escapeHtml(item.category)}</td>
      <td class="p-3 font-extrabold ${isLow ? 'text-amber-400' : 'text-slate-100'}">
        ${item.quantity} ${escapeHtml(item.unit)}
      </td>
      <td class="p-3 text-slate-400 font-mono">₹${item.cost_price.toFixed(1)}</td>
      <td class="p-3 font-bold text-emerald-400 font-mono">₹${item.selling_price.toFixed(1)}</td>
      <td class="p-3">
        ${isLow 
          ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse">Low Stock</span>`
          : `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">In Stock</span>`
        }
      </td>
      <td class="p-3 text-right">
        <div class="flex items-center justify-end gap-1.5">
          <button onclick="editInventoryItem(${item.id})" title="Edit" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300">
            <i data-lucide="edit-2" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="deleteInventoryItem(${item.id})" title="${currentRole === 'staff' ? 'Queue for Owner Deletion' : 'Delete Item'}" class="p-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900 border border-rose-800/50 text-rose-300">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (window.lucide) window.lucide.createIcons();
}

function openAddItemModal() {
  document.getElementById("itemModalTitle").textContent = "Add Inventory Item";
  document.getElementById("itemForm").reset();
  document.getElementById("itemId").value = "";
  openModal("itemModal");
}

function editInventoryItem(id) {
  const item = inventoryList.find(i => i.id === id);
  if (!item) return;

  document.getElementById("itemModalTitle").textContent = "Edit Inventory Item";
  document.getElementById("itemId").value = item.id;
  document.getElementById("itemName").value = item.name;
  document.getElementById("itemLocalName").value = item.local_name || "";
  document.getElementById("itemQty").value = item.quantity;
  document.getElementById("itemUnit").value = item.unit;
  document.getElementById("itemCostPrice").value = item.cost_price;
  document.getElementById("itemSellingPrice").value = item.selling_price;
  document.getElementById("itemMinAlert").value = item.min_stock_alert;
  document.getElementById("itemCategory").value = item.category;

  openModal("itemModal");
}

async function submitInventoryItem(e) {
  e.preventDefault();
  const id = document.getElementById("itemId").value;
  const payload = {
    id: id ? parseInt(id) : null,
    name: document.getElementById("itemName").value.trim(),
    local_name: document.getElementById("itemLocalName").value.trim(),
    quantity: parseFloat(document.getElementById("itemQty").value),
    unit: document.getElementById("itemUnit").value.trim(),
    cost_price: parseFloat(document.getElementById("itemCostPrice").value),
    selling_price: parseFloat(document.getElementById("itemSellingPrice").value),
    min_stock_alert: parseFloat(document.getElementById("itemMinAlert").value),
    category: document.getElementById("itemCategory").value.trim()
  };

  try {
    const res = await fetch(`/api/inventory/add?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.success) {
      closeModal("itemModal");
      refreshInventory();
      refreshDashboard();
      refreshApprovalsAndAudit();
    }
  } catch (err) {
    alert("Error saving inventory item.");
  }
}

async function deleteInventoryItem(id) {
  const item = inventoryList.find(i => i.id === id);
  const promptText = currentRole === "staff"
    ? `Staff Role: Deleting '${item.name}' requires Owner Approval. Queue this deletion request?`
    : `Are you sure you want to permanently delete '${item.name}' from inventory?`;

  if (confirm(promptText)) {
    try {
      const res = await fetch(`/api/inventory/${id}?role=${currentRole}`, { method: "DELETE" });
      const data = await res.json();
      alert(data.message);
      refreshInventory();
      refreshDashboard();
      refreshApprovalsAndAudit();
    } catch (err) {
      alert("Error deleting item.");
    }
  }
}

// ==========================================
// CSV IMPORT FLOW & ANOMALY PREVIEW
// ==========================================

let parsedCSVData = null;

async function loadSampleWholesalerCSV() {
  try {
    const res = await fetch("/static/sample_inventory.csv");
    let text = "";
    if (res.ok) {
      text = await res.text();
    } else {
      // Direct root fetch
      const res2 = await fetch("/sample_inventory.csv");
      text = await res2.text();
    }
    await processCSVContent(text, "sample_inventory.csv");
  } catch (err) {
    alert("Could not load sample CSV file. Please use 'Upload CSV File' button.");
  }
}

function handleCSVUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    await processCSVContent(e.target.result, file.name);
  };
  reader.readAsText(file);
}

async function processCSVContent(csvText, fileName) {
  const blob = new Blob([csvText], { type: "text/csv" });
  const formData = new FormData();
  formData.append("file", blob, fileName);

  try {
    const res = await fetch("/api/inventory/csv-preview", {
      method: "POST",
      body: formData
    });
    parsedCSVData = await res.json();

    if (parsedCSVData.error) {
      alert(`CSV Error: ${parsedCSVData.error}`);
      return;
    }

    renderCSVPreviewCard(parsedCSVData);
  } catch (err) {
    alert("Error analyzing CSV content.");
  }
}

function renderCSVPreviewCard(data) {
  const card = document.getElementById("csvPreviewCard");
  if (!card) return;

  let anomaliesHtml = "";
  if (data.anomalies && data.anomalies.length > 0) {
    anomaliesHtml = `
      <div class="mb-3 p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs">
        <div class="font-bold text-rose-300 flex items-center gap-1.5 mb-1.5">
          <i data-lucide="alert-triangle" class="w-4 h-4"></i>
          ${data.anomalies.length} Pricing / Margin Anomalies Detected for Owner Review:
        </div>
        <ul class="space-y-1 list-disc list-inside text-rose-200/90 text-[11px]">
          ${data.anomalies.map(a => `<li><strong>${escapeHtml(a.item)}</strong> (Row ${a.row}): ${escapeHtml(a.description)}</li>`).join("")}
        </ul>
      </div>
    `;
  }

  card.innerHTML = `
    <div class="bg-slate-900/90 p-4 rounded-xl border border-slate-700">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h5 class="font-bold text-white text-sm">Wholesaler CSV Preview & Approval Card</h5>
          <p class="text-xs text-slate-400">Total items: ${data.total_rows_parsed} • Estimated Batch Valuation: ₹${data.estimated_inventory_valuation.toLocaleString('en-IN')}</p>
        </div>
        <div class="flex items-center gap-2">
          <button onclick="dismissCSVPreview()" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold">
            Cancel
          </button>
          <button onclick="confirmMergeCSV()" class="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-md">
            <i data-lucide="check-check" class="w-4 h-4"></i>
            <span>Confirm & Merge into Stock</span>
          </button>
        </div>
      </div>

      ${anomaliesHtml}

      <div class="overflow-x-auto max-h-48 border border-slate-800 rounded-lg">
        <table class="w-full text-left text-[11px]">
          <thead class="bg-slate-950 text-slate-400 sticky top-0 font-semibold">
            <tr>
              <th class="p-2">Item Name</th>
              <th class="p-2">Qty</th>
              <th class="p-2">Cost Price</th>
              <th class="p-2">Selling Price</th>
              <th class="p-2">Anomaly Flag</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800">
            ${data.preview_items.slice(0, 15).map(item => `
              <tr class="${item.has_anomaly ? 'bg-rose-950/20' : ''}">
                <td class="p-2 font-medium text-white">${escapeHtml(item.name)}</td>
                <td class="p-2">${item.quantity} ${escapeHtml(item.unit)}</td>
                <td class="p-2 font-mono">₹${item.cost_price}</td>
                <td class="p-2 font-mono font-bold text-emerald-400">₹${item.selling_price}</td>
                <td class="p-2">
                  ${item.has_anomaly 
                    ? `<span class="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">Review Needed</span>`
                    : `<span class="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">OK</span>`
                  }
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
  card.classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
}

function dismissCSVPreview() {
  const card = document.getElementById("csvPreviewCard");
  if (card) card.classList.add("hidden");
  parsedCSVData = null;
}

async function confirmMergeCSV() {
  if (currentRole !== "owner") {
    alert("Role Guardrail: Only Store Owner can approve wholesale inventory imports!");
    return;
  }

  if (!parsedCSVData || !parsedCSVData.preview_items) return;

  try {
    const res = await fetch(`/api/inventory/csv-confirm?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: parsedCSVData.preview_items })
    });
    const data = await res.json();
    if (data.success) {
      alert(data.message);
      dismissCSVPreview();
      refreshInventory();
      refreshDashboard();
      refreshApprovalsAndAudit();
    }
  } catch (err) {
    alert("Error merging CSV items.");
  }
}

// ==========================================
// CUSTOMER KHATA (UDHAAR) & SIMULATED UPI
// ==========================================

async function refreshCustomers() {
  try {
    const res = await fetch("/api/customers");
    customerList = await res.json();
    refreshCustomersTable();
  } catch (err) {
    console.error("Customers fetch error:", err);
  }
}

function refreshCustomersTable() {
  const tbody = document.getElementById("customersTableBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  let totalBal = 0;
  let overdueCount = 0;

  customerList.forEach(cust => {
    totalBal += cust.balance;
    if (cust.is_overdue) overdueCount++;

    const tr = document.createElement("tr");
    tr.className = "hover:bg-slate-800/40 transition-colors";

    tr.innerHTML = `
      <td class="p-3">
        <div class="font-bold text-white text-xs">${escapeHtml(cust.name)}</div>
      </td>
      <td class="p-3 text-slate-400 font-mono">${escapeHtml(cust.phone || '—')}</td>
      <td class="p-3 font-black text-xs ${cust.balance > 0 ? (cust.is_overdue ? 'text-rose-400' : 'text-amber-400') : 'text-emerald-400'}">
        ₹${cust.balance.toLocaleString('en-IN')}
      </td>
      <td class="p-3 text-slate-400 font-mono">₹${cust.credit_limit.toLocaleString('en-IN')}</td>
      <td class="p-3">
        ${cust.is_overdue 
          ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/40 animate-pulse">Overdue (${cust.days_inactive}d)</span>`
          : (cust.is_near_limit 
              ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40">Near Limit</span>`
              : `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">Healthy</span>`
            )
        }
      </td>
      <td class="p-3 text-slate-400 text-[11px]">
        ${cust.last_transaction_at ? new Date(cust.last_transaction_at).toLocaleDateString() : 'Never'}
      </td>
      <td class="p-3 text-right">
        <div class="flex items-center justify-end gap-1.5">
          <button onclick="openPaymentModal(${cust.id})" class="px-2.5 py-1 rounded-lg bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-600/50 text-emerald-300 font-semibold text-xs flex items-center gap-1">
            <i data-lucide="check" class="w-3.5 h-3.5"></i>
            <span>Pay</span>
          </button>
          <button onclick="openSimulatedUPIModal(${cust.id})" title="Simulate UPI Check" class="px-2.5 py-1 rounded-lg bg-sky-950/60 hover:bg-sky-900 border border-sky-600/50 text-sky-300 font-semibold text-xs flex items-center gap-1">
            <i data-lucide="qr-code" class="w-3.5 h-3.5"></i>
            <span>UPI</span>
          </button>
          <button onclick="editCustomerLimit(${cust.id})" title="Edit Limit" class="p-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white">
            <i data-lucide="sliders" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  const totalBalEl = document.getElementById("khataTotalOutstanding");
  const overdueCountEl = document.getElementById("khataOverdueCount");
  if (totalBalEl) totalBalEl.textContent = `₹${totalBal.toLocaleString('en-IN')}`;
  if (overdueCountEl) overdueCountEl.textContent = `${overdueCount} Accounts`;

  if (window.lucide) window.lucide.createIcons();
}

function openAddCustomerModal() {
  document.getElementById("customerForm").reset();
  openModal("customerModal");
}

async function submitCustomer(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById("custName").value.trim(),
    phone: document.getElementById("custPhone").value.trim(),
    credit_limit: parseFloat(document.getElementById("custLimit").value) || 2000.0,
    balance: 0.0
  };

  try {
    const res = await fetch(`/api/customers?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.success) {
      closeModal("customerModal");
      refreshCustomers();
      refreshDashboard();
      refreshApprovalsAndAudit();
    }
  } catch (err) {
    alert("Error registering customer.");
  }
}

function openPaymentModal(custId) {
  const cust = customerList.find(c => c.id === custId);
  if (!cust) return;

  document.getElementById("payCustId").value = cust.id;
  document.getElementById("payCustName").textContent = cust.name;
  document.getElementById("payCustBalance").textContent = cust.balance;
  document.getElementById("payAmount").value = cust.balance > 0 ? cust.balance : 100;
  openModal("paymentModal");
}

async function submitPayment(e) {
  e.preventDefault();
  const custId = document.getElementById("payCustId").value;
  const amount = parseFloat(document.getElementById("payAmount").value);
  const mode = document.getElementById("payMode").value;

  try {
    const res = await fetch(`/api/customers/${custId}/record-payment?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount, mode })
    });
    const data = await res.json();
    if (data.success) {
      closeModal("paymentModal");
      refreshCustomers();
      refreshDashboard();
      refreshApprovalsAndAudit();
      alert(data.message);
    }
  } catch (err) {
    alert("Error recording repayment.");
  }
}

async function editCustomerLimit(custId) {
  const cust = customerList.find(c => c.id === custId);
  if (!cust) return;

  const newLimitStr = prompt(`Enter new credit limit for ${cust.name}:`, cust.credit_limit);
  if (!newLimitStr) return;
  const newLimit = parseFloat(newLimitStr);
  if (isNaN(newLimit)) return;

  try {
    const res = await fetch(`/api/customers/${custId}/credit-limit?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credit_limit: newLimit })
    });
    const data = await res.json();
    alert(data.message);
    refreshCustomers();
    refreshApprovalsAndAudit();
  } catch (err) {
    alert("Error updating credit limit.");
  }
}

async function openSimulatedUPIModal(custId) {
  const cust = customerList.find(c => c.id === custId);
  if (!cust) return;

  if (!isOnline) {
    alert("Offline Mode Simulator is active! Live UPI verification check is paused while offline.");
    return;
  }

  const amt = cust.balance > 0 ? cust.balance : 250;
  const content = document.getElementById("upiModalContent");

  content.innerHTML = `
    <div class="flex items-center justify-center p-6">
      <div class="text-center">
        <div class="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
        <div class="font-bold text-white text-sm">Querying Simulated Bank Switch...</div>
        <p class="text-slate-400 text-xs mt-1">Checking NPCI mock gateway for ${escapeHtml(cust.name)}</p>
      </div>
    </div>
  `;
  openModal("upiModal");

  try {
    const res = await fetch("/api/upi/simulate-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customer_id: cust.id, amount: amt })
    });
    const data = await res.json();

    content.innerHTML = `
      <div class="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/50 space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-emerald-400 font-bold uppercase text-[10px] tracking-wider flex items-center gap-1">
            <i data-lucide="check-circle" class="w-3.5 h-3.5"></i> ${data.status}
          </span>
          <span class="font-mono text-[10px] text-slate-400">${new Date().toLocaleTimeString()}</span>
        </div>
        
        <div class="text-xl font-black text-white">₹${data.requested_amount.toFixed(2)}</div>
        <div class="text-xs text-slate-300">Payer: <span class="font-semibold text-white">${escapeHtml(data.customer_name)}</span> (${escapeHtml(data.payer_vpa)})</div>
        <div class="text-xs text-slate-300">Mock UTR / Ref: <span class="font-mono text-amber-300">${data.transaction_id}</span></div>
      </div>

      <div class="pt-2 flex justify-end gap-2">
        <button onclick="closeModal('upiModal')" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold">Close</button>
        <button onclick="applySimulatedUPIAsPayment(${cust.id}, ${amt})" class="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1">
          <i data-lucide="check" class="w-3.5 h-3.5"></i> Settle Udhaar with this UPI
        </button>
      </div>
    `;
    if (window.lucide) window.lucide.createIcons();
  } catch (err) {
    content.innerHTML = `<div class="p-4 text-center text-rose-400 text-xs">Simulated check failed.</div>`;
  }
}

async function applySimulatedUPIAsPayment(custId, amt) {
  closeModal("upiModal");
  try {
    const res = await fetch(`/api/customers/${custId}/record-payment?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: amt, mode: "Simulated UPI" })
    });
    const data = await res.json();
    if (data.success) {
      refreshCustomers();
      refreshDashboard();
      refreshApprovalsAndAudit();
      alert(`Applied ₹${amt} UPI settlement for customer account.`);
    }
  } catch (err) {
    alert("Error applying UPI settlement.");
  }
}

// ==========================================
// ROLE GUARDRAILS & OWNER APPROVAL QUEUE
// ==========================================

async function refreshApprovalsAndAudit() {
  try {
    // 1. Approvals Queue
    const appRes = await fetch("/api/approvals");
    const approvals = await appRes.json();
    const appContainer = document.getElementById("approvalsQueueContainer");
    const countPill = document.getElementById("queueCountPill");
    const badgeCount = document.getElementById("approvalBadgeCount");

    if (countPill) countPill.textContent = `${approvals.length} items`;
    if (badgeCount) {
      badgeCount.textContent = approvals.length;
      if (approvals.length > 0) badgeCount.classList.remove("hidden");
      else badgeCount.classList.add("hidden");
    }

    if (appContainer) {
      appContainer.innerHTML = "";
      if (approvals.length === 0) {
        appContainer.innerHTML = `<div class="p-4 text-center text-slate-500 text-xs">No pending staff actions in approval queue. All clear!</div>`;
      } else {
        approvals.forEach(appr => {
          const div = document.createElement("div");
          div.className = "p-3.5 rounded-xl bg-slate-900 border border-amber-500/40 text-xs flex flex-wrap items-center justify-between gap-3 shadow-md";
          div.innerHTML = `
            <div class="flex-1">
              <div class="flex items-center gap-2 mb-1">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 uppercase">
                  ${escapeHtml(appr.action_type)}
                </span>
                <span class="text-[10px] text-slate-400 font-mono">${new Date(appr.timestamp).toLocaleTimeString()}</span>
                <span class="text-[10px] text-indigo-300 font-semibold">Initiated by: ${escapeHtml(appr.role)}</span>
              </div>
              <div class="font-bold text-white">${escapeHtml(appr.note || 'Action submitted for Owner review')}</div>
            </div>

            <div class="flex items-center gap-2">
              ${currentRole === 'owner' ? `
                <button onclick="decideApproval(${appr.id}, 'reject')" class="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-800 text-rose-300 font-semibold text-xs">
                  Reject
                </button>
                <button onclick="decideApproval(${appr.id}, 'approve')" class="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1 shadow-md">
                  <i data-lucide="check" class="w-3.5 h-3.5"></i> Approve & Execute
                </button>
              ` : `
                <span class="text-[11px] text-slate-500 italic">Owner decision required</span>
              `}
            </div>
          `;
          appContainer.appendChild(div);
        });
      }
    }

    // 2. Audit Trail
    const auditRes = await fetch("/api/audit-logs");
    const auditLogs = await auditRes.json();
    const auditBody = document.getElementById("auditLogsTableBody");

    if (auditBody) {
      auditBody.innerHTML = "";
      auditLogs.forEach(log => {
        const tr = document.createElement("tr");
        tr.className = "hover:bg-slate-800/40 transition-colors";
        tr.innerHTML = `
          <td class="p-2.5 font-mono text-slate-400 text-[11px]">${new Date(log.timestamp).toLocaleTimeString()}</td>
          <td class="p-2.5 font-bold uppercase text-[10px] ${log.role === 'owner' ? 'text-amber-400' : 'text-indigo-400'}">${escapeHtml(log.role)}</td>
          <td class="p-2.5 font-semibold text-white">${escapeHtml(log.action)}</td>
          <td class="p-2.5 text-slate-400 font-mono text-[11px]">${escapeHtml(log.record_type)}</td>
          <td class="p-2.5 text-slate-300">${escapeHtml(log.details)}</td>
          <td class="p-2.5"><span class="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">${escapeHtml(log.status)}</span></td>
        `;
        auditBody.appendChild(tr);
      });
    }

    if (window.lucide) window.lucide.createIcons();
  } catch (err) {
    console.error("Approvals refresh error:", err);
  }
}

async function decideApproval(id, decision) {
  if (currentRole !== "owner") {
    alert("Only Owner can approve or reject queue requests.");
    return;
  }

  try {
    const res = await fetch(`/api/approvals/decide?role=${currentRole}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approval_id: id, decision: decision, owner_notes: "Reviewed and decided by Owner" })
    });
    const data = await res.json();
    if (data.success) {
      refreshApprovalsAndAudit();
      refreshDashboard();
      refreshInventory();
      refreshCustomers();
    }
  } catch (err) {
    alert("Error updating approval.");
  }
}

// ==========================================
// SHOP SETUP & SETTINGS
// ==========================================

async function saveShopSettings(e) {
  e.preventDefault();
  const payload = {
    shop_name: document.getElementById("settingShopName").value.trim(),
    owner_name: document.getElementById("settingOwnerName").value.trim(),
    location: document.getElementById("settingLocation").value.trim(),
    upi_vpa: document.getElementById("settingUpiVpa").value.trim(),
    default_language: document.getElementById("settingDefaultLang").value
  };

  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.success) {
      alert("Settings saved successfully.");
      await fetchSystemStatus();
      refreshApprovalsAndAudit();
    }
  } catch (err) {
    alert("Error saving settings.");
  }
}

// ==========================================
// MODAL & UTILITY FUNCTIONS
// ==========================================

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
