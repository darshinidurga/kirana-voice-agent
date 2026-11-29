import sys
sys.path.insert(0, r'C:\Users\Darshini Durga\.gemini\antigravity\scratch\kiranavoice')
from backend.database import init_db
from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)
init_db()

print("=== TESTING UNDO, COUNTER SNAPSHOT & MULTILINGUAL REPLIES ===")

# Test 1: Counter Snapshot
r_snap = client.get("/api/counter-snapshot").json()
assert "stock_watch" in r_snap and "khata_watch" in r_snap, f"Snapshot format wrong: {r_snap}"
print(f"Snapshot OK: {len(r_snap['stock_watch'])} stock watch, {len(r_snap['khata_watch'])} khata watch")

# Test 2: Voice Sale with Undo
r_sale = client.post("/api/voice/process", json={
    "text": "Sold 2 packets of milk",
    "role": "owner",
    "preferred_lang": "kn-IN"
}).json()
print("Sale Kannada Response:", r_sale.get("response_text"))
print("Sale Subtitle:", r_sale.get("response_subtitle"))
tx_id = r_sale.get("extra_data", {}).get("transaction_id")
assert tx_id is not None, f"Expected transaction_id, got: {r_sale}"
assert "ದಾಖಲಿಸಲಾಗಿದೆ" in r_sale["response_text"], f"Expected Kannada response: {r_sale['response_text']}"

# Test 3: Undo transaction
r_undo = client.post(f"/api/transactions/{tx_id}/undo").json()
print("Undo Response:", r_undo)
assert r_undo.get("success") is True, f"Undo failed: {r_undo}"

# Test 4: Check stock restored
r_stock = client.get("/api/inventory").json()
nandini = [i for i in r_stock if "Nandini" in i["name"]][0]
print(f"Nandini milk quantity after undo: {nandini['quantity']}")

# Test 5: Hindi credit
r_hi = client.post("/api/voice/process", json={
    "text": "Ramesh ko 200 rupaye udhar likho",
    "role": "owner",
    "preferred_lang": "hi-IN"
}).json()
print("Credit Hindi Response:", r_hi.get("response_text"))
print("Credit Subtitle:", r_hi.get("response_subtitle"))
assert "दर्ज किया गया" in r_hi["response_text"]

# Test 6: Undo last
r_undo_last = client.post("/api/transactions/undo-last").json()
print("Undo Last Response:", r_undo_last)
assert r_undo_last.get("success") is True

print("ALL BACKEND TESTS PASSED!")
