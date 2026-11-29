import os
import re
import json
import logging
from typing import Dict, Any, Tuple, Optional, List
from datetime import datetime

logger = logging.getLogger("kirana_nlp")

# Multilingual number mappings for English, Hindi, Kannada, Tamil and Hinglish/Kanglish
NUMBERS_MAP = {
    # English
    "half": 0.5, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    # Hindi / Hinglish
    "aadha": 0.5, "adha": 0.5, "ek": 1, "do": 2, "teen": 3, "char": 4,
    "paanch": 5, "panch": 5, "chhah": 6, "che": 6, "saat": 7, "aath": 8,
    "nau": 9, "das": 10, "derh": 1.5, "dhai": 2.5, "sau": 100, "hazaar": 1000,
    # Devanagari
    "आधा": 0.5, "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "छह": 6,
    "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "सौ": 100, "हज़ार": 1000,
    # Kannada / Kanglish
    "ardha": 0.5, "ondu": 1, "ondhu": 1, "eradu": 2, "mooru": 3, "naalku": 4,
    "aidu": 5, "aaru": 6, "elu": 7, "entu": 8, "ombattu": 9, "hattu": 10,
    "nooru": 100, "saavira": 1000,
    # Kannada script
    "ಅರ್ಧ": 0.5, "ಒಂದು": 1, "ಎರಡು": 2, "ಮೂರು": 3, "ನಾಲ್ಕು": 4, "ಐದು": 5,
    "ಆರು": 6, "ಏಳು": 7, "ಎಂಟು": 8, "ಒಂಬತ್ತು": 9, "ಹತ್ತು": 10, "ನೂರು": 100,
    # Tamil
    "arai": 0.5, "onru": 1, "ondru": 1, "irandu": 2, "moondru": 3, "naangu": 4,
    "aindhu": 5, "aaru": 6, "ezhu": 7, "ettu": 8, "onbadhu": 9, "pathu": 10,
    "nooru": 100, "aayiram": 1000,
    # Tamil script
    "அரை": 0.5, "ஒன்று": 1, "இரண்டு": 2, "மூன்று": 3, "நான்கு": 4, "ஐந்து": 5,
    "ஆறு": 6, "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9, "பத்து": 10, "நூறு": 100
}

UNITS_SYNONYMS = {
    "kg": ["kg", "kilo", "kilogram", "ಕೆಜಿ", "ಕಿಲೋ", "किलो", "கிலோ"],
    "packet": ["packet", "pkt", "packets", "pack", "packs", "ಪಾಕೆಟ್", "ಪ್ಯಾಕೆಟ್", "पैकेट", "பாக்கெட்"],
    "litre": ["litre", "liter", "litres", "ltr", "ಲೀಟರ್", "लीटर", "லிட்டர்"],
    "piece": ["piece", "pieces", "pcs", "ಪೀಸ್", "पीस", "துண்டு", "எண்ணிக்கை"],
    "box": ["box", "boxes", "ಪೆಟ್ಟಿಗೆ", "बॉक्स", "டப்பா"],
    "bar": ["bar", "bars", "ಸೋಪು", "साबुन", "சோப்"]
}

KNOWN_PRODUCTS = [
    {"canonical": "Aashirvaad Shudh Chakki Atta (5kg)", "aliases": ["atta", "aashirvaad", "aashirvaad atta", "wheat flour", "aata", "ಆಶೀರ್ವಾದ್", "ಗೋಧಿ ಹಿಟ್ಟು", "आटा", "ஆட்டா", "கோதுமை மாவு"]},
    {"canonical": "Fortune Sunlite Refined Sunflower Oil (1L)", "aliases": ["fortune oil", "sunflower oil", "oil", "tel", "yenne", "sunlite", "ಎಣ್ಣೆ", "ಸೂರ್ಯಕಾಂತಿ ಎಣ್ಣೆ", "फॉर्च्यून", "तेल", "எண்ணெய்", "சூரியகாந்தி எண்ணெய்"]},
    {"canonical": "Nandini Toned Fresh Milk (500ml)", "aliases": ["nandini milk", "milk", "doodh", "haalu", "nandini", "ಹಾಲು", "ನಂದಿನಿ", "दूध", "பால்", "நந்தினி பால்"]},
    {"canonical": "Amul Butter Pasteurized (100g)", "aliases": ["amul butter", "butter", "benne", "makhan", "amul", "ಬೆಣ್ಣೆ", "ಮಖನ್", "बटर", "मक्खन", "வெண்ணெய்"]},
    {"canonical": "Tata Salt Vaccum Evaporated (1kg)", "aliases": ["tata salt", "salt", "namak", "uppu", "ಟಾಟಾ ಉಪ್ಪು", "ಉಪ್ಪು", "टाटा नमक", "नमक", "உப்பு"]},
    {"canonical": "Toor Dal Desi Polished (1kg)", "aliases": ["toor dal", "dal", "togari bele", "arhar dal", "ತೊಗರಿ ಬೇಳೆ", "ಬೇಳೆ", "अरहर दाल", "दाल", "துவரம் பருப்பு", "பருப்பு"]},
    {"canonical": "Maggi 2-Minute Masala Noodles (70g)", "aliases": ["maggi", "noodles", "maggi noodles", "ಮ್ಯಾಗಿ", "मसाला मैगी", "मैगी", "மேகி"]},
    {"canonical": "Parle-G Original Glucose Biscuits (250g)", "aliases": ["parle g", "parle-g", "biscuit", "parle", "ಪಾರ್ಲೆ ಜಿ", "ಬಿಸ್ಕತ್ತು", "पारले जी", "बिस्कुट", "பிஸ்கட்"]},
    {"canonical": "Brooke Bond Red Label Tea (250g)", "aliases": ["red label", "tea", "chai", "chaha", "tea powder", "ರೆಡ್ ಲೇಬಲ್", "ಚಹಾ", "ಟೀ ಪುಡಿ", "रेड लेबल", "चाय", "டீ தூள்", "தேயிலை"]},
    {"canonical": "Madhur Pure & Hygienic Sugar (1kg)", "aliases": ["sugar", "shakkara", "sakre", "seeni", "madhur sugar", "ಸಕ್ಕರೆ", "ಶಕ್ಕರ್", "चीनी", "शक्कर", "சர்க்கரை"]},
    {"canonical": "Surf Excel Easy Wash Detergent (1kg)", "aliases": ["surf excel", "detergent", "washing powder", "surf", "ಸರ್ಫ್ ಎಕ್ಸೆಲ್", "ಸರ್ಫ್", "सर्फ एक्सेल", "सर्फ", "சர்ப் எக்செல்"]},
    {"canonical": "Dettol Original Bath Soap (75g)", "aliases": ["dettol", "soap", "dettol soap", "sabun", "ಡೆಟ್ಟಾಲ್", "ಸೋಪ್", "डेटॉल", "साबुन", "டெட்டால்", "சோப்பு"]},
    {"canonical": "Everest Garam Masala (100g)", "aliases": ["garam masala", "everest masala", "masala", "ಗರಂ ಮಸಾಲಾ", "गरम मसाला", "கரம் மசாலா"]},
    {"canonical": "India Gate Basmati Rozzana (1kg)", "aliases": ["basmati rice", "india gate", "rice", "akki", "chawal", "ಅಕ್ಕಿ", "ಬಾಸ್ಮತಿ", "चावल", "बासमती", "அரிசி"]},
    {"canonical": "MTR Sambar Powder (100g)", "aliases": ["sambar powder", "mtr sambar", "mtr", "ಸಾಂಬಾರ್ ಪುಡಿ", "सांभर पाउडर", "சாம்பார் பொடி"]},
    {"canonical": "Vim Dishwash Bar (300g)", "aliases": ["vim bar", "vim", "dishwash bar", "ವಿಮ್ ಬಾರ್", "विम बार", "விம் பார்"]},
    {"canonical": "Lay's India's Magic Masala (50g)", "aliases": ["lays", "chips", "potato chips", "ಲೇಸ್", "ಚಿಪ್ಸ್", "लेस", "चिप्स", "லேஸ் சிப்ஸ்"]}
]

KNOWN_CUSTOMERS = [
    {"canonical": "Ramesh Kumar", "aliases": ["ramesh", "ramesh kumar", "ರಮೇಶ್", "रमेश", "ரமேஷ்", "ரமேஷ்க்கு"]},
    {"canonical": "Suresh Gowda", "aliases": ["suresh", "suresh gowda", "ಸುರೇಶ್", "सुरेश", "சுரேஷ்", "சுரேஷ்க்கு"]},
    {"canonical": "Lakshmi Amma", "aliases": ["lakshmi", "lakshmi amma", "ಲಕ್ಷ್ಮಿ", "ಲಕ್ಷ್ಮಮ್ಮ", "लक्ष्मी", "லட்சுமி"]},
    {"canonical": "Priya Sharma", "aliases": ["priya", "priya sharma", "ಪ್ರಿಯಾ", "प्रिया", "பிரியா"]},
    {"canonical": "Mohammed Farooq", "aliases": ["farooq", "mohammed farooq", "ಫಾರೂಕ್", "फारूक", "பாரூக்"]},
    {"canonical": "Anita Patel", "aliases": ["anita", "anita patel", "ಅನಿತಾ", "अनिता", "அனிதா"]}
]

def extract_amount(text: str) -> Optional[float]:
    """Extract money amount in Rupees from text."""
    # Pattern 1: ₹ 500, Rs. 500, Rs 500, INR 500
    m = re.search(r'(?:₹|rs\.?|inr|roopayi|rupayi|rupaye|rupees|ರೂಪಾಯಿ|रुपये|ரூபாய்)\s*[:=]?\s*(\d+(?:\.\d+)?)', text, re.I)
    if m:
        return float(m.group(1))
    
    # Pattern 2: 500 rupees / 500 rs / 500 rupaye / 500 ರೂಪಾಯಿ
    m2 = re.search(r'(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|inr|roopayi|rupayi|rupaye|rupees|sau|hazaar|ರೂಪಾಯಿ|ರೊಕ್ಕ|रुपये|रुपया|ரூபாய்)', text, re.I)
    if m2:
        val = float(m2.group(1))
        if "sau" in text.lower() or "सौ" in text or "nooru" in text.lower() or "ನೂರು" in text or "நூறு" in text:
            if val < 50: # e.g. 5 sau = 500
                val = val * 100
        if "hazaar" in text.lower() or "हज़ार" in text or "saavira" in text.lower() or "ಸಾfram" in text:
            if val < 50:
                val = val * 1000
        return val

    # Pattern 3: 500 on credit / 500 credit / 500 udhaar / 500 ka udhaar / 500 baaki
    m3 = re.search(r'(\d+(?:\.\d+)?)\s*(?:on\s+credit|credit|udhaar|udhar|khata|khaata|baaki|saala)', text, re.I)
    if m3:
        return float(m3.group(1))

    # Pattern 4: credit of 500 / udhaar 500 / credit 500 / khate mein 500
    m4 = re.search(r'(?:credit|udhaar|udhar|khata|saala|kadan)\s*(?:of|mein|me|ka|ke|ko)?\s*(\d+(?:\.\d+)?)', text, re.I)
    if m4:
        return float(m4.group(1))

    # Pattern 5: bought 500 on credit / bought 500
    m5 = re.search(r'\bbought\s*(\d+(?:\.\d+)?)\b', text, re.I)
    if m5 and any(w in text.lower() for w in ["credit", "udhaar", "udhar", "khata", "rupee", "rs"]):
        return float(m5.group(1))

    # Pattern 6: Bare number in credit / udhaar phrase (e.g. "Ravi 500 credit", "Ravi bought 500 on credit")
    if any(w in text.lower() for w in ["credit", "udhaar", "udhar", "khata", "kadan"]):
        m6 = re.search(r'\b(\d+(?:\.\d+)?)\b', text)
        if m6:
            val = float(m6.group(1))
            if 1 <= val <= 100000:
                return val

    # Word-based numbers: "do sau rupaye" -> 200
    if re.search(r'(?:do|eradu|irandu)\s*(?:sau|nooru|நூறு)', text, re.I):
        return 200.0
    if re.search(r'(?:paanch|aidu|aindhu)\s*(?:sau|nooru|நூறு)', text, re.I):
        return 500.0
    if re.search(r'(?:ek|ondu|ondru)\s*(?:hazaar|saavira)', text, re.I):
        return 1000.0

    return None

def extract_quantity_and_unit(text: str) -> Tuple[Optional[float], Optional[str]]:
    """Extract quantity and unit from text."""
    # Check for digit + unit pattern e.g. "2 packet", "500 ml", "1 kg"
    match = re.search(r'(\d+(?:\.\d+)?)\s*(kg|kilo|kilogram|packet|pkt|packs?|litre|litres|ltr|l|ml|piece|pieces|pcs|box|boxes|bar|bars|ಪಾಕೆಟ್|ಲೀಟರ್|ಕೆಜಿ|किलो|पैकेट|लीटर|கிலோ|பாக்கெட்|லிட்டர்)?', text, re.I)
    
    qty = None
    unit = None
    
    if match:
        qty = float(match.group(1))
        raw_unit = match.group(2)
        if raw_unit:
            raw_unit = raw_unit.lower()
            for std_unit, synonyms in UNITS_SYNONYMS.items():
                if raw_unit in synonyms:
                    unit = std_unit
                    break
            if not unit:
                unit = raw_unit
    
    # Check word-based numbers if no numeric digits matched
    if qty is None:
        words = text.lower().split()
        for word in words:
            cleaned = re.sub(r'[^\w]', '', word)
            if cleaned in NUMBERS_MAP:
                qty = NUMBERS_MAP[cleaned]
                break

    # Look for standalone unit if quantity found but unit wasn't attached
    if qty is not None and unit is None:
        for std_unit, synonyms in UNITS_SYNONYMS.items():
            for syn in synonyms:
                if re.search(r'\b' + re.escape(syn) + r'\b', text, re.I):
                    unit = std_unit
                    break
            if unit:
                break
                
    return qty, unit

def match_product(text: str) -> Optional[str]:
    """Match mentioned product to canonical database inventory item."""
    text_lower = text.lower()
    best_match = None
    best_len = 0
    for prod in KNOWN_PRODUCTS:
        for alias in prod["aliases"]:
            if alias.lower() in text_lower:
                if len(alias) > best_len:
                    best_match = prod["canonical"]
                    best_len = len(alias)
    return best_match

def match_customer(text: str) -> Optional[str]:
    """Match mentioned customer name."""
    text_lower = text.lower()
    for cust in KNOWN_CUSTOMERS:
        for alias in cust["aliases"]:
            if alias.lower() in text_lower:
                return cust["canonical"]
    
    # Generic customer recognition (e.g. "Ravi", "Mahesh", "Sita", "Raghu")
    m = re.search(r'\b([A-Z][a-z]+)\s*(?:ko|ge|kku|ne|inda|ku|bought|took)\b', text)
    if m:
        return m.group(1)
    
    # Also check if text starts with a capitalized name followed by bought/purchased/took
    m2 = re.search(r'^(?:[A-Z][a-z]+)', text)
    if m2:
        candidate = m2.group(0)
        if candidate.lower() not in ["sold", "sell", "record", "check", "today", "show", "give"]:
            return candidate
    return None

SALE_SEPARATORS = r'(?:\s+and\s+|\s+aur\s+|\s+mattu\s+|\s+agaligoo\s+|\s*,\s*|\s+evam\s+|\s+ಮತ್ತು\s+|\s+और\s+|\s+மற்றும்\s+)'

def parse_multi_items_for_sale(text: str) -> List[Dict[str, Any]]:
    """Parse multiple products and quantities from a single sale utterance."""
    sale_verbs_pattern = r'\b(?:sold|becha|bika|maaratavaitu|vittom|sell|kodisidhe|vitradhu|kotte|marite|ಮಾರಿದೆ|ಮಾರಾಟ|बेचा|बिका|விற்றது|விற்பனை|bought|took|thagondu)\b'
    text_stripped = re.sub(sale_verbs_pattern, ' ', text, flags=re.I)
    text_stripped = re.sub(r'\d+\s*(?:rupaye?|rupees?|rupayi|₹|rs\.?)\s*(?:mein|me|ke|ka)?\s*$', '', text_stripped, flags=re.I)

    segments = re.split(SALE_SEPARATORS, text_stripped, flags=re.I)
    items = []
    for segment in segments:
        segment = segment.strip()
        if not segment or len(segment) < 2:
            continue
        product = match_product(segment)
        if not product:
            continue
        qty, unit = extract_quantity_and_unit(segment)
        items.append({
            "product": product,
            "quantity": qty if qty is not None else 1.0,
            "unit": unit or "pcs"
        })
    return items

class LocalMultilingualParser:
    """Rich rule-based NLP parser for Kirana store voice actions."""
    
    def parse(self, text: str, pending_context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        text_clean = text.strip()
        text_lower = text_clean.lower()

        # Handle multi-turn clarification resolution if pending_context exists
        if pending_context and pending_context.get("needs_clarification"):
            return self._resolve_clarification(text_clean, pending_context)

        # 1. Check for Daily Summary / Hisab
        if any(w in text_lower for w in [
            "summary", "hisab", "report", "total sale", "today's sale", "todays sale",
            "aaj ka hisab", "aajina hisab", "indraya hisab", "daily summary", "eshtu aithu",
            "kitna bika", "aaj kitna hua", "ಇವತ್ತಿನ ಲೆಕ್ಕ", "ದಿನದ ಲೆಕ್ಕ", "आज का हिसाब", "இன்றைய கணக்கு"
        ]):
            return {
                "intent": "daily_summary",
                "entities": {},
                "confidence": 0.96,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": "Fetching today's shop summary..."
            }

        # 2. Check for Low Stock / Inventory Alerts
        if any(w in text_lower for w in [
            "low stock", "alert", "khatam hone wala", "running out", "khali aagide",
            "kam stock", "stock alerts", "ಕಡಿಮೆ ಸ್ಟಾಕ್", "ಸ್ಟಾಕ್ ಎಚ್ಚರಿಕೆ", "कम स्टॉक", "குறைந்த இருப்பு"
        ]):
            return {
                "intent": "low_stock_alerts",
                "entities": {},
                "confidence": 0.95,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": "Checking low stock alerts across inventory..."
            }

        # 3. Check for Stock Query (Check Stock)
        if any(w in text_lower for w in [
            "stock", "kitna hai", "eshtu ide", "evvalavu irukku", "how much stock",
            "bacha hai", "ulidide", "iruppu", "check stock", "ಸ್ಟಾಕ್ ಎಷ್ಟು", "ಎಷ್ಟು ಉಳಿದಿದೆ",
            "कितना बचा है", "कितना स्टॉक", "எவ்வளவு இருப்பு", "கையிருப்பு"
        ]) and not any(w in text_lower for w in ["becha", "sale", "sold", "maaratavaitu"]):
            matched_prod = match_product(text_clean)
            if not matched_prod:
                return {
                    "intent": "check_stock",
                    "entities": {},
                    "confidence": 0.85,
                    "requires_clarification": True,
                    "clarification_question": "Which product's stock would you like to check? (e.g., Milk, Atta, Oil)",
                    "pending_context": {"intent": "check_stock", "needs_clarification": True, "field": "product"},
                    "response_text": "Please tell me which product you are asking about."
                }
            return {
                "intent": "check_stock",
                "entities": {"product": matched_prod},
                "confidence": 0.95,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": f"Checking available stock for {matched_prod}."
            }

        # 4. Check for Customer Balance (Khata / Udhaar Check)
        if any(w in text_lower for w in [
            "balance", "khata", "udhaar kitna", "kitna udhaar", "kitna baaki", "eshtu baaki", "evvalavu meedhi",
            "how much balance", "eshtu kodbeku", "ಬಾಕಿ ಎಷ್ಟು", "ಬಾಕಿ",
            "ಖಾತೆ", "उधार कितना है", "कितना उधार बाकी है", "कितना उधार", "उधार बाकी", "खाता चेक", "हिसाब",
            "பாக்கி எவ்வளவு", "கடன் பாக்கி", "கடன் எவ்வளவு"
        ]) and not any(w in text_lower for w in ["diya", "likho", "bari", "eludhu", "jama", "paid", "banthu"]):
            customer = match_customer(text_clean)
            if not customer:
                return {
                    "intent": "check_balance",
                    "entities": {},
                    "confidence": 0.85,
                    "requires_clarification": True,
                    "clarification_question": "Whose Khata or credit balance would you like to check?",
                    "pending_context": {"intent": "check_balance", "needs_clarification": True, "field": "customer"},
                    "response_text": "Please specify the customer name to view their credit balance."
                }
            return {
                "intent": "check_balance",
                "entities": {"customer": customer},
                "confidence": 0.96,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": f"Retrieving credit ledger balance for {customer}."
            }

        # 5. Check for Credit Settlement / Repayment (Jama kiya / Paid / Banthu / Koduthan)
        if any(w in text_lower for w in [
            "jama", "repaid", "settled", "paid credit", "paise diye", "duggu kottaru",
            "banthu", "kottiddare", "jamaa", "koduthaar", "repayment", "udhaar chukaya",
            "जमा किया", "पैसे दिए", "ಸಾಲ ತೀರಿಸಿದರು", "ದುಡ್ಡು ಕೊಟ್ಟರು", "கடன் அடைத்தார்", "பணம் கொடுத்தார்"
        ]):
            customer = match_customer(text_clean)
            amount = extract_amount(text_clean)

            if not customer and not amount:
                return {
                    "intent": "settle_credit",
                    "entities": {},
                    "confidence": 0.85,
                    "requires_clarification": True,
                    "clarification_question": "Who paid and how much amount was received? (e.g. 'Ramesh paid 500 rupees')",
                    "pending_context": {"intent": "settle_credit", "needs_clarification": True, "field": "customer_and_amount"},
                    "response_text": "Please provide the customer name and payment amount."
                }
            if not customer:
                return {
                    "intent": "settle_credit",
                    "entities": {"amount": amount},
                    "confidence": 0.88,
                    "requires_clarification": True,
                    "clarification_question": f"Got ₹{amount}. Which customer paid this amount?",
                    "pending_context": {"intent": "settle_credit", "needs_clarification": True, "field": "customer", "amount": amount},
                    "response_text": f"Recorded ₹{amount}. Who is the customer?"
                }
            if not amount:
                return {
                    "intent": "settle_credit",
                    "entities": {"customer": customer},
                    "confidence": 0.88,
                    "requires_clarification": True,
                    "clarification_question": f"How much money did {customer} pay today?",
                    "pending_context": {"intent": "settle_credit", "needs_clarification": True, "field": "amount", "customer": customer},
                    "response_text": f"How much did {customer} settle?"
                }

            return {
                "intent": "settle_credit",
                "entities": {"customer": customer, "amount": amount},
                "confidence": 0.96,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": f"Received repayment of ₹{amount} from {customer}."
            }

        # 6. Check for Credit Issued (Udhaar / Khata Entry / Baaki / Saala)
        if any(w in text_lower for w in [
            "udhaar", "credit", "khate", "saala", "kadan", "baaki likho", "udhar",
            "ಉದ್ಧಾರ", "ಸಾಲ", "ಖಾತೆಗೆ ಬರೆ", "उधार", "खाते में लिखो", "கடன்", "கடன் எழுது"
        ]):
            customer = match_customer(text_clean)
            amount = extract_amount(text_clean)
            product = match_product(text_clean)
            qty, unit = extract_quantity_and_unit(text_clean)

            if not customer:
                return {
                    "intent": "record_credit",
                    "entities": {"amount": amount, "product": product, "quantity": qty, "unit": unit},
                    "confidence": 0.86,
                    "requires_clarification": True,
                    "clarification_question": "Whom should this credit/udhaar be recorded for?",
                    "pending_context": {"intent": "record_credit", "needs_clarification": True, "field": "customer", "amount": amount, "product": product, "quantity": qty, "unit": unit},
                    "response_text": "Please mention the customer name for this credit entry."
                }
            if not amount and not product:
                return {
                    "intent": "record_credit",
                    "entities": {"customer": customer},
                    "confidence": 0.85,
                    "requires_clarification": True,
                    "clarification_question": f"What amount or items did {customer} take on udhaar/credit?",
                    "pending_context": {"intent": "record_credit", "needs_clarification": True, "field": "amount_or_item", "customer": customer},
                    "response_text": f"How much credit or what items did {customer} take?"
                }

            return {
                "intent": "record_credit",
                "entities": {"customer": customer, "amount": amount, "product": product, "quantity": qty, "unit": unit},
                "confidence": 0.95,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": f"Recording credit for {customer} of ₹{amount if amount else 'items'}."
            }

        # 7. Check for Purchase / Wholesale Restock / Expense / Received Stock
        if any(w in text_lower for w in [
            "purchased", "kharida", "wholesale", "restock", "kharcha", "expense",
            "tandiddeve", "marukatta", "received", "received packets", "aaya", "stock aaya",
            "ಖರೀದಿ", "ಖರ್ಚು", "ಸ್ಟಾಕ್ ಬಂತು", "ಬಂತು", "खरीदा", "खर्चा", "स्टॉक आया", "கொள்முதல்", "செலவு", "வந்தது"
        ]):
            amount = extract_amount(text_clean)
            product = match_product(text_clean)
            qty, unit = extract_quantity_and_unit(text_clean)
            
            # E.g. "Received packets today" -> product and qty missing
            if not product or not qty:
                if not amount:
                    return {
                        "intent": "record_expense",
                        "entities": {"product": product, "quantity": qty, "unit": unit},
                        "confidence": 0.85,
                        "requires_clarification": True,
                        "clarification_question": "Which product and how many units were received/restocked? (e.g. 'Received 10 packets Nandini Milk')",
                        "pending_context": {"intent": "record_expense", "needs_clarification": True, "field": "product_and_qty", "product": product, "quantity": qty},
                        "response_text": "Please tell me the product name and quantity received."
                    }

            return {
                "intent": "record_expense",
                "entities": {"amount": amount, "product": product, "quantity": qty, "unit": unit},
                "confidence": 0.94,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": f"Recording restock / purchase of {qty or ''} {unit or ''} {product or ''}."
            }

        # 8. Check for Sale (Record Sale)
        is_sale_intent = any(w in text_lower for w in [
            "sale", "sold", "becha", "bika", "maaratavaitu", "kotte", "vitradhu",
            "sell", "vittom", "kodisidhe", "bought", "took", "liya", "kharida", "thagondu",
            "ಮಾರಾಟ", "ಮಾರಿದೆ", "ತಗೊಂಡ್ರು", "ತಗೊಂಡಿದ್ದಾರೆ", "बेचा", "बिका", "लिया", "விற்பனை", "விற்றது", "வாங்கினார்"
        ])

        product = match_product(text_clean)
        qty, unit = extract_quantity_and_unit(text_clean)
        amount = extract_amount(text_clean)
        customer = match_customer(text_clean)

        if is_sale_intent or product or amount:
            multi_items = parse_multi_items_for_sale(text_clean)
            if len(multi_items) >= 2:
                return {
                    "intent": "record_sale",
                    "entities": {
                        "items": multi_items,
                        "amount": amount,
                        "customer": customer,
                        "is_multi_item": True
                    },
                    "confidence": 0.96,
                    "requires_clarification": False,
                    "clarification_question": None,
                    "response_text": f"Logging multi-item sale ({len(multi_items)} items)."
                }

            # Special check: e.g. "Ravi bought milk" -> customer Ravi, product milk, missing quantity!
            if product and not qty and not amount:
                cust_prefix = f"for {customer} " if customer else ""
                return {
                    "intent": "record_sale",
                    "entities": {"product": product, "customer": customer},
                    "confidence": 0.88,
                    "requires_clarification": True,
                    "clarification_question": f"How much {product} was bought/sold {cust_prefix}(e.g., 1 litre, 2 packets)?",
                    "pending_context": {"intent": "record_sale", "needs_clarification": True, "field": "quantity_or_amount", "product": product, "customer": customer},
                    "response_text": f"How many packets or litres of {product} were sold?"
                }

            if not product and not amount:
                return {
                    "intent": "record_sale",
                    "entities": {},
                    "confidence": 0.80,
                    "requires_clarification": True,
                    "clarification_question": "Which item or what amount was sold? (e.g., 'Sold 2 packets Nandini milk' or 'Sold for 150 rupees')",
                    "pending_context": {"intent": "record_sale", "needs_clarification": True, "field": "sale_details"},
                    "response_text": "Please provide the product and quantity or sale amount."
                }

            return {
                "intent": "record_sale",
                "entities": {"product": product, "quantity": qty or 1.0, "unit": unit, "amount": amount, "customer": customer},
                "confidence": 0.95,
                "requires_clarification": False,
                "clarification_question": None,
                "response_text": f"Logging sale: {qty or ''} {unit or ''} {product or ''} {f'for ₹{amount}' if amount else ''}."
            }

        # Fallback / General Utterance
        return {
            "intent": "unknown",
            "entities": {"raw_text": text_clean},
            "confidence": 0.40,
            "requires_clarification": True,
            "clarification_question": "I didn't quite catch that. Try saying: 'Sold 2 Nandini milk', 'Ramesh ko 200 udhaar likho', or 'Today's summary'.",
            "pending_context": None,
            "response_text": "Sorry, could you repeat that with item name or amount?"
        }

    def _resolve_clarification(self, text: str, context: Dict[str, Any]) -> Dict[str, Any]:
        """Resolves an answer to a clarification question from previous turn."""
        intent = context.get("intent")
        field = context.get("field")

        if field == "product":
            prod = match_product(text)
            if prod:
                return {
                    "intent": intent,
                    "entities": {"product": prod},
                    "confidence": 0.95,
                    "requires_clarification": False,
                    "clarification_question": None,
                    "response_text": f"Found {prod}."
                }
            return {
                "intent": intent,
                "entities": {},
                "confidence": 0.70,
                "requires_clarification": True,
                "clarification_question": f"Could you name a known store product like Milk, Atta, Oil, Salt, or Tea?",
                "pending_context": context,
                "response_text": "Product not found. Please try again."
            }

        elif field == "customer":
            cust = match_customer(text)
            if cust:
                entities = {"customer": cust}
                if "amount" in context and context["amount"]:
                    entities["amount"] = context["amount"]
                if "product" in context and context["product"]:
                    entities["product"] = context["product"]
                if "quantity" in context and context["quantity"]:
                    entities["quantity"] = context["quantity"]
                return {
                    "intent": intent,
                    "entities": entities,
                    "confidence": 0.95,
                    "requires_clarification": False,
                    "clarification_question": None,
                    "response_text": f"Understood, customer is {cust}."
                }
            return {
                "intent": intent,
                "entities": {},
                "confidence": 0.75,
                "requires_clarification": True,
                "clarification_question": "Could you repeat the customer's name clearly? (e.g. Ramesh, Suresh, Lakshmi)",
                "pending_context": context,
                "response_text": "Customer not recognized."
            }

        elif field == "amount":
            amt = extract_amount(text)
            if amt:
                entities = {"amount": amt}
                if "customer" in context and context["customer"]:
                    entities["customer"] = context["customer"]
                return {
                    "intent": intent,
                    "entities": entities,
                    "confidence": 0.95,
                    "requires_clarification": False,
                    "clarification_question": None,
                    "response_text": f"Understood, amount is ₹{amt}."
                }
            return {
                "intent": intent,
                "entities": {},
                "confidence": 0.75,
                "requires_clarification": True,
                "clarification_question": "Please state the numerical rupee amount (e.g. 200 or 500 rupees).",
                "pending_context": context,
                "response_text": "Amount not found."
            }

        elif field in ["quantity_or_amount", "amount_or_item", "customer_and_amount", "sale_details"]:
            # Parse fresh with full utterance combined
            prod = match_product(text) or context.get("product")
            qty, unit = extract_quantity_and_unit(text)
            amt = extract_amount(text)
            cust = match_customer(text) or context.get("customer")

            entities = {}
            if prod: entities["product"] = prod
            if qty: entities["quantity"] = qty
            if unit: entities["unit"] = unit
            if amt: entities["amount"] = amt
            if cust: entities["customer"] = cust

            if (intent == "record_sale" and (qty or amt)) or \
               (intent == "record_credit" and (amt or prod)) or \
               (intent == "settle_credit" and (amt and cust)):
                return {
                    "intent": intent,
                    "entities": entities,
                    "confidence": 0.94,
                    "requires_clarification": False,
                    "clarification_question": None,
                    "response_text": "Details updated successfully."
                }

        # If still unresolved, fall back to standard parse of text
        return self.parse(text)

class HybridIntelligenceEngine:
    """
    Hybrid Intelligence Router:
    Uses zero-key LocalMultilingualParser by default.
    Upgrades to Gemini LLM if GEMINI_API_KEY is available.
    """
    def __init__(self):
        self.local_parser = LocalMultilingualParser()
        self.api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.is_llm_active = bool(self.api_key)
        if self.is_llm_active:
            logger.info("GEMINI_API_KEY detected. Gemini AI engine enabled.")
        else:
            logger.info("Zero-Key mode: Local Multilingual Voice Engine active.")

    def get_status(self) -> Dict[str, Any]:
        return {
            "mode": "Gemini AI Engine" if self.is_llm_active else "Local Voice Engine (Zero-Key)",
            "has_api_key": self.is_llm_active,
            "languages_supported": ["en-IN", "hi-IN", "kn-IN", "ta-IN", "Hinglish", "Kanglish"]
        }

    def process_query(self, text: str, language: str = "en-IN", pending_context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        # Always run local parser first for lightning-fast edge performance & zero-key guarantee
        local_result = self.local_parser.parse(text, pending_context)

        # If LLM is active and local parser had low confidence or unknown intent, query Gemini
        if self.is_llm_active and local_result.get("confidence", 0) < 0.85:
            try:
                import urllib.request
                url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={self.api_key}"
                prompt = f"""
                You are KiranaVoice assistant. Parse this Indian Kirana shop audio utterance into JSON:
                Utterance: "{text}"
                Language: {language}
                Supported Intents: record_sale, record_credit, settle_credit, check_stock, check_balance, daily_summary, record_expense, low_stock_alerts.
                Return ONLY a JSON object with:
                "intent": string,
                "entities": {{"product": str or null, "quantity": float or null, "unit": str or null, "customer": str or null, "amount": float or null}},
                "confidence": float (0.0 to 1.0),
                "requires_clarification": bool,
                "clarification_question": str or null,
                "response_text": str
                """
                req_data = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode("utf-8")
                req = urllib.request.Request(url, data=req_data, headers={"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=4) as response:
                    res_body = json.loads(response.read().decode("utf-8"))
                    cand = res_body["candidates"][0]["content"]["parts"][0]["text"]
                    clean_json = re.search(r'\{.*\}', cand, re.DOTALL)
                    if clean_json:
                        return json.loads(clean_json.group(0))
            except Exception as e:
                logger.warning(f"Gemini API fallback error, keeping local result: {e}")

        return local_result
