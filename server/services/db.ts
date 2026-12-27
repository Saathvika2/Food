import crypto from 'crypto';
import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  CartItemRecord,
  ChatMessage,
  City,
  ConfirmationRecord,
  Diet,
  Dish,
  OrderRecord,
  OrderStatus,
  PublicUser,
  Restaurant,
  SampleIntent,
  UserRecord,
} from '../types.ts';
import { CITY_COORDINATES, normalizeAllergenList, normalizeDiet } from './guardrails.ts';
import { hashPassword } from './auth.ts';

import { fileURLToPath } from 'url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
function resolveDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'data'),
    path.resolve(MODULE_DIR, '../../data'),
    path.resolve(MODULE_DIR, '../data'),
    path.resolve(MODULE_DIR, './data'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'restaurants.json'))) return dir;
  }
  return path.resolve(process.cwd(), 'data');
}

const DATA_DIR = resolveDataDir();
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const STATE_FILE = IS_SERVERLESS
  ? path.resolve(os.tmpdir(), 'twiggy_runtime_db.json')
  : path.resolve(DATA_DIR, 'runtime_db.json');

interface RuntimeState {
  users: Record<string, UserRecord>;
  carts: Record<string, CartItemRecord[]>;
  confirmations: Record<string, ConfirmationRecord>;
  orders: Record<string, OrderRecord>;
  conversations: Record<string, ChatMessage[]>;
}

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(200);

const ORDER_STAGE_SEQUENCE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order received and confirmed with server-verified confirmation ID.',
  ACCEPTED: 'Restaurant accepted your order and sent it to the kitchen.',
  PREPARING: 'Kitchen is freshly preparing your dishes.',
  OUT_FOR_DELIVERY: 'Courier picked up your order and is heading to your address.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled at your request.',
};

class TwiggyDatabase {
  restaurants: Restaurant[] = [];
  restaurantMap = new Map<string, Restaurant>();
  dishes: Dish[] = [];
  dishMap = new Map<string, Dish>();
  dishesByRestaurant = new Map<string, Dish[]>();
  intents: SampleIntent[] = [];

  private state: RuntimeState = {
    users: {},
    carts: {},
    confirmations: {},
    orders: {},
    conversations: {},
  };

  private simulatorTimer: NodeJS.Timeout | null = null;
  private persistTimer: NodeJS.Timeout | null = null;
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    this.loadSeedDataset();
    this.loadState();
    this.startOrderSimulator();
    this.initialized = true;
  }

  loadSeedDataset(): void {
    const restPath = path.join(DATA_DIR, 'restaurants.json');
    const dishPath = path.join(DATA_DIR, 'dishes.json');
    const intentsPath = path.join(DATA_DIR, 'intents.json');

    this.restaurants = JSON.parse(fs.readFileSync(restPath, 'utf-8')) as Restaurant[];
    this.dishes = JSON.parse(fs.readFileSync(dishPath, 'utf-8')) as Dish[];
    this.intents = JSON.parse(fs.readFileSync(intentsPath, 'utf-8')) as SampleIntent[];

    this.restaurantMap.clear();
    this.dishMap.clear();
    this.dishesByRestaurant.clear();

    for (const r of this.restaurants) {
      this.restaurantMap.set(r.id, r);
      this.dishesByRestaurant.set(r.id, []);
    }
    for (const d of this.dishes) {
      this.dishMap.set(d.id, d);
      const list = this.dishesByRestaurant.get(d.restaurant_id);
      if (list) list.push(d);
    }
  }

  private loadState(): void {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<RuntimeState>;
        this.state = {
          users: parsed.users ?? {},
          carts: parsed.carts ?? {},
          confirmations: parsed.confirmations ?? {},
          orders: parsed.orders ?? {},
          conversations: parsed.conversations ?? {},
        };
      }
    } catch {
      this.state = { users: {}, carts: {}, confirmations: {}, orders: {}, conversations: {} };
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow();
    }, 150);
  }

  persistNow(): void {
    try {
      fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
      const tmpPath = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.state), 'utf-8');
      fs.renameSync(tmpPath, STATE_FILE);
    } catch (err) {
      console.error('Failed to persist runtime database:', err);
    }
  }

  // ---- Users ----
  toPublicUser(user: UserRecord): PublicUser {
    const { password_hash: _, ...pub } = user;
    return pub;
  }

  findUserByEmail(email: string): UserRecord | null {
    const target = email.trim().toLowerCase();
    for (const u of Object.values(this.state.users)) {
      if (u.email.toLowerCase() === target) return u;
    }
    return null;
  }

  getUserById(userId: string): UserRecord | null {
    return this.state.users[userId] ?? null;
  }

  createUser(input: {
    email: string;
    password: string;
    display_name: string;
    diet?: Diet;
    allergens?: string[];
    city?: City;
    budget?: number;
    delivery_address?: string;
    is_eval?: boolean;
  }): UserRecord {
    const city: City = input.city && CITY_COORDINATES[input.city] ? input.city : 'Bengaluru';
    const coords = CITY_COORDINATES[city];
    const now = new Date().toISOString();
    const id = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const record: UserRecord = {
      id,
      email: input.email.trim().toLowerCase(),
      password_hash: hashPassword(input.password),
      display_name: input.display_name.trim().slice(0, 80) || 'Twiggy Diner',
      diet: normalizeDiet(input.diet),
      allergens: normalizeAllergenList(input.allergens),
      city,
      budget: typeof input.budget === 'number' && Number.isFinite(input.budget) && input.budget >= 50
        ? Math.round(input.budget)
        : 500,
      delivery_address: input.delivery_address?.trim().slice(0, 240) || coords.defaultAddress,
      delivery_lat: coords.lat,
      delivery_lng: coords.lng,
      is_eval: Boolean(input.is_eval),
      created_at: now,
      updated_at: now,
    };
    this.state.users[id] = record;
    this.state.carts[id] = [];
    this.schedulePersist();
    return record;
  }

  updateUser(
    userId: string,
    patch: Partial<Pick<UserRecord, 'display_name' | 'diet' | 'allergens' | 'city' | 'budget' | 'delivery_address'>>
  ): UserRecord | null {
    const existing = this.state.users[userId];
    if (!existing) return null;
    if (patch.display_name !== undefined) {
      existing.display_name = patch.display_name.trim().slice(0, 80) || existing.display_name;
    }
    if (patch.diet !== undefined) {
      existing.diet = normalizeDiet(patch.diet);
    }
    if (patch.allergens !== undefined) {
      existing.allergens = normalizeAllergenList(patch.allergens);
    }
    if (patch.city !== undefined && CITY_COORDINATES[patch.city]) {
      existing.city = patch.city;
      const coords = CITY_COORDINATES[patch.city];
      existing.delivery_lat = coords.lat;
      existing.delivery_lng = coords.lng;
      if (patch.delivery_address === undefined) {
        existing.delivery_address = coords.defaultAddress;
      }
    }
    if (patch.delivery_address !== undefined) {
      existing.delivery_address = patch.delivery_address.trim().slice(0, 240) || existing.delivery_address;
    }
    if (patch.budget !== undefined && Number.isFinite(patch.budget) && patch.budget >= 50) {
      existing.budget = Math.round(patch.budget);
    }
    existing.updated_at = new Date().toISOString();
    this.invalidateUserConfirmations(userId);
    this.schedulePersist();
    return existing;
  }

  // ---- Carts ----
  getCartItems(userId: string): CartItemRecord[] {
    return this.state.carts[userId] ? [...this.state.carts[userId]] : [];
  }

  setCartItems(userId: string, items: CartItemRecord[]): void {
    this.state.carts[userId] = items;
    // CRITICAL: any cart mutation invalidates all pending confirmations for this user.
    this.invalidateUserConfirmations(userId);
    this.schedulePersist();
  }

  // ---- Confirmations ----
  createConfirmation(record: ConfirmationRecord): ConfirmationRecord {
    this.invalidateUserConfirmations(record.user_id);
    this.state.confirmations[record.id] = record;
    this.schedulePersist();
    return record;
  }

  getConfirmation(confirmationId: string): ConfirmationRecord | null {
    return this.state.confirmations[confirmationId] ?? null;
  }

  markConfirmationUsed(confirmationId: string): void {
    const rec = this.state.confirmations[confirmationId];
    if (rec) {
      rec.used = true;
      this.schedulePersist();
    }
  }

  expireConfirmationForTesting(confirmationId: string): boolean {
    const rec = this.state.confirmations[confirmationId];
    if (!rec) return false;
    rec.expires_at = new Date(Date.now() - 1000).toISOString();
    this.schedulePersist();
    return true;
  }

  invalidateUserConfirmations(userId: string): void {
    let changed = false;
    for (const c of Object.values(this.state.confirmations)) {
      if (c.user_id === userId && !c.used && !c.invalidated) {
        c.invalidated = true;
        changed = true;
      }
    }
    if (changed) this.schedulePersist();
  }

  // ---- Orders ----
  createOrder(order: OrderRecord): OrderRecord {
    this.state.orders[order.id] = order;
    this.schedulePersist();
    orderEvents.emit(`order:${order.id}`, order);
    orderEvents.emit(`user-orders:${order.user_id}`, order);
    return order;
  }

  getOrder(orderId: string): OrderRecord | null {
    return this.state.orders[orderId] ?? null;
  }

  listOrdersForUser(userId: string): OrderRecord[] {
    return Object.values(this.state.orders)
      .filter((o) => o.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  updateOrderStatus(orderId: string, nextStatus: OrderStatus, note?: string): OrderRecord | null {
    const order = this.state.orders[orderId];
    if (!order) return null;
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return order;
    const now = new Date().toISOString();
    order.status = nextStatus;
    order.updated_at = now;
    order.status_history.push({
      status: nextStatus,
      timestamp: now,
      note: note ?? STAGE_NOTES[nextStatus],
    });
    this.schedulePersist();
    orderEvents.emit(`order:${order.id}`, order);
    orderEvents.emit(`user-orders:${order.user_id}`, order);
    return order;
  }

  advanceOrderLifecycle(orderId: string): OrderRecord | null {
    const order = this.state.orders[orderId];
    if (!order) return null;
    const idx = ORDER_STAGE_SEQUENCE.indexOf(order.status);
    if (idx === -1 || idx >= ORDER_STAGE_SEQUENCE.length - 1) return order;
    return this.updateOrderStatus(orderId, ORDER_STAGE_SEQUENCE[idx + 1]);
  }

  private startOrderSimulator(): void {
    const intervalMs = Math.max(3000, Number(process.env.ORDER_SIM_INTERVAL_MS || '10000'));
    if (this.simulatorTimer) clearInterval(this.simulatorTimer);
    this.simulatorTimer = setInterval(() => {
      const now = Date.now();
      for (const order of Object.values(this.state.orders)) {
        if (order.status === 'DELIVERED' || order.status === 'CANCELLED') continue;
        const lastUpdate = new Date(order.updated_at).getTime();
        if (now - lastUpdate >= intervalMs) {
          this.advanceOrderLifecycle(order.id);
        }
      }
    }, 3000);
    // Avoid blocking Node process exit in scripts/tests.
    this.simulatorTimer.unref();
  }

  // ---- Conversations ----
  getConversation(userId: string): ChatMessage[] {
    return this.state.conversations[userId] ? [...this.state.conversations[userId]] : [];
  }

  appendConversation(userId: string, message: ChatMessage): void {
    if (!this.state.conversations[userId]) {
      this.state.conversations[userId] = [];
    }
    this.state.conversations[userId].push(message);
    if (this.state.conversations[userId].length > 80) {
      this.state.conversations[userId] = this.state.conversations[userId].slice(-80);
    }
    this.schedulePersist();
  }

  resetConversation(userId: string): void {
    this.state.conversations[userId] = [];
    this.schedulePersist();
  }

  // ---- Stats ----
  getDatasetStats() {
    return {
      restaurants: this.restaurants.length,
      open_restaurants: this.restaurants.filter((r) => r.is_open).length,
      closed_restaurants: this.restaurants.filter((r) => !r.is_open).length,
      dishes: this.dishes.length,
      jain_dishes: this.dishes.filter((d) => d.jain_friendly).length,
      intents: this.intents.length,
      cities: Array.from(new Set(this.restaurants.map((r) => r.city))),
      cuisines: Array.from(new Set(this.restaurants.map((r) => r.cuisine))).sort(),
    };
  }
}

export const db = new TwiggyDatabase();
