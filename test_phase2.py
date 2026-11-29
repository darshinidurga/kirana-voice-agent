import sys
sys.path.insert(0, r'C:\Users\Darshini Durga\.gemini\antigravity\scratch\kiranavoice')
from backend.database import init_db
from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)
init_db()

print("=== PHASE 2 MULTI-ITEM & MULTILINGUAL TESTS ===")

# Test 1: multi-item, 'and' separator
r1 = client.post('/api/voice/process', json={'text': 'Sold 2 packets of milk and 1 kg sugar', 'role': 'owner'}).json()
assert r1['intent'] == 'record_sale', f"T1 intent wrong: {r1['intent']}"
sold1 = r1.get('extra_data', {}).get('items_sold', [])
assert len(sold1) == 2, f"T1 expected 2 items sold, got {len(sold1)}: {sold1}"
print(f"PASS 1: {r1['response_text']}")
for i in sold1:
    print(f"  {i['product']}: {i['stock_before']}→{i['stock_after']} {i['unit']} | subtotal ₹{i['subtotal']}")

# Test 2: comma separator
r2 = client.post('/api/voice/process', json={'text': '2 packets milk, 3 Parle-G biscuits sold', 'role': 'owner'}).json()
assert r2['intent'] == 'record_sale', f"T2: {r2['intent']}"
sold2 = r2.get('extra_data', {}).get('items_sold', [])
assert len(sold2) == 2, f"T2 expected 2 items, got {len(sold2)}"
print(f"PASS 2: {r2['response_text']}")

# Test 3: Hinglish with explicit rupaye amount
r3 = client.post('/api/voice/process', json={'text': '5 packet maggi becha 70 rupaye mein', 'role': 'owner'}).json()
assert r3['intent'] == 'record_sale', f"T3: {r3['intent']}"
amt3 = r3.get('extra_data', {}).get('total_amount')
assert amt3 == 70.0, f"T3 amount expected 70, got {amt3}"
print(f"PASS 3: {r3['response_text']}")

# Test 4: Kanglish credit
r4 = client.post('/api/voice/process', json={'text': 'Suresh ge 300 rupayi udhar bari', 'role': 'owner'}).json()
assert r4['intent'] == 'record_credit', f"T4: {r4['intent']}"
assert r4['requires_clarification'] is False, f"T4 clarify unexpected: {r4}"
print(f"PASS 4: {r4['response_text']}")

# Test 5: Hindi daily summary
r5 = client.post('/api/voice/process', json={'text': 'Aaj ka hisab batao', 'role': 'owner'}).json()
assert r5['intent'] == 'daily_summary', f"T5: {r5['intent']}"
print(f"PASS 5: {r5['response_text']}")

# Test 6: Tamil stock check with kaiirruppu
r6 = client.post('/api/voice/process', json={'text': 'பால் எவ்வளவு கையிருப்பு உள்ளது?', 'role': 'owner'}).json()
assert r6['intent'] == 'check_stock', f"T6: {r6['intent']}"
print(f"PASS 6: {r6['response_text']}")

# Test 7: Kannada stock check
r7 = client.post('/api/voice/process', json={'text': 'ಹಾಲು ಎಷ್ಟು ಉಳಿದಿದೆ?', 'role': 'owner'}).json()
assert r7['intent'] == 'check_stock', f"T7: {r7['intent']}"
print(f"PASS 7: {r7['response_text']}")

# Test 8: Ambiguous — only qty, no product → must ask for clarification
r8 = client.post('/api/voice/process', json={'text': 'do packet', 'role': 'owner'}).json()
assert r8['requires_clarification'] is True, f"T8 should clarify, got: {r8}"
print(f"PASS 8 (clarify): {r8.get('clarification_question') or r8.get('response_text')}")

# Test 9: Ravi bought milk — missing qty
r9 = client.post('/api/voice/process', json={'text': 'Ravi bought milk', 'role': 'owner'}).json()
assert r9['requires_clarification'] is True, f"T9 should clarify, got: {r9}"
print(f"PASS 9 (clarify): {r9.get('clarification_question')}")

# Test 10: Tamil credit 
r10 = client.post('/api/voice/process', json={'text': 'ரமேஷ்க்கு 200 ரூபாய் கடன் எழுது', 'role': 'owner'}).json()
assert r10['intent'] == 'record_credit', f"T10: {r10['intent']}"
assert r10['requires_clarification'] is False, f"T10 clarify: {r10}"
print(f"PASS 10: {r10['response_text']}")

client.post('/api/demo/reset')
print()
print("ALL 10 PHASE-2 VOICE CHECKS PASSED!")
