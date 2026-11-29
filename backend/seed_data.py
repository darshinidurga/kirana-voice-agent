from datetime import datetime, timedelta
from backend.database import get_conn, init_db, log_audit


def reset_and_seed():
    init_db()
    conn = get_conn()
    cur = conn.cursor()

    cur.executescript(
        """
        DELETE FROM shop_settings;
        DELETE FROM products;
        DELETE FROM customers;
        DELETE FROM transactions;
        DELETE FROM audit_logs;
        """
    )

    cur.execute(
        """
        INSERT INTO shop_settings (id, shop_name, owner_name, location, preferred_language)
        VALUES (1, 'Sri Lakshmi Kirana & General Store', 'Ramesh Kumar', 'Jayanagar, Bengaluru', 'en-IN')
        """
    )

    products = [
        ("Nandini Milk", "milk,haalu,doodh,paal", 18, "packets", 22.0, 24.0, 10, "Expires Tomorrow"),
        ("Aashirvaad Atta 5kg", "atta,wheat,godhi,aata", 4, "bags", 210.0, 245.0, 5, ""),
        ("Toor Dal", "dal,toor,togari,paruppu", 25, "kg", 135.0, 160.0, 8, ""),
        ("Sunflower Oil 1L", "oil,yenne,tel,ennai", 12, "pouches", 118.0, 135.0, 6, ""),
        ("Parle-G Biscuit", "biscuit,parle,bisket", 40, "packets", 8.5, 10.0, 15, ""),
        ("Sugar", "sugar,sakkare,cheeni,sarkkarai", 3, "kg", None, 44.0, 10, ""),  # Cost intentionally None to test missing-cost label
    ]
    cur.executemany(
        """
        INSERT INTO products (name, aliases, stock, unit, cost_price, sell_price, low_stock_threshold, expiry_warning)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        products,
    )

    today = datetime.now()
    customers = [
        ("Ravi", "9845012345", 1250.0, 3000.0, (today - timedelta(days=2)).strftime("%Y-%m-%d")),  # Overdue
        ("Suresh", "9845067890", 450.0, 2000.0, (today + timedelta(days=5)).strftime("%Y-%m-%d")),
        ("Lakshmi", "9845098765", 0.0, 2500.0, ""),
        ("Anand", "9845055443", 2800.0, 3000.0, (today - timedelta(days=5)).strftime("%Y-%m-%d")),  # Overdue & near limit
    ]
    cur.executemany(
        """
        INSERT INTO customers (name, phone, credit_balance, credit_limit, due_date)
        VALUES (?, ?, ?, ?, ?)
        """,
        customers,
    )

    sample_txs = [
        ("sale", "Sold 5 packets Nandini Milk", 120.0, 10.0, None, "Nandini Milk", 5, "UPI", "approved", "synced", "Owner", today.strftime("%Y-%m-%d 08:30:00")),
        ("credit_sale", "Ravi bought Toor Dal & Oil on credit", 450.0, 65.0, "Ravi", None, None, "Credit", "approved", "synced", "Staff (Kiran)", today.strftime("%Y-%m-%d 10:15:00")),
        ("expense", "Shop electricity & cleaning", 150.0, -150.0, None, None, None, "Cash", "approved", "synced", "Owner", today.strftime("%Y-%m-%d 11:00:00")),
        ("stock_in", "Received 10 pouches Sunflower Oil", 1180.0, None, None, "Sunflower Oil 1L", 10, "Cash", "approved", "synced", "Owner", (today - timedelta(days=1)).strftime("%Y-%m-%d 17:20:00")),
    ]
    cur.executemany(
        """
        INSERT INTO transactions (tx_type, description, amount, estimated_profit, customer_name, product_name, quantity, payment_mode, status, sync_status, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sample_txs,
    )

    conn.commit()
    conn.close()
    log_audit("System", "Demo Reset", "All Store Records", "Initialized realistic kirana sample data", "Approved")