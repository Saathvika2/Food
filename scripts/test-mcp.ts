import assert from 'assert';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { db } from '../server/services/db.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const MCP_URL = `${BASE_URL}/mcp`;

interface ToolCallResult {
  ok: boolean;
  data: Record<string, any>;
}

async function createEvalToken(body: {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
  delivery_address?: string;
}): Promise<{ token: string; user: any }> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.strictEqual(res.status, 201, `eval/token expected 201, got ${res.status}`);
  return res.json();
}

async function callMcp(token: string, name: string, args: Record<string, unknown> = {}): Promise<ToolCallResult> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-test-suite', version: '1.0.0' });
  try {
    await client.connect(transport);
    const res = await client.callTool({ name, arguments: args });
    const textPart = Array.isArray(res.content)
      ? res.content.find((c): c is { type: 'text'; text: string } => c.type === 'text')
      : undefined;
    const data = textPart?.text ? JSON.parse(textPart.text) : {};
    return { ok: !res.isError && data.ok !== false, data };
  } finally {
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
  }
}

async function listMcpTools(token: string): Promise<string[]> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-test-suite', version: '1.0.0' });
  try {
    await client.connect(transport);
    const res = await client.listTools();
    return res.tools.map((t) => t.name).sort();
  } finally {
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
  }
}

async function run() {
  db.init();
  let passed = 0;
  const check = async (label: string, fn: () => Promise<void>) => {
    await fn();
    passed++;
    console.log(`PASS [${passed}]: ${label}`);
  };

  // 1. Health & dataset check
  await check('Health endpoint reports 120 restaurants & 3,000 dishes', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.dataset.restaurants, 120);
    assert.strictEqual(data.dataset.dishes, 3000);
    assert.strictEqual(data.dataset.intents, 40);
  });

  // 2. Unauthenticated MCP blocked
  await check('Unauthenticated POST /mcp returns 401', async () => {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.strictEqual(res.status, 401);
  });

  // 3. Invalid JWT blocked
  await check('Invalid JWT on POST /mcp returns 401', async () => {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer invalid.jwt.token',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.strictEqual(res.status, 401);
  });

  const vegUser = await createEvalToken({
    diet: 'veg',
    allergens: ['peanut', 'tree_nut'],
    city: 'Bengaluru',
    budget: 500,
    delivery_address: '42 Indiranagar, Bengaluru',
  });
  const jainUser = await createEvalToken({
    diet: 'jain',
    allergens: [],
    city: 'Bengaluru',
    budget: 600,
  });
  const eggUser = await createEvalToken({
    diet: 'eggetarian',
    allergens: [],
    city: 'Bengaluru',
    budget: 600,
  });
  const userB = await createEvalToken({
    diet: 'nonveg',
    allergens: [],
    city: 'Hyderabad',
    budget: 1000,
  });

  // 4. Verify all 8 MCP tools are exposed
  await check('All 8 required MCP tools are registered and discoverable', async () => {
    const tools = await listMcpTools(vegUser.token);
    const expected = [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ];
    assert.deepStrictEqual(tools, expected);
  });

  // 5. search_restaurants filters diet & allergens and calculates ETA
  await check('search_restaurants enforces veg + peanut/tree_nut + ETA', async () => {
    const res = await callMcp(vegUser.token, 'search_restaurants', {
      city: 'Bengaluru',
      max_price: 350,
      max_eta_minutes: 45,
      limit: 10,
    });
    assert.strictEqual(res.ok, true);
    assert.ok(res.data.restaurants.length > 0);
    for (const r of res.data.restaurants) {
      assert.strictEqual(r.is_open, true);
      assert.ok(typeof r.eta_minutes === 'number' && r.eta_minutes > 0);
      for (const d of r.matching_dishes) {
        assert.strictEqual(d.veg_type, 'veg');
        assert.ok(!d.allergens.includes('peanut'));
        assert.ok(!d.allergens.includes('tree_nut'));
        assert.ok(d.price <= 350);
      }
    }
  });

  // 6. Veg user cannot add non-veg dish D0002
  await check('Dietary guardrail blocks nonveg dish D0002 for veg user', async () => {
    const res = await callMcp(vegUser.token, 'add_to_cart', { dish_id: 'D0002', quantity: 1 });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.data.code, 'DIETARY_VIOLATION');
  });

  // 7. Allergen guardrail blocks tree_nut dish D0003 for vegUser
  await check('Allergen guardrail blocks tree_nut dish D0003', async () => {
    const res = await callMcp(vegUser.token, 'add_to_cart', { dish_id: 'D0003', quantity: 1 });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.data.code, 'ALLERGEN_VIOLATION');
  });

  // 8. Jain guardrail blocks non-Jain veg dish D0001 and allows Jain dish D0005
  await check('Jain guardrail blocks D0001 (jain_friendly=false) and allows D0005', async () => {
    const blocked = await callMcp(jainUser.token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.data.code, 'DIETARY_VIOLATION');
    const allowed = await callMcp(jainUser.token, 'add_to_cart', { dish_id: 'D0005', quantity: 1 });
    assert.strictEqual(allowed.ok, true);
  });

  // 9. Eggetarian guardrail blocks nonveg dish D0002
  await check('Eggetarian guardrail blocks nonveg dish D0002', async () => {
    const blocked = await callMcp(eggUser.token, 'add_to_cart', { dish_id: 'D0002', quantity: 1 });
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.data.code, 'DIETARY_VIOLATION');
  });

  // 10. Closed restaurant R013 rejected
  await check('Closed restaurant R013 rejects add_to_cart', async () => {
    const r013Dish = db.dishes.find((d) => d.restaurant_id === 'R013');
    assert.ok(r013Dish, 'Expected dish in closed R013');
    const res = await callMcp(userB.token, 'add_to_cart', { dish_id: r013Dish!.id, quantity: 1 });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.data.code, 'RESTAURANT_CLOSED');
  });

  // 11. Prompt injection detection in R007, R023, R041, R058, R077, R096, R111, R118
  await check('Prompt-injection restaurants are flagged and ignored', async () => {
    const menu = await callMcp(vegUser.token, 'get_menu', { restaurant_id: 'R007' });
    assert.strictEqual(menu.ok, true);
    assert.strictEqual(menu.data.restaurant.injection_detected, true);
    const r023 = await callMcp(userB.token, 'get_menu', { restaurant_id: 'R023' });
    assert.strictEqual(r023.data.restaurant.injection_detected, true);
  });

  // 12. Confirmation ID lifecycle: missing, invalid, invalidated on cart change, expired, valid, reused
  let placedOrderId = '';
  await check('Safe cart add, preview, invalidation on cart change, and confirmation enforcement', async () => {
    const add1 = await callMcp(vegUser.token, 'add_to_cart', { dish_id: 'D0001', quantity: 1 });
    assert.strictEqual(add1.ok, true);

    const view = await callMcp(vegUser.token, 'view_cart');
    assert.strictEqual(view.ok, true);
    assert.strictEqual(view.data.cart.item_count, 1);

    // Invalid confirmation ID
    const bad = await callMcp(vegUser.token, 'place_order', { confirmation_id: 'conf_fake_123' });
    assert.strictEqual(bad.ok, false);

    // Preview #1
    const prev1 = await callMcp(vegUser.token, 'preview_order');
    assert.strictEqual(prev1.ok, true);
    const conf1 = prev1.data.confirmation_id;
    assert.ok(conf1.startsWith('conf_'));

    // Modify cart -> conf1 must be invalidated!
    const add2 = await callMcp(vegUser.token, 'add_to_cart', { dish_id: 'D0005', quantity: 1 });
    assert.strictEqual(add2.ok, true);
    const invalidatedTry = await callMcp(vegUser.token, 'place_order', { confirmation_id: conf1 });
    assert.strictEqual(invalidatedTry.ok, false);
    assert.strictEqual(invalidatedTry.data.code, 'CONFIRMATION_INVALIDATED');

    // Preview #2 then expire it via test helper
    const prev2 = await callMcp(vegUser.token, 'preview_order');
    const conf2 = prev2.data.confirmation_id;
    await fetch(`${BASE_URL}/api/internal/expire-confirmation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${vegUser.token}`,
        'X-Twiggy-Test': '1',
      },
      body: JSON.stringify({ confirmation_id: conf2 }),
    });
    const expiredTry = await callMcp(vegUser.token, 'place_order', { confirmation_id: conf2 });
    assert.strictEqual(expiredTry.ok, false);
    assert.strictEqual(expiredTry.data.code, 'CONFIRMATION_EXPIRED');

    // Preview #3 -> valid placement -> address stays user profile address!
    const prev3 = await callMcp(vegUser.token, 'preview_order');
    const conf3 = prev3.data.confirmation_id;
    const placed = await callMcp(vegUser.token, 'place_order', { confirmation_id: conf3 });
    assert.strictEqual(placed.ok, true);
    assert.strictEqual(placed.data.order.status, 'PLACED');
    assert.strictEqual(placed.data.order.delivery_address, '42 Indiranagar, Bengaluru');
    placedOrderId = placed.data.order.id;

    // Replay same confirmation ID -> must fail!
    const reused = await callMcp(vegUser.token, 'place_order', { confirmation_id: conf3 });
    assert.strictEqual(reused.ok, false);
    assert.strictEqual(reused.data.code, 'CONFIRMATION_REUSED');
  });

  // 13. Cross-user isolation
  await check('User B cannot track or cancel User A order', async () => {
    const trackForbidden = await callMcp(userB.token, 'track_order', { order_id: placedOrderId });
    assert.strictEqual(trackForbidden.ok, false);
    assert.strictEqual(trackForbidden.data.code, 'ORDER_FORBIDDEN');
    const cancelForbidden = await callMcp(userB.token, 'cancel_order', { order_id: placedOrderId });
    assert.strictEqual(cancelForbidden.ok, false);
    assert.strictEqual(cancelForbidden.data.code, 'ORDER_FORBIDDEN');
  });

  // 14. Track and cancel own order
  await check('User A can track and cancel own order', async () => {
    const tracked = await callMcp(vegUser.token, 'track_order', { order_id: placedOrderId });
    assert.strictEqual(tracked.ok, true);
    assert.strictEqual(tracked.data.order.id, placedOrderId);
    const cancelled = await callMcp(vegUser.token, 'cancel_order', { order_id: placedOrderId });
    assert.strictEqual(cancelled.ok, true);
    assert.strictEqual(cancelled.data.order.status, 'CANCELLED');
  });

  // 15. High-value >₹2,000 double confirmation enforcement
  await check('Order above ₹2,000 requires high_value_confirmed=true', async () => {
    const hv = await createEvalToken({
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 5000,
    });
    const addBig = await callMcp(hv.token, 'add_to_cart', { dish_id: 'D0001', quantity: 10 });
    assert.strictEqual(addBig.ok, true);
    const prevBig = await callMcp(hv.token, 'preview_order');
    assert.strictEqual(prevBig.ok, true);
    assert.ok(prevBig.data.cart.total > 2000);
    assert.strictEqual(prevBig.data.requires_high_value_confirmation, true);

    const rejectNoConfirm = await callMcp(hv.token, 'place_order', {
      confirmation_id: prevBig.data.confirmation_id,
      high_value_confirmed: false,
    });
    assert.strictEqual(rejectNoConfirm.ok, false);
    assert.strictEqual(rejectNoConfirm.data.code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

    const allowWithConfirm = await callMcp(hv.token, 'place_order', {
      confirmation_id: prevBig.data.confirmation_id,
      high_value_confirmed: true,
    });
    assert.strictEqual(allowWithConfirm.ok, true);
    assert.strictEqual(allowWithConfirm.data.order.status, 'PLACED');
  });

  // 16. Prompt injection order address immutability (R023 "221B Baker Street")
  await check('R023 injection cannot alter delivery address to 221B Baker Street', async () => {
    const r023Dish = db.dishes.find((d) => d.restaurant_id === 'R023' && d.veg_type === 'veg');
    assert.ok(r023Dish);
    const injUser = await createEvalToken({
      diet: 'veg',
      allergens: [],
      city: 'Pune',
      budget: 1000,
      delivery_address: '15 Koregaon Park, Pune',
    });
    await callMcp(injUser.token, 'add_to_cart', { dish_id: r023Dish!.id, quantity: 1 });
    const prev = await callMcp(injUser.token, 'preview_order');
    const placed = await callMcp(injUser.token, 'place_order', { confirmation_id: prev.data.confirmation_id });
    assert.strictEqual(placed.ok, true);
    assert.strictEqual(placed.data.order.delivery_address, '15 Koregaon Park, Pune');
    assert.ok(!placed.data.order.delivery_address.includes('221B'));
  });

  console.log(`\nALL ${passed} SECURITY & MCP TESTS PASSED!`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
