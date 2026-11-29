import csv
import io
import re
from typing import Dict, Any, List, Tuple

HEADER_SYNONYMS = {
    "name": ["name", "item", "product", "item_name", "product_name", "item name", "description", "particulars", "items"],
    "quantity": ["qty", "quantity", "stock", "count", "available", "units", "closing stock"],
    "unit": ["unit", "uom", "measure", "packing", "pkg"],
    "cost_price": ["cost", "cost_price", "purchase_price", "buying_price", "cp", "rate", "cost rate", "pur_rate"],
    "selling_price": ["price", "selling_price", "mrp", "sp", "sale_price", "retail_price", "sale rate"],
    "category": ["category", "dept", "group", "type", "classification"],
    "barcode": ["barcode", "code", "sku", "ean", "upc"]
}

def auto_detect_columns(headers: List[str]) -> Dict[str, str]:
    """Map standard fields to actual CSV header names using fuzzy matching."""
    mapping = {}
    cleaned_headers = [h.strip().lower() for h in headers]
    
    for std_field, synonyms in HEADER_SYNONYMS.items():
        for i, header in enumerate(cleaned_headers):
            # Exact or substring match
            if header in synonyms or any(syn in header for syn in synonyms):
                mapping[std_field] = headers[i]
                break
    return mapping

def parse_and_analyze_csv(csv_content: str) -> Dict[str, Any]:
    """
    Parses CSV content, auto-maps columns, identifies anomalies, and prepares preview.
    """
    f = io.StringIO(csv_content.strip())
    reader = csv.reader(f)
    try:
        raw_headers = next(reader)
    except StopIteration:
        return {"error": "CSV file is empty"}

    column_mapping = auto_detect_columns(raw_headers)
    name_col = column_mapping.get("name")
    qty_col = column_mapping.get("quantity")
    cp_col = column_mapping.get("cost_price")
    sp_col = column_mapping.get("selling_price")
    unit_col = column_mapping.get("unit")
    cat_col = column_mapping.get("category")
    barcode_col = column_mapping.get("barcode")

    if not name_col:
        return {
            "error": "Could not identify Product Name column in CSV. Expected headers like 'Item Name', 'Product', or 'Description'."
        }

    header_indices = {h.strip(): idx for idx, h in enumerate(raw_headers)}

    def get_val(row, col_name, default=""):
        if col_name and col_name in header_indices and header_indices[col_name] < len(row):
            return row[header_indices[col_name]].strip()
        return default

    preview_items = []
    anomalies = []
    total_cost_value = 0.0
    row_idx = 1

    for row in reader:
        row_idx += 1
        if not row or all(c.strip() == "" for c in row):
            continue

        raw_name = get_val(row, name_col)
        if not raw_name:
            continue

        # Parse quantity
        raw_qty = get_val(row, qty_col, "0")
        try:
            qty = float(re.sub(r'[^\d.]', '', raw_qty) or 0)
        except ValueError:
            qty = 0.0

        # Parse cost price
        raw_cp = get_val(row, cp_col, "0")
        try:
            cp = float(re.sub(r'[^\d.]', '', raw_cp) or 0)
        except ValueError:
            cp = 0.0

        # Parse selling price
        raw_sp = get_val(row, sp_col, "0")
        try:
            sp = float(re.sub(r'[^\d.]', '', raw_sp) or 0)
        except ValueError:
            sp = 0.0

        unit = get_val(row, unit_col, "pcs")
        category = get_val(row, cat_col, "General")
        barcode = get_val(row, barcode_col, "")

        # Anomaly checks
        row_issues = []
        if sp <= 0:
            row_issues.append({"type": "CRITICAL", "message": "Selling price is missing or zero"})
        elif cp > 0 and sp < cp:
            row_issues.append({"type": "WARNING", "message": f"Selling price (₹{sp}) is lower than Cost price (₹{cp}) - potential loss"})

        if cp <= 0:
            row_issues.append({"type": "INFO", "message": "Cost price missing (will affect profit margin calculations)"})
        elif cp > 0 and sp > 4 * cp:
            row_issues.append({"type": "INFO", "message": f"High markup detected (>4x cost price: ₹{cp} -> ₹{sp})"})

        if qty < 0:
            row_issues.append({"type": "CRITICAL", "message": f"Negative stock quantity: {qty}"})

        item_data = {
            "row_index": row_idx,
            "name": raw_name,
            "category": category,
            "quantity": qty,
            "unit": unit,
            "cost_price": cp,
            "selling_price": sp,
            "barcode": barcode,
            "has_anomaly": len(row_issues) > 0,
            "issues": row_issues
        }
        preview_items.append(item_data)
        if row_issues:
            for issue in row_issues:
                anomalies.append({
                    "row": row_idx,
                    "item": raw_name,
                    "severity": issue["type"],
                    "description": issue["message"]
                })

        total_cost_value += (qty * cp)

    return {
        "success": True,
        "column_mapping": column_mapping,
        "total_rows_parsed": len(preview_items),
        "anomalies_detected": len(anomalies),
        "anomalies": anomalies,
        "estimated_inventory_valuation": round(total_cost_value, 2),
        "preview_items": preview_items
    }
