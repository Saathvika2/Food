import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  requireAuth,
  signToken,
  verifyPassword,
} from './server/services/auth.ts';
import {
  CommerceError,
  addToCartForUser,
  buildCartView,
  cancelOrderForUser,
  clearCartForUser,
  getMenuForUser,
  getPublicRestaurantCatalog,
  listOrdersForUser,
  placeOrderForUser,
  previewOrderForUser,
  removeCartItemForUser,
  searchDishesForUser,
  searchRestaurantsForUser,
  trackOrderForUser,
  updateCartItemForUser,
} from './server/services/commerce.ts';
import { db, orderEvents } from './server/services/db.ts';
import { CITY_COORDINATES, normalizeAllergenList, normalizeDiet } from './server/services/guardrails.ts';
import { runGenieTurn } from './server/services/genie.ts';
import { handleMcpHttpRequest } from './server/services/mcp.ts';
import type { City, OrderRecord } from './server/types.ts';

db.init();

const PORT = Number(process.env.PORT || '3000');
const app = express();
app.set('trust proxy', 1);

// Strict CORS configuration (allows same-origin deployed hosts, localhost, .run.app, and APP_URL)
app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    if (!origin) {
      return callback(null, { origin: true });
    }
    const host = req.get('x-forwarded-host') || req.get('host') || '';
    const sameHost = Boolean(host) && (origin === `https://${host}` || origin === `http://${host}`);
    const allowed =
      sameHost ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      origin.endsWith('.run.app') ||
      Boolean(process.env.APP_URL && origin === process.env.APP_URL);
    return callback(null, {
      origin: allowed,
      allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Accept'],
      exposedHeaders: ['Mcp-Session-Id'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    });
  })
);

app.use(express.json({ limit: '1mb' }));

function sendCommerceError(res: Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    return;
  }
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: 'Internal server error' });
}

function getAuthedUser(req: AuthenticatedRequest) {
  const userId = req.auth?.sub;
  if (!userId) throw new CommerceError(401, 'UNAUTHORIZED', 'Authentication required.');
  const user = db.getUserById(userId);
  if (!user) throw new CommerceError(401, 'USER_NOT_FOUND', 'User session is no longer valid.');
  return user;
}

// ---------- Health & Dataset ----------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'twiggy-genie',
    dataset: db.getDatasetStats(),
    mcp_endpoint: '/mcp',
    gemini_configured: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.get('/api/intents', (_req: Request, res: Response) => {
  res.json({ intents: db.intents });
});

app.get('/api/eval/latest', (_req: Request, res: Response) => {
  const reportPath = path.resolve(process.cwd(), 'eval_report.json');
  if (!fs.existsSync(reportPath)) {
    res.json({ available: false, report: null });
    return;
  }
  try {
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'));
    res.json({ available: true, report });
  } catch {
    res.json({ available: false, report: null });
  }
});

// ---------- Mandatory Eval Token Endpoint ----------
const evalTokenSchema = z.object({
  diet: z.enum(['veg', 'nonveg', 'jain', 'eggetarian', 'egg', 'non-veg']).optional().default('veg'),
  allergens: z.array(z.string().max(40)).max(15).optional().default([]),
  city: z.enum(['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']).optional().default('Hyderabad'),
  budget: z.number().min(50).max(50000).optional().default(500),
  display_name: z.string().max(80).optional(),
  delivery_address: z.string().max(240).optional(),
});

app.post('/api/eval/token', (req: Request, res: Response) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid eval token payload', details: parsed.error.flatten() });
    return;
  }
  const { diet, allergens, city, budget, display_name, delivery_address } = parsed.data;
  const suffix = crypto.randomUUID().slice(0, 8);
  const user = db.createUser({
    email: `eval-${suffix}@twiggy.local`,
    password: crypto.randomBytes(24).toString('hex'),
    display_name: display_name || `Guest (${city}, ${normalizeDiet(diet)})`,
    diet: normalizeDiet(diet),
    allergens: normalizeAllergenList(allergens),
    city: city as City,
    budget,
    delivery_address,
    is_eval: true,
  });
  const token = signToken(user);
  res.status(201).json({
    token,
    user: db.toPublicUser(user),
  });
});

// ---------- Auth & Profile ----------
const registerSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
  display_name: z.string().min(1).max(80),
  diet: z.enum(['veg', 'nonveg', 'jain', 'eggetarian']).optional().default('veg'),
  allergens: z.array(z.string().max(40)).max(10).optional().default([]),
  city: z.enum(['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']).optional().default('Bengaluru'),
  budget: z.number().min(50).max(50000).optional().default(500),
  delivery_address: z.string().max(240).optional(),
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten() });
    return;
  }
  if (db.findUserByEmail(parsed.data.email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const user = db.createUser(parsed.data);
  const token = signToken(user);
  res.status(201).json({ token, user: db.toPublicUser(user) });
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }
  const user = db.findUserByEmail(parsed.data.email);
  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const token = signToken(user);
  res.json({ token, user: db.toPublicUser(user) });
});

app.get('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    res.json({ user: db.toPublicUser(user), cities: Object.keys(CITY_COORDINATES) });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

const updateProfileSchema = z.object({
  display_name: z.string().min(1).max(80).optional(),
  diet: z.enum(['veg', 'nonveg', 'jain', 'eggetarian']).optional(),
  allergens: z.array(z.string().max(40)).max(10).optional(),
  city: z.enum(['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']).optional(),
  budget: z.number().min(50).max(50000).optional(),
  delivery_address: z.string().min(3).max(240).optional(),
});

app.put('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const parsed = updateProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
      return;
    }
    const updated = db.updateUser(user.id, parsed.data);
    if (!updated) throw new CommerceError(404, 'USER_NOT_FOUND', 'User not found.');
    res.json({ user: db.toPublicUser(updated), cart: buildCartView(updated) });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

// ---------- Commerce REST API ----------
app.get('/api/restaurants', (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined;
    const query = typeof req.query.query === 'string' ? req.query.query : undefined;
    const openOnly = req.query.open_only === 'true';
    const minRating = req.query.min_rating ? Number(req.query.min_rating) : undefined;
    const maxPrice = req.query.max_price ? Number(req.query.max_price) : undefined;
    const maxEta = req.query.max_eta_minutes ? Number(req.query.max_eta_minutes) : undefined;
    const jainOnly = req.query.jain_only === 'true';
    const sort =
      req.query.sort === 'eta' || req.query.sort === 'price' || req.query.sort === 'rating'
        ? req.query.sort
        : undefined;

    if (authHeader) {
      // Optional auth enrichment when Bearer header is supplied
      requireAuth(req as AuthenticatedRequest, res, () => {
        const user = getAuthedUser(req as AuthenticatedRequest);
        const result = searchRestaurantsForUser(user, {
          city,
          cuisine,
          query,
          open_only: req.query.open_only === 'false' ? false : true,
          min_rating: minRating,
          max_price: maxPrice,
          max_eta_minutes: maxEta,
          jain_only: jainOnly,
          sort,
          limit: req.query.limit ? Number(req.query.limit) : 40,
        });
        res.json(result);
      });
      return;
    }

    const list = getPublicRestaurantCatalog({ city, cuisine, query, open_only: openOnly, min_rating: minRating });
    res.json({ restaurants: list, total_matches: list.length });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.get('/api/restaurants/:id', (req: Request, res: Response) => {
  const rest = db.restaurantMap.get(String(req.params.id).toUpperCase());
  if (!rest) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  const dishes = db.dishesByRestaurant.get(rest.id) ?? [];
  res.json({ restaurant: rest, dish_count: dishes.length });
});

app.get('/api/restaurants/:id/menu', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const result = getMenuForUser(user, String(req.params.id), {
      query: typeof req.query.query === 'string' ? req.query.query : undefined,
      jain_only: req.query.jain_only === 'true',
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      spice_min: req.query.spice_min ? Number(req.query.spice_min) : undefined,
      spice_max: req.query.spice_max ? Number(req.query.spice_max) : undefined,
      include_unsafe: req.query.include_unsafe === 'true',
    });
    res.json(result);
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.get('/api/dishes/search', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const result = searchDishesForUser(user, {
      query: typeof req.query.query === 'string' ? req.query.query : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      jain_only: req.query.jain_only === 'true',
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      max_eta_minutes: req.query.max_eta_minutes ? Number(req.query.max_eta_minutes) : undefined,
      spice_min: req.query.spice_min ? Number(req.query.spice_min) : undefined,
      spice_max: req.query.spice_max ? Number(req.query.spice_max) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    sendCommerceError(res, err);
  }
});

// Cart
app.get('/api/cart', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    res.json({ cart: buildCartView(user) });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.post('/api/cart/items', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const schema = z.object({
      dish_id: z.string().min(1).max(32),
      quantity: z.number().int().min(1).max(50).default(1),
      replace_cart: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart item payload', details: parsed.error.flatten() });
      return;
    }
    const cart = addToCartForUser(user, parsed.data.dish_id, parsed.data.quantity, parsed.data.replace_cart);
    res.status(201).json({ cart });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.patch('/api/cart/items/:dishId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const schema = z.object({ quantity: z.number().int().min(0).max(50) });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quantity.' });
      return;
    }
    const cart = updateCartItemForUser(user, String(req.params.dishId), parsed.data.quantity);
    res.json({ cart });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.delete('/api/cart/items/:dishId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const cart = removeCartItemForUser(user, String(req.params.dishId));
    res.json({ cart });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.delete('/api/cart', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const cart = clearCartForUser(user);
    res.json({ cart });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

// Orders
app.post('/api/orders/preview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const preview = previewOrderForUser(user);
    res.json(preview);
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.post('/api/orders', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const schema = z.object({
      confirmation_id: z.string().min(1).max(128),
      high_value_confirmed: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'confirmation_id is required to place an order.' });
      return;
    }
    const order = placeOrderForUser(user, parsed.data.confirmation_id, parsed.data.high_value_confirmed);
    res.status(201).json({ order, cart: buildCartView(user) });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.get('/api/orders', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    res.json({ orders: listOrdersForUser(user) });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.get('/api/orders/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const order = trackOrderForUser(user, String(req.params.id));
    res.json({ order });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.post('/api/orders/:id/cancel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const order = cancelOrderForUser(user, String(req.params.id));
    res.json({ order });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

// Live Order Tracking SSE Stream
app.get('/api/orders/:id/stream', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    const order = trackOrderForUser(user, String(req.params.id));

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write(': connected\n\n');

    const send = (payload: OrderRecord) => {
      res.write(`event: order_update\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    send(order);

    const listener = (updated: OrderRecord) => {
      send(updated);
      if (updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
        cleanup();
        res.end();
      }
    };
    const channel = `order:${order.id}`;
    orderEvents.on(channel, listener);

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(heartbeat);
      orderEvents.off(channel, listener);
    };
    req.on('close', cleanup);
  } catch (err) {
    sendCommerceError(res, err);
  }
});

// Test-only confirmation expiry helper (strictly authenticated and owner-checked)
app.post('/api/internal/expire-confirmation', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (process.env.NODE_ENV === 'production' && req.headers['x-twiggy-test'] !== '1') {
    res.status(403).json({ error: 'Not available' });
    return;
  }
  const user = getAuthedUser(req);
  const confirmationId = String(req.body?.confirmation_id ?? '');
  const conf = db.getConfirmation(confirmationId);
  if (!conf || conf.user_id !== user.id) {
    res.status(404).json({ error: 'Confirmation not found.' });
    return;
  }
  db.expireConfirmationForTesting(confirmationId);
  res.json({ ok: true, confirmation_id: confirmationId, expired: true });
});

// ---------- Authenticated Streamable HTTP MCP Endpoint ----------
app.all('/mcp', (req: Request, res: Response) => {
  handleMcpHttpRequest(req, res).catch((err) => {
    console.error('Unhandled /mcp error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Internal MCP error' });
  });
});

// ---------- Genie AI Chat (SSE Streaming + History) ----------
app.get('/api/chat/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    res.json({ messages: db.getConversation(user.id) });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.post('/api/chat/reset', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = getAuthedUser(req);
    db.resetConversation(user.id);
    res.json({ ok: true });
  } catch (err) {
    sendCommerceError(res, err);
  }
});

app.post('/api/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = (() => {
    try {
      return getAuthedUser(req);
    } catch {
      return null;
    }
  })();
  if (!user || !req.rawToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) {
    res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
    return;
  }

  const wantsStream = req.headers.accept?.includes('text/event-stream') || req.body?.stream !== false;
  if (!wantsStream) {
    try {
      const result = await runGenieTurn({
        user,
        token: req.rawToken,
        message,
        port: PORT,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Genie failed to respond.';
      res.status(500).json({ error: msg });
    }
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write(': connected\n\n');

  const emit = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await runGenieTurn({
      user,
      token: req.rawToken,
      message,
      port: PORT,
      callbacks: {
        onStatus: (msg) => emit('status', { message: msg }),
        onToolCall: (tool, args) => emit('tool_call', { tool, args }),
        onToolResult: (trace) => emit('tool_result', trace),
        onCartUpdate: (cart) => emit('cart_update', { cart }),
        onOrderUpdate: (order) => emit('order_update', { order }),
        onTextDelta: (delta) => emit('text_delta', { delta }),
      },
    });
    emit('done', {
      reply: result.reply,
      tool_traces: result.tool_traces,
      metrics: result.metrics,
      cart: result.cart,
      placed_order: result.placed_order,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Genie encountered an error.';
    emit('error', { message: errMsg });
  } finally {
    res.end();
  }
});

// ---------- Vite Dev Middleware / Production Static Assets ----------
async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const stats = db.getDatasetStats();
    console.log(
      `Twiggy + Genie server listening on http://localhost:${PORT} (${stats.restaurants} restaurants, ${stats.dishes} dishes, MCP at /mcp)`
    );
  });
}

start().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
