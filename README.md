# 🛒 KiranaVoice — AI Kirana Business Management Agent

**KiranaVoice** is an AI-powered Kirana Business Management Assistant crafted specifically for neighborhood provision stores (*Kirana / Angadi / Maligai Saamaan Kadai*) in India. It pairs an intuitive, shop-floor-hardened mobile-first UI with a **hybrid intelligence layer**: running 100% locally with zero external API keys out of the box, with optional dynamic upgrade to Gemini LLM.

---

## 🌟 Highlights & Non-Negotiable Guarantees

1. **Zero-Key Startup (Mandatory):**
   - Boots completely out of the box with **NO `.env` file** and **NO external API keys** required.
   - Powered by browser-native Web Speech API (`SpeechRecognition` + `speechSynthesis`) linked with a rich local Python multilingual NLP parser handling numbers, units, products, customers, and intent extraction.
   - Status pill clearly highlights: `⚡ Local Voice Engine (Zero-Key Mode)`.
2. **Single-Command Docker Launch:**
   - Single command `docker-compose up --build` starts the application on `http://localhost:8000` with persistent SQLite volume.
3. **Multilingual Speech & Code-Switching:**
   - Native support for **English (`en-IN`)**, **Kannada (`kn-IN`)**, **Hindi (`hi-IN`)**, and **Tamil (`ta-IN`)**, plus common *Kanglish* and *Hinglish* vernacular.
   - Spoken audio TTS read-back with **Interrupt / Stop Audio** control.
   - **Hands-Free Multi-Turn Conversation Mode** (automatically reopens mic after answering).
   - **1-Click Multilingual Sample Chips** for instant evaluation without requiring a microphone.
4. **Never Guess Uncertain Values (Zero Data Corruption):**
   - If an utterance is ambiguous or missing quantity/amounts (e.g., *"Ravi bought milk"* or *"Received packets today"*), the engine pauses and asks a clear clarification question with quick one-tap suggestion chips before saving.
5. **Live Store Operations:**
   - Real-time Dashboard with sales, expenses, **estimated gross profit** (explicitly labeled as an estimate based on recorded cost margins), low-stock count, and overdue credit.
   - **AI-Assisted CSV Import:** Auto-maps column headers, flags pricing anomalies (e.g. selling price below cost price, missing cost rates), and presents an approval card for Owner confirmation before merging into stock.
   - **Customer Credit (*Udhaar*) Ledger:** Tracks balances, credit limits, overdue accounts (>15 days), and a **Simulated UPI Payment Check** with mock UTR generation (clearly disclaiming simulation).
6. **Role Guardrails & Offline-First Sync Simulator:**
   - **Role Switcher (`Owner` vs. `Staff`):** Staff can log routine sales and stock, while sensitive actions (refunds, item deletions, limit changes) are queued into an **Owner Approval Queue**.
   - **Offline-First Mode Simulator:** Interactive toggle that queues actions locally with a `Pending Sync` badge and reconciles seamlessly when switched back online.
   - **1-Click Demo Reset:** Prominent button to restore the pre-seeded realistic Indian kirana database anytime.

---

## 🚀 Quickstart & Docker Launch

### Option 1: Docker (Single Command)
```bash
docker-compose up --build
```
Open **[http://localhost:8000](http://localhost:8000)** in your browser.

### Option 2: Local Python Run
```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Run Uvicorn server
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```
Open **[http://localhost:8000](http://localhost:8000)**.

---

## 🗣️ Voice Commands & Multilingual Utterances

| Language | Sample Utterance | Intent / Action |
| :--- | :--- | :--- |
| **Kannada** | `ಹಾಲು ಎಷ್ಟು ಉಳಿದಿದೆ?` | Checks available Nandini Milk stock |
| **Kannada / Kanglish** | `Suresh ge 300 rupayi udhar bari` | Records ₹300 Udhaar to Suresh Gowda |
| **Hindi** | `रमेश को 200 रुपये का उधार लिखो` | Records ₹200 Udhaar to Ramesh Kumar |
| **Hindi / Hinglish** | `5 packet maggi becha 70 rupaye mein` | Logs sale of 5 Maggi packets for ₹70 |
| **Hindi / Hinglish** | `Aaj ka hisab batao` | Generates today's sales, expenses & profit summary |
| **Tamil** | `ரமேஷ்க்கு 200 ரூபாய் கடன் எழுது` | Records ₹200 credit for Ramesh |
| **Tamil** | `பால் எவ்வளவு கையிருப்பு உள்ளது?` | Checks milk inventory stock |
| **English** | `Sold 2 packets Nandini milk` | Deducts 2 milk packets and records sale |
| **English** | `What is today's summary?` | Fetches sales, profit, and pending credit summary |
| **Ambiguous (Clarification Test)** | `Ravi bought milk` | **Triggers Clarification:** Asks *"How many packets or litres of milk?"* |
| **Ambiguous (Clarification Test)** | `Gave credit` | **Triggers Clarification:** Asks *"Whom should credit be given to?"* |

---

## 📁 Repository Structure

```
kiranavoice/
├── backend/
│   ├── __init__.py
│   ├── main.py              # FastAPI application, REST endpoints, static router
│   ├── database.py          # SQLite schema, audit logs, pre-seeded Indian kirana items
│   ├── models.py            # Pydantic schemas
│   ├── nlp_engine.py        # Multilingual regex & entity parser + Gemini LLM fallback
│   └── csv_importer.py      # Column auto-mapping & margin anomaly detector
├── frontend/
│   ├── index.html           # High-contrast shop floor UI with mobile/desktop responsive frame
│   ├── app.js               # Web Speech API, TTS read-back, audio visualizer, offline queue
│   └── styles.css           # Custom styles, animations, wave pulses, touch targets
├── sample_inventory.csv     # Wholesaler inventory sample with deliberate anomaly rows
├── Dockerfile               # Production-ready Python 3.11-slim container
├── docker-compose.yml       # Single-command Docker configuration with persistent volume
├── requirements.txt         # FastAPI, Uvicorn, Pydantic, Python-Multipart
├── .env.example             # Documenting zero-key startup & optional GEMINI_API_KEY
└── README.md                # Comprehensive documentation
```

---

## 🧪 Testing Verification Checklist

- [x] **Zero-Key Boot:** Application starts cleanly without any `.env` file.
- [x] **Multilingual Voice:** Recognizes Kannada, Hindi, Tamil, English, and code-mixed phrases.
- [x] **Clarification Guardrail:** Ambiguous inputs ask clarification questions before modifying data.
- [x] **CSV Anomaly Card:** Highlights negative margins and missing cost rates for Owner review.
- [x] **Staff Guardrail:** Staff actions route to Owner Approval Queue.
- [x] **Simulated UPI Check:** Generates mock UTR with clear non-settlement disclaimer.
- [x] **Offline Simulator:** Queues actions locally with `Pending Sync` badge and reconciles when back online.
- [x] **1-Click Reset:** "Reset Demo" button restores clean seed data anytime.
