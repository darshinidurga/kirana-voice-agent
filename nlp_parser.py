"""
KiranaVoice NLP Parser Module (Root Alias)
"""
from backend.nlp_engine import (
    HybridIntelligenceEngine,
    LocalMultilingualParser,
    match_product,
    match_customer,
    extract_amount,
    extract_quantity_and_unit,
    parse_multi_items_for_sale,
    KNOWN_PRODUCTS,
    KNOWN_CUSTOMERS
)

_default_engine = HybridIntelligenceEngine()

def parse_kirana_query(text: str, language: str = "en-IN", pending_context=None):
    return _default_engine.process_query(text, language=language, pending_context=pending_context)

__all__ = [
    "HybridIntelligenceEngine",
    "LocalMultilingualParser",
    "parse_kirana_query",
    "match_product",
    "match_customer",
    "extract_amount",
    "extract_quantity_and_unit",
    "parse_multi_items_for_sale",
    "KNOWN_PRODUCTS",
    "KNOWN_CUSTOMERS"
]
