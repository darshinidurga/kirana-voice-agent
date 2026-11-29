from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any

class ShopSettingsModel(BaseModel):
    shop_name: str = "Lakshmi Venkateshwara Provisions"
    owner_name: str = "Manjunath Gowda"
    location: str = "Malleshwaram, Bengaluru"
    default_language: str = "kn-IN"
    upi_vpa: str = "kirana.manju@upi"

class InventoryItemModel(BaseModel):
    id: Optional[int] = None
    name: str
    local_name: Optional[str] = ""
    category: str = "General"
    quantity: float
    unit: str = "pcs"
    cost_price: float = 0.0
    selling_price: float
    min_stock_alert: float = 5.0
    expiry_date: Optional[str] = None
    barcode: Optional[str] = None

class CustomerModel(BaseModel):
    id: Optional[int] = None
    name: str
    phone: str = ""
    credit_limit: float = 2000.0
    balance: float = 0.0
    last_transaction_at: Optional[str] = None

class TransactionModel(BaseModel):
    id: Optional[int] = None
    type: str # sale, purchase, credit_issued, credit_payment, refund
    amount: float
    details: str
    customer_id: Optional[int] = None
    customer_name: Optional[str] = None
    timestamp: Optional[str] = None
    role: str = "owner"
    status: str = "completed" # completed, pending_approval, rejected

class VoiceQueryRequest(BaseModel):
    text: str
    language: Optional[str] = "en-IN" # en-IN, hi-IN, kn-IN, ta-IN
    preferred_lang: Optional[str] = None # en-IN, hi-IN, kn-IN, ta-IN
    role: Optional[str] = "owner" # owner or staff
    session_id: Optional[str] = "default"
    pending_context: Optional[Dict[str, Any]] = None

class ClarificationResponse(BaseModel):
    session_id: str
    field_to_fill: str
    value: Any

class OfflineActionItem(BaseModel):
    id: str
    action_type: str
    payload: Dict[str, Any]
    role: str = "staff"
    client_timestamp: str

class OfflineSyncBatch(BaseModel):
    actions: List[OfflineActionItem]

class ApprovalActionModel(BaseModel):
    approval_id: int
    decision: str # approve or reject
    owner_notes: Optional[str] = ""

class UPICheckRequest(BaseModel):
    customer_id: int
    amount: float
    reference_id: Optional[str] = None
