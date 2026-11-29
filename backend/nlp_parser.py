import re
from typing import Dict, Any, List


def detect_language(text: str) -> str:
    if re.search(r"[\u0C80-\u0CFF]", text):
        return "kn-IN"  # Kannada script
    if re.search(r"[\u0900-\u097F]", text):
        return "hi-IN"  # Devanagari / Hindi
    if re.search(r"[\u0B80-\u0BFF]", text):
        return "ta-IN"  # Tamil script
    # Check common Romanized Hindi/Kannada/Tamil keywords
    lower = text.lower()
    if any(w in lower for w in ["haalu", "sakkare", "yenne", "eshtu", "baki", "kottidare", "bandide"]):
        return "kn-IN"
    if any(w in lower for w in ["kitna", "udhaar", "doodh", "cheeni", "baaki", "khareeda", "aaya"]):
        return "hi-IN"
    if any(w in lower for w in ["evlo", "paal", "kadan", "vanthuchu", "vaanginar"]):
        return "ta-IN"
    return "en-IN"


def parse_voice_command(text: str, products: List[dict], customers: List[dict]) -> Dict[str, Any]:
    """
    Deterministic multilingual intent & entity extractor with confidence & ambiguity checks.
    Supports English, Hindi, Kannada, Tamil & code-switched utterances without API keys.
    """
    raw = text.strip()
    lower = raw.lower()
    lang = detect_language(raw)

    # Extract numbers (quantities or amounts)
    numbers = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", lower)]

    # Match customer
    matched_customer = None
    for c in customers:
        if c["name"].lower() in lower:
            matched_customer = c["name"]
            break

    # Match product via name or multilingual aliases
    matched_product = None
    for p in products:
        tokens = [p["name"].lower()] + [a.strip().lower() for a in p["aliases"].split(",") if a.strip()]
        if any(tok in lower for tok in tokens):
            matched_product = p
            break

    # 1. Check Customer Credit Balance Intent
    balance_triggers = ["owe", "balance", "udhaar", "udhar", "baaki", "baki", "kadan", "pending", "kitna", "eshtu", "evlo", "ಬಾಕಿ", "बाकी", "கடன்"]
    if matched_customer and any(w in lower for w in balance_triggers) and not any(w in lower for w in ["bought", "credit", "worth", "खरीदा", "ತಗೊಂಡಿದ್ದಾರೆ"]):
        return {
            "intent": "check_balance",
            "language": lang,
            "confidence": 0.95,
            "needs_confirmation": False,
            "customer": matched_customer,
        }

    # 2. Daily Summary / Profit / Sales Report Intent
    summary_triggers = ["sales", "profit", "summary", "report", "yesterday", "today", "hisab", "ಲಾಭ", "ವ್ಯಾಪಾರ", "बिक्री", "मुनाफा", "விற்பனை"]
    if any(w in lower for w in summary_triggers) and not matched_customer and not matched_product:
        period = "yesterday" if ("yesterday" in lower or "kal" in lower or "ninne" in lower or "nethu" in lower) else "today"
        return {
            "intent": "daily_summary",
            "language": lang,
            "confidence": 0.92,
            "needs_confirmation": False,
            "period": period,
        }

    # 3. Stock Arrival / Inventory Update Intent
    stock_triggers = ["received", "stock", "arrived", "added", "packets", "bags", "came", "aaya", "bandide", "vanthuchu", "ಬಂತು", "आया", "வந்தது"]
    if any(w in lower for w in stock_triggers) or (matched_product and not matched_customer and "sold" not in lower):
        if not matched_product:
            return {
                "intent": "stock_in",
                "language": lang,
                "confidence": 0.55,
                "needs_confirmation": True,
                "clarification_question": "I heard a stock update, but which product did you receive and how many units?",
            }
        if not numbers:
            return {
                "intent": "stock_in",
                "language": lang,
                "confidence": 0.60,
                "needs_confirmation": True,
                "clarification_question": f"How many {matched_product['unit']} of {matched_product['name']} did you receive?",
            }
        return {
            "intent": "stock_in",
            "language": lang,
            "confidence": 0.94,
            "needs_confirmation": False,
            "product": matched_product["name"],
            "quantity": numbers[0],
            "unit": matched_product["unit"],
        }

    # 4. Customer Credit Sale / Routine Sale Intent
    sale_triggers = ["bought", "credit", "sold", "sale", "worth", "rupees", "rs", "₹", "khareeda", "ತಗೊಂಡಿದ್ದಾರೆ", "வாங்கினார்"]
    if matched_customer or any(w in lower for w in sale_triggers):
        is_credit = bool(matched_customer) or any(w in lower for w in ["credit", "udhaar", "udhar", "baaki", "baki", "kadan"])
        if is_credit and not matched_customer:
            return {
                "intent": "credit_sale",
                "language": lang,
                "confidence": 0.50,
                "needs_confirmation": True,
                "clarification_question": "Which customer bought items on credit, and for what amount (₹)?",
            }
        if not numbers:
            return {
                "intent": "credit_sale" if is_credit else "sale",
                "language": lang,
                "confidence": 0.58,
                "needs_confirmation": True,
                "clarification_question": f"I understood a transaction{f' for {matched_customer}' if matched_customer else ''}, but the amount was unclear. Please confirm the ₹ amount.",
            }
        return {
            "intent": "credit_sale" if is_credit else "sale",
            "language": lang,
            "confidence": 0.93,
            "needs_confirmation": False,
            "customer": matched_customer,
            "product": matched_product["name"] if matched_product else None,
            "amount": numbers[-1],
        }

    # Fallback: Low confidence / Unclear utterance
    return {
        "intent": "unknown",
        "language": lang,
        "confidence": 0.35,
        "needs_confirmation": True,
        "clarification_question": f"Sorry, I couldn't clearly catch that ('{raw}'). Try saying: 'Received 20 packets of milk' or 'Ravi bought goods worth 500 on credit'.",
    }