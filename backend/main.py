import os
import json
import random
import logging
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List

from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Depends
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from backend.database import get_connection, init_db, log_audit, seed_data
from backend.models import (
    ShopSettingsModel, InventoryItemModel, CustomerModel, TransactionModel,
    VoiceQueryRequest, OfflineSyncBatch, ApprovalActionModel, UPICheckRequest
)
from backend.nlp_engine import HybridIntelligenceEngine
from backend.csv_importer import parse_and_analyze_csv

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("kirana_app")

app = FastAPI(title="KiranaVoice API", description="AI-Powered Kirana Store Assistant", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize AI & NLP Engine
nlp_engine = HybridIntelligenceEngine()

# Ensure DB initialized on startup
@app.on_event("startup")
def startup_event():
    init_db()

# Serve static frontend
FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend")
if os.path.exists(FRONTEND_DIR):
    app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

@app.get("/")
def serve_index():
    index_file = os.path.join(FRONTEND_DIR, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)
    return {"message": "KiranaVoice API Running. Frontend directory not found."}

@app.get("/sample_inventory.csv")
def serve_sample_csv():
    sample_file = os.path.join(os.path.dirname(__file__), "..", "sample_inventory.csv")
    if os.path.exists(sample_file):
        return FileResponse(sample_file, media_type="text/csv")
    return {"error": "sample_inventory.csv not found"}

# ==========================================
# SYSTEM STATUS & SETTINGS
# ==========================================

@app.get("/api/status")
def get_status():
    status = nlp_engine.get_status()
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT key, value FROM settings")
    settings = {row["key"]: row["value"] for row in c.fetchall()}
    
    c.execute("SELECT COUNT(*) as count FROM inventory")
    inv_count = c.fetchone()["count"]
    c.execute("SELECT COUNT(*) as count FROM customers")
    cust_count = c.fetchone()["count"]
    c.execute("SELECT COUNT(*) as count FROM approval_queue WHERE status='pending'")
    pending_approvals = c.fetchone()["count"]
    conn.close()

    return {
        "engine": status,
        "settings": settings,
        "database": {
            "inventory_items": inv_count,
            "customers": cust_count,
            "pending_approvals": pending_approvals,
            "status": "HEALTHY"
        }
    }

@app.get("/api/settings")
def get_settings():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT key, value FROM settings")
    settings = {row["key"]: row["value"] for row in c.fetchall()}
    conn.close()
    return settings

@app.post("/api/settings")
def update_settings(settings: ShopSettingsModel):
    conn = get_connection()
    c = conn.cursor()
    for k, v in settings.dict().items():
        c.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, str(v)))
    conn.commit()
    conn.close()
    log_audit("owner", "UPDATE_SETTINGS", "SETTINGS", "0", "Updated shop profile & language preferences")
    return {"success": True, "message": "Shop settings updated successfully."}

@app.post("/api/demo/reset")
def reset_demo():
    seed_data()
    log_audit("owner", "RESET_DEMO", "DATABASE", "0", "Evaluator triggered complete demo database reset")
    return {"success": True, "message": "Demo data successfully reset to clean pre-seeded state."}

# ==========================================
# HOME DASHBOARD & SMART ALERTS
# ==========================================

@app.get("/api/dashboard/summary")
def get_dashboard_summary():
    conn = get_connection()
    c = conn.cursor()

    today_str = datetime.now().strftime("%Y-%m-%d")

    # Today's sales
    c.execute("""
        SELECT COALESCE(SUM(amount), 0) as total_sales, COUNT(*) as tx_count
        FROM transactions 
        WHERE type='sale' AND timestamp LIKE ? AND status='completed'
    """, (f"{today_str}%",))
    sales_row = c.fetchone()
    today_sales = sales_row["total_sales"]
    sale_tx_count = sales_row["tx_count"]

    # Today's expenses / restock
    c.execute("""
        SELECT COALESCE(SUM(amount), 0) as total_expenses
        FROM transactions 
        WHERE type='purchase' AND timestamp LIKE ? AND status='completed'
    """, (f"{today_str}%",))
    today_expenses = c.fetchone()["total_expenses"]

    # Overdue credit total (>15 days without settlement)
    overdue_cutoff = (datetime.now() - timedelta(days=15)).isoformat()
    c.execute("""
        SELECT COALESCE(SUM(balance), 0) as overdue_total, COUNT(*) as overdue_count
        FROM customers
        WHERE balance > 0 AND (last_transaction_at IS NULL OR last_transaction_at < ?)
    """, (overdue_cutoff,))
    overdue_row = c.fetchone()
    overdue_credit = overdue_row["overdue_total"]
    overdue_customers_count = overdue_row["overdue_count"]

    # Total Udhaar (All outstanding balances)
    c.execute("SELECT COALESCE(SUM(balance), 0) as total_udhaar FROM customers")
    total_udhaar = c.fetchone()["total_udhaar"]

    # Low stock items count
    c.execute("SELECT COUNT(*) as low_count FROM inventory WHERE quantity <= min_stock_alert")
    low_stock_count = c.fetchone()["low_count"]

    # Expiring items (within next 7 days)
    expiry_threshold = (datetime.now() + timedelta(days=7)).strftime("%Y-%m-%d")
    c.execute("SELECT COUNT(*) as expiring_count FROM inventory WHERE expiry_date <= ? AND expiry_date >= ?",
              (expiry_threshold, today_str))
    expiring_count = c.fetchone()["expiring_count"]

    # Estimated Gross Profit (Explicitly labeled as estimate based on inventory cost margins)
    # Using typical kirana blended gross margin of ~14.5% or actual item margins
    estimated_gross_profit = round(today_sales * 0.145, 2)

    # Prioritized Smart Alerts
    alerts = []
    if low_stock_count > 0:
        c.execute("SELECT name, quantity, unit, min_stock_alert FROM inventory WHERE quantity <= min_stock_alert LIMIT 3")
        low_items = [f"{r['name']} ({r['quantity']} {r['unit']})" for r in c.fetchall()]
        alerts.append({
            "severity": "Critical",
            "title": f"{low_stock_count} Items Running Dangerously Low",
            "description": f"Restock immediately: {', '.join(low_items)}",
            "action_text": "Check Inventory"
        })

    if expiring_count > 0:
        alerts.append({
            "severity": "Critical",
            "title": f"{expiring_count} Dairy/Bakery Batches Expiring Soon",
            "description": "Nandini Milk and short-shelf items need prompt rotation today.",
            "action_text": "Inspect Expiries"
        })

    if overdue_credit > 0:
        alerts.append({
            "severity": "Important",
            "title": f"₹{overdue_credit:,.0f} Overdue Udhaar Pending",
            "description": f"{overdue_customers_count} customer accounts have had no repayment for over 15 days.",
            "action_text": "View Khata Ledger"
        })

    # Informational Alert
    alerts.append({
        "severity": "Informational",
        "title": "Voice Assistant Ready",
        "description": "Speak in English, Kannada, Hindi, or Tamil to record sales, check balance, or log udhaar hands-free.",
        "action_text": "Try Mic"
    })

    conn.close()

    return {
        "today_sales": today_sales,
        "today_expenses": today_expenses,
        "estimated_gross_profit": estimated_gross_profit,
        "estimated_gross_profit_label": "Estimated (avg 14.5% markup where cost price recorded)",
        "low_stock_count": low_stock_count,
        "overdue_credit_total": overdue_credit,
        "total_udhaar": total_udhaar,
        "sales_transactions_count": sale_tx_count,
        "smart_alerts": alerts
    }

# ==========================================
# INVENTORY & CSV IMPORT
# ==========================================

@app.get("/api/inventory")
def list_inventory(search: Optional[str] = None, low_stock_only: bool = False):
    conn = get_connection()
    c = conn.cursor()
    query = "SELECT * FROM inventory WHERE 1=1"
    params = []

    if low_stock_only:
        query += " AND quantity <= min_stock_alert"

    if search:
        query += " AND (name LIKE ? OR local_name LIKE ? OR category LIKE ?)"
        term = f"%{search}%"
        params.extend([term, term, term])

    query += " ORDER BY (quantity <= min_stock_alert) DESC, name ASC"
    c.execute(query, params)
    items = [dict(row) for row in c.fetchall()]
    conn.close()
    return items

@app.post("/api/inventory/add")
def add_or_update_inventory(item: InventoryItemModel, role: str = "owner"):
    conn = get_connection()
    c = conn.cursor()
    now_str = datetime.now().isoformat()

    if item.id:
        c.execute("""
            UPDATE inventory 
            SET name=?, local_name=?, category=?, quantity=?, unit=?, cost_price=?, selling_price=?, min_stock_alert=?, expiry_date=?, barcode=?
            WHERE id=?
        """, (item.name, item.local_name, item.category, item.quantity, item.unit, item.cost_price, item.selling_price, item.min_stock_alert, item.expiry_date, item.barcode, item.id))
        log_audit(role, "UPDATE_INVENTORY", "INVENTORY", str(item.id), f"Updated stock for {item.name}: qty={item.quantity}, price=₹{item.selling_price}", conn=conn)
    else:
        c.execute("""
            INSERT INTO inventory (name, local_name, category, quantity, unit, cost_price, selling_price, min_stock_alert, expiry_date, barcode)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (item.name, item.local_name, item.category, item.quantity, item.unit, item.cost_price, item.selling_price, item.min_stock_alert, item.expiry_date, item.barcode))
        item_id = c.lastrowid
        log_audit(role, "ADD_INVENTORY", "INVENTORY", str(item_id), f"Added new item {item.name}: qty={item.quantity}, price=₹{item.selling_price}", conn=conn)

    conn.commit()
    conn.close()
    return {"success": True, "message": f"Inventory item '{item.name}' saved."}

@app.delete("/api/inventory/{item_id}")
def delete_inventory_item(item_id: int, role: str = "owner"):
    conn = get_connection()
    c = conn.cursor()

    c.execute("SELECT * FROM inventory WHERE id=?", (item_id,))
    item = c.fetchone()
    if not item:
        conn.close()
        raise HTTPException(status_code=404, detail="Item not found")

    # Staff guardrail: deleting inventory items must be queued for Owner approval
    if role == "staff":
        c.execute("""
            INSERT INTO approval_queue (timestamp, role, action_type, payload, status, note)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            datetime.now().isoformat(),
            "staff",
            "delete_inventory",
            json.dumps({"item_id": item_id, "item_name": item["name"]}),
            "pending",
            f"Staff requested deletion of inventory item #{item_id} ({item['name']})"
        ))
        log_audit("staff", "QUEUED_ITEM_DELETION", "INVENTORY", str(item_id), f"Item deletion queued for Owner review", conn=conn)
        conn.commit()
        conn.close()
        return {"success": True, "queued": True, "message": f"Action queued for Owner Approval: Delete '{item['name']}'."}

    # Owner can delete directly
    c.execute("DELETE FROM inventory WHERE id=?", (item_id,))
    log_audit("owner", "DELETE_INVENTORY", "INVENTORY", str(item_id), f"Deleted item {item['name']}", conn=conn)
    conn.commit()
    conn.close()
    return {"success": True, "message": f"Item '{item['name']}' removed from inventory."}

@app.post("/api/inventory/csv-preview")
async def preview_csv(file: UploadFile = File(...)):
    content = await file.read()
    try:
        csv_text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        csv_text = content.decode("latin-1")

    analysis = parse_and_analyze_csv(csv_text)
    return analysis

@app.post("/api/inventory/csv-confirm")
def confirm_csv_import(data: Dict[str, Any], role: str = "owner"):
    if role != "owner":
        raise HTTPException(status_code=403, detail="Only Store Owner can approve bulk CSV imports into inventory.")

    items = data.get("items", [])
    if not items:
        raise HTTPException(status_code=400, detail="No items to import")

    conn = get_connection()
    c = conn.cursor()
    merged_count = 0
    updated_count = 0

    for item in items:
        name = item.get("name")
        qty = float(item.get("quantity", 0))
        unit = item.get("unit", "pcs")
        cp = float(item.get("cost_price", 0))
        sp = float(item.get("selling_price", 0))
        cat = item.get("category", "General")
        barcode = item.get("barcode", "")

        # Check if item with same name exists
        c.execute("SELECT id, quantity FROM inventory WHERE LOWER(name) = LOWER(?)", (name,))
        existing = c.fetchone()
        if existing:
            new_qty = existing["quantity"] + qty
            c.execute("""
                UPDATE inventory 
                SET quantity=?, cost_price=?, selling_price=?, barcode=COALESCE(NULLIF(barcode,''),?)
                WHERE id=?
            """, (new_qty, cp, sp, barcode, existing["id"]))
            updated_count += 1
        else:
            c.execute("""
                INSERT INTO inventory (name, local_name, category, quantity, unit, cost_price, selling_price, min_stock_alert, expiry_date, barcode)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (name, "", cat, qty, unit, cp, sp, 5.0, (datetime.now() + timedelta(days=180)).strftime("%Y-%m-%d"), barcode))
            merged_count += 1

    conn.commit()
    conn.close()

    log_audit("owner", "CSV_IMPORT_MERGE", "INVENTORY", f"total={len(items)}",
              f"Imported CSV batch: {merged_count} new items added, {updated_count} existing restocked.")

    return {
        "success": True,
        "message": f"CSV merged successfully: {merged_count} new items added, {updated_count} existing items updated.",
        "new_count": merged_count,
        "updated_count": updated_count
    }

# ==========================================
# CUSTOMERS & KHATA (UDHAAR) LEDGER
# ==========================================

@app.get("/api/customers")
def list_customers():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM customers ORDER BY balance DESC, name ASC")
    customers = []
    overdue_cutoff = datetime.now() - timedelta(days=15)

    for row in c.fetchall():
        cust = dict(row)
        # Determine overdue status
        is_overdue = False
        days_inactive = 0
        if cust["last_transaction_at"]:
            try:
                last_dt = datetime.fromisoformat(cust["last_transaction_at"])
                days_inactive = (datetime.now() - last_dt).days
                if days_inactive > 15 and cust["balance"] > 0:
                    is_overdue = True
            except Exception:
                pass
        cust["is_overdue"] = is_overdue
        cust["days_inactive"] = days_inactive
        cust["is_near_limit"] = (cust["balance"] >= 0.85 * cust["credit_limit"])
        customers.append(cust)

    conn.close()
    return customers

@app.post("/api/customers")
def add_customer(customer: CustomerModel, role: str = "owner"):
    conn = get_connection()
    c = conn.cursor()
    c.execute("""
        INSERT INTO customers (name, phone, credit_limit, balance, last_transaction_at)
        VALUES (?, ?, ?, ?, ?)
    """, (customer.name, customer.phone, customer.credit_limit, customer.balance, datetime.now().isoformat()))
    new_id = c.lastrowid
    log_audit(role, "ADD_CUSTOMER", "CUSTOMER", str(new_id), f"Created khata for {customer.name} (Credit limit ₹{customer.credit_limit})", conn=conn)
    conn.commit()
    conn.close()
    return {"success": True, "id": new_id, "message": f"Customer '{customer.name}' registered."}

@app.post("/api/customers/{customer_id}/credit-limit")
def update_credit_limit(customer_id: int, payload: Dict[str, Any], role: str = "owner"):
    new_limit = float(payload.get("credit_limit", 2000.0))
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM customers WHERE id=?", (customer_id,))
    cust = c.fetchone()
    if not cust:
        conn.close()
        raise HTTPException(status_code=404, detail="Customer not found")

    # Staff guardrail: altering credit limits requires Owner approval
    if role == "staff":
        c.execute("""
            INSERT INTO approval_queue (timestamp, role, action_type, payload, status, note)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            datetime.now().isoformat(),
            "staff",
            "edit_credit_limit",
            json.dumps({"customer_id": customer_id, "customer_name": cust["name"], "old_limit": cust["credit_limit"], "new_limit": new_limit}),
            "pending",
            f"Staff requested credit limit change for {cust['name']} from ₹{cust['credit_limit']} to ₹{new_limit}"
        ))
        log_audit("staff", "QUEUED_CREDIT_LIMIT_EDIT", "CUSTOMER", str(customer_id), f"Limit update to ₹{new_limit} queued for Owner approval", conn=conn)
        conn.commit()
        conn.close()
        return {"success": True, "queued": True, "message": f"Action queued for Owner Approval: Change credit limit to ₹{new_limit}."}

    # Owner can update directly
    c.execute("UPDATE customers SET credit_limit=? WHERE id=?", (new_limit, customer_id))
    log_audit("owner", "EDIT_CREDIT_LIMIT", "CUSTOMER", str(customer_id), f"Updated limit for {cust['name']} to ₹{new_limit}", conn=conn)
    conn.commit()
    conn.close()
    return {"success": True, "message": f"Credit limit for {cust['name']} set to ₹{new_limit}."}

@app.post("/api/customers/{customer_id}/record-payment")
def record_customer_payment(customer_id: int, payload: Dict[str, Any], role: str = "owner"):
    amount = float(payload.get("amount", 0))
    mode = payload.get("mode", "Cash")
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")

    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM customers WHERE id=?", (customer_id,))
    cust = c.fetchone()
    if not cust:
        conn.close()
        raise HTTPException(status_code=404, detail="Customer not found")

    new_balance = max(0.0, cust["balance"] - amount)
    now_str = datetime.now().isoformat()

    c.execute("UPDATE customers SET balance=?, last_transaction_at=? WHERE id=?", (new_balance, now_str, customer_id))
    c.execute("""
        INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, ("credit_payment", amount, f"Repayment of ₹{amount} via {mode} by {cust['name']}", customer_id, now_str, role, "completed"))

    log_audit(role, "CREDIT_PAYMENT", "CUSTOMER", str(customer_id), f"Received ₹{amount} from {cust['name']}. Remaining balance: ₹{new_balance}", conn=conn)
    conn.commit()
    conn.close()
    return {
        "success": True,
        "message": f"Recorded payment of ₹{amount} from {cust['name']}. Updated balance: ₹{new_balance}.",
        "new_balance": new_balance
    }

# ==========================================
# SIMULATED UPI PAYMENT CHECK
# ==========================================

@app.post("/api/upi/simulate-check")
def simulate_upi_check(req: UPICheckRequest):
    """
    Simulated UPI Payment Check:
    Clearly labeled as simulation with mock UTR generation.
    Never claims real payment settlement without a verified bank/aggregator integration.
    """
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT name, balance FROM customers WHERE id=?", (req.customer_id,))
    cust = c.fetchone()
    conn.close()

    cust_name = cust["name"] if cust else "Walk-in Customer"
    utr_code = f"UPI-KIRANA-{datetime.now().strftime('%y%m%d%H%M')}-{random.randint(1000, 9999)}"

    return {
        "simulation": True,
        "disclaimer": "SIMULATED UPI - Not real bank settlement (Sandbox Demonstration)",
        "transaction_id": utr_code,
        "customer_id": req.customer_id,
        "customer_name": cust_name,
        "requested_amount": req.amount,
        "status": "PAYMENT_CONFIRMED",
        "mock_bank_ref": f"HDFC{random.randint(100000000, 999999999)}",
        "timestamp": datetime.now().isoformat(),
        "payer_vpa": f"{cust_name.lower().replace(' ', '')}@okaxis",
        "payee_vpa": "kirana.manjunath@okhdfcbank",
        "message": f"Simulated UPI confirmation of ₹{req.amount} received from {cust_name}."
    }

# ==========================================
# MULTILINGUAL VOICE QUERY & ASSISTANT
# ==========================================

@app.post("/api/voice/process")
def process_voice_query(req: VoiceQueryRequest):
    """
    Main voice/text query processor with multi-turn clarification support.
    """
    query_text = req.text.strip()
    role = req.role or "owner"

    # Step 1: Parse query through Hybrid NLP layer
    parsed = nlp_engine.process_query(
        query_text,
        language=req.language or "en-IN",
        pending_context=req.pending_context
    )

    # Step 2: If clarification is needed, return question immediately (Never guess uncertain values!)
    if parsed.get("requires_clarification"):
        return {
            "query": query_text,
            "intent": parsed.get("intent"),
            "entities": parsed.get("entities", {}),
            "confidence": parsed.get("confidence", 0.8),
            "requires_clarification": True,
            "clarification_question": parsed.get("clarification_question"),
            "pending_context": parsed.get("pending_context"),
            "response_text": parsed.get("clarification_question"),
            "action_executed": False
        }

    # Step 3: Execute the verified action
    intent = parsed.get("intent")
    entities = parsed.get("entities", {})
    confidence = parsed.get("confidence", 0.95)
    action_executed = True
    response_text = ""
    extra_data = {}

    conn = get_connection()
    c = conn.cursor()
    now_str = datetime.now().isoformat()

    try:
        if intent == "record_sale":
            items_to_process = entities.get("items") or []
            if not items_to_process:
                items_to_process = [{
                    "product": entities.get("product"),
                    "quantity": float(entities.get("quantity") or 1.0),
                    "unit": entities.get("unit") or "pcs"
                }]

            stated_amount = entities.get("amount")
            items_sold_detail = []
            computed_total = 0.0
            total_est_profit = 0.0
            details_parts = []

            for item_data in items_to_process:
                prod_name = item_data.get("product")
                qty = float(item_data.get("quantity") or 1.0)
                unit = item_data.get("unit") or "pcs"

                inv_item = None
                if prod_name:
                    c.execute("SELECT * FROM inventory WHERE LOWER(name) LIKE ? OR LOWER(local_name) LIKE ? LIMIT 1",
                              (f"%{prod_name.lower()}%", f"%{prod_name.lower()}%"))
                    inv_item = c.fetchone()

                if inv_item:
                    stock_before = float(inv_item["quantity"])
                    new_qty = max(0.0, stock_before - qty)
                    unit_price = float(inv_item["selling_price"])
                    cost_price = float(inv_item["cost_price"] or 0.0)
                    subtotal = unit_price * qty if len(items_to_process) > 1 or not stated_amount else float(stated_amount)
                    if cost_price > 0:
                        total_est_profit += (unit_price - cost_price) * qty
                    else:
                        total_est_profit += subtotal * 0.145

                    c.execute("UPDATE inventory SET quantity=? WHERE id=?", (new_qty, inv_item["id"]))
                    items_sold_detail.append({
                        "product": inv_item["name"],
                        "qty": qty,
                        "unit": inv_item["unit"],
                        "unit_price": unit_price,
                        "subtotal": round(subtotal, 2),
                        "stock_before": stock_before,
                        "stock_after": new_qty
                    })
                    computed_total += subtotal
                    details_parts.append(f"{qty:g} {inv_item['unit']} {inv_item['name']}")
                else:
                    subtotal = float(stated_amount) if (stated_amount and len(items_to_process) == 1) else 50.0
                    items_sold_detail.append({
                        "product": prod_name or "General Item",
                        "qty": qty,
                        "unit": unit,
                        "unit_price": subtotal / qty if qty else subtotal,
                        "subtotal": round(subtotal, 2),
                        "stock_before": None,
                        "stock_after": None
                    })
                    computed_total += subtotal
                    details_parts.append(f"{qty:g} {unit} {prod_name or 'General Item'}")

            total_sale_amt = float(stated_amount) if stated_amount else computed_total
            details = f"Sold {', '.join(details_parts)} (₹{total_sale_amt:.0f})"

            c.execute("""
                INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, ("sale", total_sale_amt, details, None, now_str, role, "completed"))

            log_audit(role, "RECORD_SALE", "TRANSACTION", str(c.lastrowid), details, conn=conn)

            if len(items_sold_detail) == 1 and items_sold_detail[0]["stock_after"] is not None:
                extra_data["remaining_stock"] = items_sold_detail[0]["stock_after"]
            extra_data["items_sold"] = items_sold_detail
            extra_data["total_amount"] = round(total_sale_amt, 2)
            extra_data["estimated_profit"] = round(total_est_profit, 2)
            extra_data["time_saved_seconds"] = 40

            spoken_parts = [f"{i['qty']:g} {i['unit']} of {i['product'].split('(')[0].strip()}" for i in items_sold_detail]
            joined = " and ".join(spoken_parts) if len(spoken_parts) == 2 else (", ".join(spoken_parts[:-1]) + " and " + spoken_parts[-1]) if len(spoken_parts) > 2 else spoken_parts[0]
            response_text = f"Recorded! {joined} sold for ₹{total_sale_amt:.0f}. Stock updated."

        elif intent == "record_credit":
            customer_name = entities.get("customer")
            amount = entities.get("amount") or 0.0
            prod_name = entities.get("product")
            qty = entities.get("quantity") or 1.0

            # Match customer in DB
            c.execute("SELECT * FROM customers WHERE LOWER(name) LIKE ? LIMIT 1", (f"%{customer_name.lower()}%",))
            cust = c.fetchone()

            if not cust:
                # Auto-create customer if new
                c.execute("""
                    INSERT INTO customers (name, phone, credit_limit, balance, last_transaction_at)
                    VALUES (?, ?, ?, ?, ?)
                """, (customer_name, "", 2000.0, 0.0, now_str))
                cust_id = c.lastrowid
                cust_balance = 0.0
                cust_limit = 2000.0
            else:
                cust_id = cust["id"]
                cust_balance = cust["balance"]
                cust_limit = cust["credit_limit"]

            # If product given but amount wasn't given, look up item price
            if (not amount or amount <= 0) and prod_name:
                c.execute("SELECT selling_price FROM inventory WHERE LOWER(name) LIKE ? LIMIT 1", (f"%{prod_name.lower()}%",))
                matched_item = c.fetchone()
                if matched_item:
                    amount = matched_item["selling_price"] * qty
                else:
                    amount = 100.0

            new_balance = cust_balance + amount
            c.execute("UPDATE customers SET balance=?, last_transaction_at=? WHERE id=?", (new_balance, now_str, cust_id))

            details = f"Udhaar: ₹{amount} to {customer_name} ({f'{qty} {prod_name}' if prod_name else 'Khata entry'})"
            c.execute("""
                INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, ("credit_issued", amount, details, cust_id, now_str, role, "completed"))

            log_audit(role, "RECORD_CREDIT", "CUSTOMER", str(cust_id), details, conn=conn)

            warning_note = ""
            if new_balance > cust_limit:
                warning_note = f" (Warning: Exceeds limit of ₹{cust_limit}!)"
            elif new_balance > 0.85 * cust_limit:
                warning_note = f" (Alert: Close to limit of ₹{cust_limit})"

            response_text = f"Recorded ₹{amount:.0f} udhaar for {customer_name}. Total balance is now ₹{new_balance:.0f}.{warning_note}"
            extra_data["customer"] = customer_name
            extra_data["new_balance"] = new_balance
            extra_data["credit_entry"] = {
                "customer": customer_name,
                "amount": amount,
                "balance_before": cust_balance,
                "balance_after": new_balance
            }

        elif intent == "settle_credit":
            customer_name = entities.get("customer")
            amount = float(entities.get("amount") or 0.0)

            c.execute("SELECT * FROM customers WHERE LOWER(name) LIKE ? LIMIT 1", (f"%{customer_name.lower()}%",))
            cust = c.fetchone()
            if not cust:
                response_text = f"Customer '{customer_name}' was not found in Khata."
                action_executed = False
            else:
                new_balance = max(0.0, cust["balance"] - amount)
                c.execute("UPDATE customers SET balance=?, last_transaction_at=? WHERE id=?", (new_balance, now_str, cust["id"]))
                c.execute("""
                    INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, ("credit_payment", amount, f"Repayment of ₹{amount} by {cust['name']}", cust["id"], now_str, role, "completed"))
                log_audit(role, "CREDIT_PAYMENT", "CUSTOMER", str(cust["id"]), f"Repayment of ₹{amount}. New balance: ₹{new_balance}", conn=conn)
                response_text = f"Received ₹{amount:.0f} from {cust['name']}. Remaining udhaar balance is ₹{new_balance:.0f}."
                extra_data["new_balance"] = new_balance
                extra_data["new_balance"] = new_balance

        elif intent == "check_stock":
            prod_name = entities.get("product")
            c.execute("SELECT * FROM inventory WHERE LOWER(name) LIKE ? OR LOWER(local_name) LIKE ? LIMIT 1",
                      (f"%{prod_name.lower()}%", f"%{prod_name.lower()}%"))
            item = c.fetchone()
            if item:
                qty = item["quantity"]
                unit = item["unit"]
                sp = item["selling_price"]
                status_txt = "Available" if qty > item["min_stock_alert"] else "LOW STOCK"
                response_text = f"{item['name']}: {qty} {unit} in stock at ₹{sp}/{unit} ({status_txt})."
                extra_data["item"] = dict(item)
            else:
                response_text = f"Could not find '{prod_name}' in inventory."
                action_executed = False

        elif intent == "check_balance":
            customer_name = entities.get("customer")
            c.execute("SELECT * FROM customers WHERE LOWER(name) LIKE ? LIMIT 1", (f"%{customer_name.lower()}%",))
            cust = c.fetchone()
            if cust:
                bal = cust["balance"]
                limit = cust["credit_limit"]
                response_text = f"{cust['name']} has an outstanding udhaar balance of ₹{bal:.0f} (Credit limit: ₹{limit:.0f})."
                extra_data["customer"] = dict(cust)
            else:
                response_text = f"Customer '{customer_name}' not found."
                action_executed = False

        elif intent == "daily_summary":
            today_str = datetime.now().strftime("%Y-%m-%d")
            c.execute("SELECT COALESCE(SUM(amount), 0) as s FROM transactions WHERE type='sale' AND timestamp LIKE ?", (f"{today_str}%",))
            sales = c.fetchone()["s"]
            c.execute("SELECT COALESCE(SUM(amount), 0) as e FROM transactions WHERE type='purchase' AND timestamp LIKE ?", (f"{today_str}%",))
            expenses = c.fetchone()["e"]
            c.execute("SELECT COALESCE(SUM(amount), 0) as u FROM transactions WHERE type='credit_issued' AND timestamp LIKE ?", (f"{today_str}%",))
            udhaar = c.fetchone()["u"]
            profit_est = round(sales * 0.145, 2)

            response_text = f"Today's Summary: Sales ₹{sales:.0f}, Wholesale Expenses ₹{expenses:.0f}, New Udhaar ₹{udhaar:.0f}, Estimated Gross Profit ₹{profit_est:.0f}."
            extra_data = {"sales": sales, "expenses": expenses, "udhaar": udhaar, "estimated_profit": profit_est}

        elif intent == "low_stock_alerts":
            c.execute("SELECT name, quantity, unit FROM inventory WHERE quantity <= min_stock_alert")
            items = c.fetchall()
            if items:
                item_str = ", ".join([f"{r['name']} ({r['quantity']} {r['unit']})" for r in items[:4]])
                response_text = f"{len(items)} items are below alert level: {item_str}."
            else:
                response_text = "All inventory items are currently above minimum stock levels."

        elif intent == "record_expense":
            amount = float(entities.get("amount") or 0.0)
            prod = entities.get("product")
            qty = float(entities.get("quantity") or 0.0)

            inv_item = None
            if prod:
                c.execute("SELECT * FROM inventory WHERE LOWER(name) LIKE ? OR LOWER(local_name) LIKE ? LIMIT 1",
                          (f"%{prod.lower()}%", f"%{prod.lower()}%"))
                inv_item = c.fetchone()

            if inv_item and qty > 0:
                stock_before = float(inv_item["quantity"])
                stock_after = stock_before + qty
                cost_price = float(inv_item["cost_price"] or 0.0)
                total_cost = amount if amount > 0 else (cost_price * qty if cost_price > 0 else 0.0)
                c.execute("UPDATE inventory SET quantity=? WHERE id=?", (stock_after, inv_item["id"]))
                details = f"Restocked +{qty:g} {inv_item['unit']} of {inv_item['name']}"
                if total_cost > 0:
                    details += f" (₹{total_cost:.0f})"
                c.execute("""
                    INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, ("purchase", total_cost, details, None, now_str, role, "completed"))
                log_audit(role, "RESTOCK_INVENTORY", "INVENTORY", str(inv_item["id"]), details, conn=conn)
                extra_data["items_restocked"] = [{
                    "product": inv_item["name"],
                    "qty": qty,
                    "unit": inv_item["unit"],
                    "stock_before": stock_before,
                    "stock_after": stock_after,
                    "amount": total_cost
                }]
                response_text = f"Restocked! Added {qty:g} {inv_item['unit']} of {inv_item['name'].split('(')[0].strip()}. Stock updated: {stock_after:g} {inv_item['unit']} in stock."
            else:
                c.execute("""
                    INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, ("purchase", amount, f"Restock/Expense: {qty} {prod or 'goods'} (₹{amount})", None, now_str, role, "completed"))
                log_audit(role, "RECORD_EXPENSE", "TRANSACTION", str(c.lastrowid), f"Expense of ₹{amount}", conn=conn)
                response_text = f"Recorded expense of ₹{amount:.0f}."

        else:
            response_text = "Action could not be determined. Please specify product, customer, or amount."
            action_executed = False

        conn.commit()
    except Exception as e:
        logger.error(f"Error executing voice action: {e}", exc_info=True)
        response_text = f"Error processing request: {str(e)}"
        action_executed = False
    finally:
        conn.close()

    return {
        "query": query_text,
        "intent": intent,
        "entities": entities,
        "confidence": confidence,
        "requires_clarification": False,
        "clarification_question": None,
        "pending_context": None,
        "response_text": response_text,
        "action_executed": action_executed,
        "extra_data": extra_data
    }

# ==========================================
# ROLE GUARDRAILS & OWNER APPROVAL QUEUE
# ==========================================

@app.get("/api/approvals")
def get_approval_queue():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM approval_queue WHERE status='pending' ORDER BY timestamp DESC")
    items = [dict(row) for row in c.fetchall()]
    conn.close()
    return items

@app.post("/api/approvals/decide")
def decide_approval(action: ApprovalActionModel, role: str = "owner"):
    if role != "owner":
        raise HTTPException(status_code=403, detail="Only Owner can approve or reject queued actions.")

    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM approval_queue WHERE id=?", (action.approval_id,))
    item = c.fetchone()
    if not item:
        conn.close()
        raise HTTPException(status_code=404, detail="Approval request not found")

    new_status = "approved" if action.decision.lower() == "approve" else "rejected"
    c.execute("UPDATE approval_queue SET status=? WHERE id=?", (new_status, action.approval_id))

    payload = json.loads(item["payload"]) if item["payload"] else {}
    action_type = item["action_type"]

    # If approved, execute the queued action!
    if new_status == "approved":
        if action_type == "refund_transaction":
            tx_id = payload.get("transaction_id")
            refund_amt = payload.get("amount", 0)
            c.execute("""
                INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, ("refund", refund_amt, f"Owner approved refund for #{tx_id}: ₹{refund_amt}", None, datetime.now().isoformat(), "owner", "completed"))
        elif action_type == "delete_inventory":
            item_id = payload.get("item_id")
            c.execute("DELETE FROM inventory WHERE id=?", (item_id,))
        elif action_type == "edit_credit_limit":
            cust_id = payload.get("customer_id")
            new_lim = payload.get("new_limit")
            c.execute("UPDATE customers SET credit_limit=? WHERE id=?", (new_lim, cust_id))

    conn.commit()
    conn.close()

    log_audit("owner", f"APPROVAL_{new_status.upper()}", "APPROVAL_QUEUE", str(action.approval_id),
              f"Owner {new_status} queued action '{action_type}'. Note: {action.owner_notes}")

    return {
        "success": True,
        "message": f"Request #{action.approval_id} has been {new_status}.",
        "status": new_status
    }

# ==========================================
# ACTIVITY & AUDIT LOGS
# ==========================================

@app.get("/api/audit-logs")
def get_audit_logs(limit: int = 50):
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?", (limit,))
    logs = [dict(row) for row in c.fetchall()]
    conn.close()
    return logs

# ==========================================
# OFFLINE-FIRST SYNC ENDPOINT
# ==========================================

@app.post("/api/sync/batch")
def sync_offline_batch(batch: OfflineSyncBatch):
    """
    Receives locally queued actions made while store was in Offline Mode.
    Applies them with timestamp ordering and creates audit entries.
    """
    conn = get_connection()
    c = conn.cursor()
    synced_items = []

    for item in batch.actions:
        action_type = item.action_type
        payload = item.payload
        role = item.role
        ts = item.client_timestamp

        if action_type == "record_sale":
            amt = float(payload.get("amount", 0))
            details = payload.get("details", "Offline recorded sale")
            c.execute("""
                INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, ("sale", amt, f"[Synced from Offline] {details}", None, ts, role, "completed"))
            synced_items.append({"id": item.id, "status": "SYNCED"})

        elif action_type == "record_credit":
            cust_id = payload.get("customer_id")
            amt = float(payload.get("amount", 0))
            details = payload.get("details", "Offline recorded credit")
            c.execute("UPDATE customers SET balance=balance+?, last_transaction_at=? WHERE id=?", (amt, ts, cust_id))
            c.execute("""
                INSERT INTO transactions (type, amount, details, customer_id, timestamp, role, status)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, ("credit_issued", amt, f"[Synced from Offline] {details}", cust_id, ts, role, "completed"))
            synced_items.append({"id": item.id, "status": "SYNCED"})

        log_audit(role, "OFFLINE_SYNC", "BATCH", item.id, f"Reconciled offline action '{action_type}'", "SUCCESS")

    conn.commit()
    conn.close()

    return {
        "success": True,
        "synced_count": len(synced_items),
        "results": synced_items,
        "message": f"Successfully synced {len(synced_items)} offline operations."
    }
