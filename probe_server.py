import subprocess
import time
import urllib.request
import json
import sys

proc = subprocess.Popen(
    [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000"],
    cwd=r"C:\Users\Darshini Durga\.gemini\antigravity\scratch\kiranavoice",
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    text=True
)

time.sleep(2.5)

try:
    # 1. UI Root Endpoint
    with urllib.request.urlopen("http://127.0.0.1:8000/") as resp:
        html = resp.read().decode("utf-8")
        print(f" [PASS] GET / -> {resp.status} OK ({len(html)} bytes HTML)")
        assert "KiranaVoice" in html

    # 2. Status Endpoint (Zero-Key)
    with urllib.request.urlopen("http://127.0.0.1:8000/api/status") as resp:
        status_data = json.loads(resp.read().decode("utf-8"))
        print(f" [PASS] GET /api/status -> {resp.status} OK (Mode: {status_data['engine']['mode']})")

    # 3. Dashboard Summary Endpoint
    with urllib.request.urlopen("http://127.0.0.1:8000/api/dashboard/summary") as resp:
        dash_data = json.loads(resp.read().decode("utf-8"))
        print(f" [PASS] GET /api/dashboard/summary -> {resp.status} OK (Sales: ₹{dash_data['today_sales']}, Est Profit: ₹{dash_data['estimated_gross_profit']})")

    # 4. Inventory Endpoint
    with urllib.request.urlopen("http://127.0.0.1:8000/api/inventory") as resp:
        inv_data = json.loads(resp.read().decode("utf-8"))
        print(f" [PASS] GET /api/inventory -> {resp.status} OK ({len(inv_data)} items)")

    # 5. Customers Endpoint
    with urllib.request.urlopen("http://127.0.0.1:8000/api/customers") as resp:
        cust_data = json.loads(resp.read().decode("utf-8"))
        print(f" [PASS] GET /api/customers -> {resp.status} OK ({len(cust_data)} customers)")

    # 6. Sample CSV File Serve
    with urllib.request.urlopen("http://127.0.0.1:8000/sample_inventory.csv") as resp:
        csv_text = resp.read().decode("utf-8")
        print(f" [PASS] GET /sample_inventory.csv -> {resp.status} OK ({len(csv_text)} bytes)")

    print("\n" + "=" * 60)
    print("ALL LIVE SERVER ENDPOINTS ON PORT 8000 VERIFIED (200 OK)")
    print("=" * 60)
finally:
    proc.terminate()
    try:
        proc.wait(timeout=2)
    except Exception:
        proc.kill()
