import os
import sqlite3
import json
from datetime import datetime, timedelta

DB_DIR = os.getenv("KIRANA_DATA_DIR", os.path.join(os.path.dirname(__file__), "..", "data"))
os.makedirs(DB_DIR, exist_ok=True)
DB_PATH = os.path.join(DB_DIR, "kirana.db")

def get_connection():
    conn = sqlite3.connect(DB_PATH, timeout=20.0)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    # Settings table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
    );
    """)

    # Inventory table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        local_name TEXT,
        category TEXT,
        quantity REAL NOT NULL,
        unit TEXT NOT NULL,
        cost_price REAL DEFAULT 0.0,
        selling_price REAL NOT NULL,
        min_stock_alert REAL DEFAULT 5.0,
        expiry_date TEXT,
        barcode TEXT
    );
    """)

    # Customers table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT,
        credit_limit REAL DEFAULT 2000.0,
        balance REAL DEFAULT 0.0,
        last_transaction_at TEXT
    );
    """)

    # Transactions table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        amount REAL NOT NULL,
        details TEXT,
        customer_id INTEGER,
        timestamp TEXT NOT NULL,
        role TEXT DEFAULT 'owner',
        status TEXT DEFAULT 'completed',
        reversal_info TEXT,
        FOREIGN KEY(customer_id) REFERENCES customers(id)
    );
    """)

    try:
        cursor.execute("ALTER TABLE transactions ADD COLUMN reversal_info TEXT;")
    except Exception:
        pass

    # Audit Logs
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        role TEXT NOT NULL,
        action TEXT NOT NULL,
        record_type TEXT NOT NULL,
        record_id TEXT,
        details TEXT,
        status TEXT DEFAULT 'SUCCESS'
    );
    """)

    # Approval Queue (Staff role guardrail)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS approval_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        role TEXT NOT NULL,
        action_type TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        note TEXT
    );
    """)

    conn.commit()

    # Check if empty, then seed
    cursor.execute("SELECT COUNT(*) FROM inventory")
    if cursor.fetchone()[0] == 0:
        seed_data(conn)
    conn.close()

def log_audit(role: str, action: str, record_type: str, record_id: str = "", details: str = "", status: str = "SUCCESS", conn=None):
    should_close = False
    if conn is None:
        conn = get_connection()
        should_close = True
    c = conn.cursor()
    c.execute("""
        INSERT INTO audit_logs (timestamp, role, action, record_type, record_id, details, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (datetime.now().isoformat(), role, action, record_type, str(record_id), details, status))
    if should_close:
        conn.commit()
        conn.close()

def seed_data(conn=None):
    should_close = False
    if conn is None:
        conn = get_connection()
        should_close = True

    c = conn.cursor()

    # Clear all tables
    c.execute("DELETE FROM settings")
    c.execute("DELETE FROM inventory")
    c.execute("DELETE FROM customers")
    c.execute("DELETE FROM transactions")
    c.execute("DELETE FROM audit_logs")
    c.execute("DELETE FROM approval_queue")

    # Seed Settings
    settings = {
        "shop_name": "Sri Lakshmi Venkateshwara Provisions",
        "owner_name": "Manjunath Gowda",
        "location": "8th Cross, Malleshwaram, Bengaluru",
        "default_language": "kn-IN",
        "upi_vpa": "kirana.manjunath@okhdfcbank"
    }
    for k, v in settings.items():
        c.execute("INSERT INTO settings (key, value) VALUES (?, ?)", (k, v))

    # Seed Inventory
    inventory_items = [
        ("Aashirvaad Shudh Chakki Atta (5kg)", "ಆಶೀರ್ವಾದ್ ಗೋಧಿ ಹಿಟ್ಟು / आटा", "Flours & Grains", 18.0, "packet", 240.0, 275.0, 5.0, (datetime.now() + timedelta(days=90)).strftime("%Y-%m-%d"), "8901030012345"),
        ("Fortune Sunlite Refined Sunflower Oil (1L)", "ಸೂರ್ಯಕಾಂತಿ ಎಣ್ಣೆ / तेल", "Edible Oils", 24.0, "packet", 125.0, 145.0, 6.0, (datetime.now() + timedelta(days=180)).strftime("%Y-%m-%d"), "8906007281012"),
        ("Nandini Toned Fresh Milk (500ml)", "ನಂದಿನಿ ಹಾಲು / नंदिनी दूध", "Dairy", 4.0, "packet", 22.0, 24.0, 10.0, (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d"), "8906036670014"),
        ("Amul Butter Pasteurized (100g)", "ಅಮುಲ್ ಬೆಣ್ಣೆ / बटर", "Dairy", 12.0, "box", 49.0, 56.0, 4.0, (datetime.now() + timedelta(days=45)).strftime("%Y-%m-%d"), "8901262010123"),
        ("Tata Salt Vaccum Evaporated (1kg)", "ಟಾಟಾ ಉಪ್ಪು / नमक", "Spices & Essentials", 35.0, "packet", 22.0, 28.0, 8.0, (datetime.now() + timedelta(days=360)).strftime("%Y-%m-%d"), "8904043901015"),
        ("Toor Dal Desi Polished (1kg)", "ತೊಗರಿ ಬೇಳೆ / अरहर दाल", "Pulses & Dal", 3.0, "kg", 138.0, 160.0, 8.0, (datetime.now() + timedelta(days=120)).strftime("%Y-%m-%d"), "8909990011223"),
        ("Maggi 2-Minute Masala Noodles (70g)", "ಮ್ಯಾಗಿ ನೂಡಲ್ಸ್ / मैगी", "Packaged Food", 48.0, "packet", 11.5, 14.0, 12.0, (datetime.now() + timedelta(days=150)).strftime("%Y-%m-%d"), "8901058852214"),
        ("Parle-G Original Glucose Biscuits (250g)", "ಪಾರ್ಲೆ ಜಿ / पारले-जी", "Snacks & Biscuits", 30.0, "packet", 22.0, 25.0, 10.0, (datetime.now() + timedelta(days=180)).strftime("%Y-%m-%d"), "8901719101012"),
        ("Brooke Bond Red Label Tea (250g)", "ರೆಡ್ ಲೇಬಲ್ ಚಹಾ / चाय पत्ती", "Beverages", 14.0, "box", 115.0, 135.0, 4.0, (datetime.now() + timedelta(days=240)).strftime("%Y-%m-%d"), "8901030022345"),
        ("Madhur Pure & Hygienic Sugar (1kg)", "ಸಕ್ಕರೆ / शक्कर", "Spices & Essentials", 2.0, "kg", 42.0, 48.0, 10.0, (datetime.now() + timedelta(days=300)).strftime("%Y-%m-%d"), "8906014410012"),
        ("Surf Excel Easy Wash Detergent (1kg)", "ಸರ್ಫ್ ಎಕ್ಸೆಲ್ ಪೌಡರ್ / डिटर्जेंट", "Household Care", 16.0, "packet", 120.0, 140.0, 5.0, (datetime.now() + timedelta(days=500)).strftime("%Y-%m-%d"), "8901030033456"),
        ("Dettol Original Bath Soap (75g)", "ಡೆಟ್ಟಾಲ್ ಸೋಪ್ / डेटॉल", "Personal Care", 22.0, "bar", 32.0, 40.0, 6.0, (datetime.now() + timedelta(days=400)).strftime("%Y-%m-%d"), "8901396112233"),
        ("Everest Garam Masala (100g)", "ಗರಂ ಮಸಾಲಾ / गरम मसाला", "Spices & Essentials", 8.0, "box", 72.0, 88.0, 3.0, (datetime.now() + timedelta(days=200)).strftime("%Y-%m-%d"), "8901786110012"),
        ("India Gate Basmati Rozzana (1kg)", "ಬಾಸ್ಮತಿ ಅಕ್ಕಿ / बासमती चावल", "Flours & Grains", 15.0, "packet", 95.0, 120.0, 5.0, (datetime.now() + timedelta(days=250)).strftime("%Y-%m-%d"), "8901537001011"),
        ("MTR Sambar Powder (100g)", "ಸಾಂಬಾರ್ ಪುಡಿ / सांभर मसाला", "Spices & Essentials", 18.0, "packet", 46.0, 55.0, 5.0, (datetime.now() + timedelta(days=160)).strftime("%Y-%m-%d"), "8901042962011"),
        ("Vim Dishwash Bar (300g)", "ವಿಮ್ ಬಾರ್ / विम बार", "Household Care", 28.0, "bar", 20.0, 25.0, 8.0, (datetime.now() + timedelta(days=300)).strftime("%Y-%m-%d"), "8901030044567"),
        ("Lay's India's Magic Masala (50g)", "ಲೇಸ್ ಚಿಪ್ಸ್ / लेस", "Snacks & Biscuits", 20.0, "packet", 16.0, 20.0, 8.0, (datetime.now() + timedelta(days=60)).strftime("%Y-%m-%d"), "8901491101018")
    ]

    for item in inventory_items:
        c.execute("""
            INSERT INTO inventory (name, local_name, category, quantity, unit, cost_price, selling_price, min_stock_alert, expiry_date, barcode)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, item)

    # Seed Customers (Khata / Udhaar)
    customers = [
        ("Ramesh Kumar", "9845012345", 3000.0, 1450.0, (datetime.now() - timedelta(days=2)).isoformat()),
        ("Suresh Gowda", "9880023456", 5000.0, 4200.0, (datetime.now() - timedelta(days=24)).isoformat()), # Overdue
        ("Lakshmi Amma", "9448034567", 2000.0, 650.0, (datetime.now() - timedelta(hours=6)).isoformat()),
        ("Priya Sharma", "9900045678", 2500.0, 0.0, (datetime.now() - timedelta(days=1)).isoformat()),
        ("Mohammed Farooq", "9845556789", 4000.0, 2150.0, (datetime.now() - timedelta(days=5)).isoformat()),
        ("Anita Patel", "9741167890", 3000.0, 2850.0, (datetime.now() - timedelta(days=3)).isoformat()) # Near Limit
    ]

    for cust in customers:
        c.execute("""
            INSERT INTO customers (name, phone, credit_limit, balance, last_transaction_at)
            VALUES (?, ?, ?, ?, ?)
        """, cust)

    # Seed Past Transactions
    now = datetime.now()
    transactions = [
        ("sale", 275.0, "Sold 1 Aashirvaad Atta (5kg)", None, (now - timedelta(hours=5)).isoformat(), "owner", "completed"),
        ("sale", 48.0, "Sold 2 Nandini Milk (500ml)", None, (now - timedelta(hours=4)).isoformat(), "staff", "completed"),
        ("credit_issued", 650.0, "Udhaar: 1 Sunflower Oil (1L) + Sugar (1kg) to Lakshmi Amma", 3, (now - timedelta(hours=6)).isoformat(), "owner", "completed"),
        ("sale", 140.0, "Sold 1 Surf Excel (1kg)", None, (now - timedelta(hours=3)).isoformat(), "owner", "completed"),
        ("credit_payment", 500.0, "Credit repayment by Ramesh Kumar via Cash", 1, (now - timedelta(hours=2)).isoformat(), "staff", "completed"),
        ("purchase", 1850.0, "Wholesale dairy & pulses restock invoice #108", None, (now - timedelta(hours=7)).isoformat(), "owner", "completed"),
        ("sale", 168.0, "Sold 2 Garam Masala + 1 Maggi", None, (now - timedelta(hours=1)).isoformat(), "staff", "completed")
    ]

    for t in transactions:
        c.execute("""
            INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, t)

    # Seed Sample Approval Queue Item (demonstrating Staff guardrail)
    c.execute("""
        INSERT INTO approval_queue (timestamp, role, action_type, payload, status, note)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (
        (now - timedelta(minutes=45)).isoformat(),
        "staff",
        "refund_transaction",
        json.dumps({"transaction_id": 1, "amount": 275.0, "reason": "Customer reported damaged bag on return", "customer": "Cash Counter"}),
        "pending",
        "Staff member 'Raghu' requested refund of ₹275.00 for returned Atta pack"
    ))

    # Seed Audit Logs
    c.execute("""
        INSERT INTO audit_logs (timestamp, role, action, record_type, record_id, details, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, ((now - timedelta(hours=8)).isoformat(), "owner", "STORE_OPEN", "SYSTEM", "0", "Store opened for morning business", "SUCCESS"))

    c.execute("""
        INSERT INTO audit_logs (timestamp, role, action, record_type, record_id, details, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, ((now - timedelta(hours=7)).isoformat(), "owner", "PURCHASE_RESTOCK", "INVENTORY", "Wholesale", "Recorded wholesale purchase of ₹1850.00", "SUCCESS"))

    conn.commit()
    if should_close:
        conn.close()

if __name__ == "__main__":
    init_db()
    print("Database initialized & seeded successfully at", DB_PATH)
