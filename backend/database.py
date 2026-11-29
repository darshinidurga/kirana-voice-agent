import os
import sqlite3
from datetime import datetime

DB_PATH = os.getenv("DB_PATH", "./kirana.db")


def get_conn():
    os.makedirs(os.path.dirname(DB_PATH) if os.path.dirname(DB_PATH) else ".", exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()

    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS shop_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            shop_name TEXT NOT NULL,
            owner_name TEXT NOT NULL,
            location TEXT NOT NULL,
            preferred_language TEXT NOT NULL DEFAULT 'en-IN'
        );

        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            aliases TEXT DEFAULT '',
            stock REAL NOT NULL DEFAULT 0,
            unit TEXT NOT NULL DEFAULT 'pcs',
            cost_price REAL,
            sell_price REAL NOT NULL,
            low_stock_threshold REAL NOT NULL DEFAULT 5,
            expiry_warning TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            phone TEXT DEFAULT '',
            credit_balance REAL NOT NULL DEFAULT 0,
            credit_limit REAL NOT NULL DEFAULT 5000,
            due_date TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tx_type TEXT NOT NULL, -- 'sale', 'credit_sale', 'stock_in', 'expense', 'credit_payment'
            description TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            estimated_profit REAL,
            customer_name TEXT,
            product_name TEXT,
            quantity REAL,
            payment_mode TEXT DEFAULT 'Cash',
            status TEXT NOT NULL DEFAULT 'approved', -- 'approved', 'pending_approval', 'rejected'
            sync_status TEXT NOT NULL DEFAULT 'synced', -- 'synced', 'pending_sync', 'conflict'
            created_by TEXT NOT NULL DEFAULT 'Owner',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            user_role TEXT NOT NULL,
            action TEXT NOT NULL,
            affected_record TEXT NOT NULL,
            result TEXT NOT NULL,
            approval_status TEXT NOT NULL
        );
        """
    )
    conn.commit()
    conn.close()


def log_audit(user_role: str, action: str, affected_record: str, result: str, approval_status: str = "Approved"):
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO audit_logs (timestamp, user_role, action, affected_record, result, approval_status)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), user_role, action, affected_record, result, approval_status),
    )
    conn.commit()
    conn.close()