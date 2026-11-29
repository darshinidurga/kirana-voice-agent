import sys
import os
import io

sys.path.insert(0, r"C:\Users\Darshini Durga\.gemini\antigravity\scratch\kiranavoice")

from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)

def run_tests():
    print("=" * 60)
    print("RUNNING KIRANAVOICE AUTOMATED VERIFICATION SUITE")
    print("=" * 60)

    # Always reset to clean state before running
    client.post("/api/demo/reset")

    # 1. UI Root Endpoint
    res = client.get("/")
    assert res.status_code == 200, f"Root endpoint failed: {res.status_code}"
    assert "KiranaVoice" in res.text, "UI HTML title missing KiranaVoice"
    print(" [PASS] GET / -> 200 OK (UI HTML served properly)")

    # 2. System Status (Zero-Key Check)
    res = client.get("/api/status")
    assert res.status_code == 200
    status_data = res.json()
    assert "Local Voice Engine" in status_data["engine"]["mode"], f"Expected zero-key engine, got {status_data['engine']['mode']}"
    assert status_data["database"]["inventory_items"] >= 15
    print(f" [PASS] GET /api/status -> 200 OK (Engine: {status_data['engine']['mode']}, Inv items: {status_data['database']['inventory_items']})")

    # 3. Dashboard Summary
    res = client.get("/api/dashboard/summary")
    assert res.status_code == 200
    dash = res.json()
    assert "today_sales" in dash
    assert "estimated_gross_profit" in dash
    assert "smart_alerts" in dash
    assert len(dash["smart_alerts"]) >= 2
    print(f" [PASS] GET /api/dashboard/summary -> 200 OK (Sales: ₹{dash['today_sales']}, Est Profit: ₹{dash['estimated_gross_profit']}, Alerts: {len(dash['smart_alerts'])})")

    # 4. Inventory List & Low Stock
    res = client.get("/api/inventory")
    assert res.status_code == 200
    inv = res.json()
    assert len(inv) >= 15
    low_stock = [i for i in inv if i["quantity"] <= i["min_stock_alert"]]
    print(f" [PASS] GET /api/inventory -> 200 OK ({len(inv)} items loaded, {len(low_stock)} low stock alerts)")

    # 5. CSV Import & Anomaly Detection
    csv_path = r"C:\Users\Darshini Durga\.gemini\antigravity\scratch\kiranavoice\sample_inventory.csv"
    with open(csv_path, "rb") as f:
        res = client.post("/api/inventory/csv-preview", files={"file": ("sample.csv", f, "text/csv")})
    assert res.status_code == 200
    csv_res = res.json()
    assert csv_res["success"] is True
    assert csv_res["anomalies_detected"] > 0
    print(f" [PASS] POST /api/inventory/csv-preview -> 200 OK ({csv_res['total_rows_parsed']} rows parsed, {csv_res['anomalies_detected']} pricing anomalies flagged)")

    # 6. Customer Credit (Khata) & Overdue Flag
    res = client.get("/api/customers")
    assert res.status_code == 200
    customers = res.json()
    assert len(customers) >= 5
    overdue_custs = [c for c in customers if c.get("is_overdue")]
    print(f" [PASS] GET /api/customers -> 200 OK ({len(customers)} accounts, {len(overdue_custs)} overdue)")

    # 7. Simulated UPI Payment Check
    res = client.post("/api/upi/simulate-check", json={"customer_id": 1, "amount": 500.0})
    assert res.status_code == 200
    upi_res = res.json()
    assert upi_res["simulation"] is True
    assert "SIMULATED UPI" in upi_res["disclaimer"]
    assert "UPI-KIRANA-" in upi_res["transaction_id"]
    print(f" [PASS] POST /api/upi/simulate-check -> 200 OK (Mock UTR: {upi_res['transaction_id']})")

    # 8. Multilingual Voice Actions
    voice_tests = [
        {"text": "Sold 2 packets Nandini milk", "expected_intent": "record_sale", "should_clarify": False},
        {"text": "Ramesh ko 200 rupaye ka udhaar likho", "expected_intent": "record_credit", "should_clarify": False},
        {"text": "ಹಾಲು ಎಷ್ಟು ಉಳಿದಿದೆ?", "expected_intent": "check_stock", "should_clarify": False},
        {"text": "ரமேஷ்க்கு 200 ரூபாய் கடன் எழுது", "expected_intent": "record_credit", "should_clarify": False},
        {"text": "Ravi bought milk", "expected_intent": "record_sale", "should_clarify": True},
        {"text": "Gave credit", "expected_intent": "record_credit", "should_clarify": True}
    ]

    for vt in voice_tests:
        res = client.post("/api/voice/process", json={"text": vt["text"], "role": "owner"})
        assert res.status_code == 200
        vdata = res.json()
        assert vdata["intent"] == vt["expected_intent"], f"Expected {vt['expected_intent']}, got {vdata['intent']}"
        assert vdata["requires_clarification"] == vt["should_clarify"], f"Clarification mismatch for '{vt['text']}'"
        print(f" [PASS] Voice: '{vt['text']}' -> Intent: {vdata['intent']} | Clarify: {vdata['requires_clarification']}")

    # 9. Multi-turn Clarification Resolution
    # Turn 1: "Ravi bought milk" (ambiguous quantity)
    res1 = client.post("/api/voice/process", json={"text": "Ravi bought milk", "role": "owner"})
    ctx = res1.json()["pending_context"]
    assert ctx is not None
    # Turn 2: Provide missing quantity: "2 packets"
    res2 = client.post("/api/voice/process", json={"text": "2 packets", "role": "owner", "pending_context": ctx})
    vdata2 = res2.json()
    assert vdata2["requires_clarification"] is False
    assert vdata2["action_executed"] is True
    print(f" [PASS] Multi-turn clarification resolved -> Action executed: {vdata2['action_executed']}")

    # 10. Role Guardrails (Staff Deletion Trapped into Approval Queue)
    # Get the first valid inventory ID dynamically (IDs may differ after reseeds)
    inv_list = client.get("/api/inventory").json()
    first_inv_id = inv_list[0]["id"] if inv_list else 1
    res_staff = client.delete(f"/api/inventory/{first_inv_id}?role=staff")
    assert res_staff.status_code == 200
    assert res_staff.json().get("queued") is True
    print(" [PASS] Role Guardrail -> Staff item deletion successfully queued for Owner approval")

    # 11. Approvals & Audit Trail
    res_appr = client.get("/api/approvals")
    assert res_appr.status_code == 200
    assert len(res_appr.json()) > 0
    res_audit = client.get("/api/audit-logs")
    assert res_audit.status_code == 200
    assert len(res_audit.json()) > 0
    print(f" [PASS] GET /api/approvals & /api/audit-logs -> 200 OK ({len(res_audit.json())} audit log records)")

    # 12. 1-Click Demo Reset
    res_reset = client.post("/api/demo/reset")
    assert res_reset.status_code == 200
    assert res_reset.json()["success"] is True
    print(" [PASS] POST /api/demo/reset -> 200 OK (Clean seed database restored)")

    print("=" * 60)
    print("ALL 12 KIRANAVOICE AUTOMATED TESTS PASSED WITH 100% SUCCESS!")
    print("=" * 60)

if __name__ == "__main__":
    run_tests()
