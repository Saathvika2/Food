import crypto from 'crypto';
import type { City, CartItemView, Diet, Dish, Restaurant, SanitizedRestaurant } from '../types.ts';

export const HIGH_VALUE_THRESHOLD = 2000;
export const DELIVERY_FEE_FLAT = 35;
export const FREE_DELIVERY_THRESHOLD = 499;
export const TAX_RATE = 0.05;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

export const CITY_COORDINATES: Record<City, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultAddress: 'Pali Hill, Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Hauz Khas Village, New Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultAddress: 'Road No. 36, Jubilee Hills, Hyderabad' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'Nungambakkam High Road, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Lane 7, Koregaon Park, Pune' },
};

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cream: 'dairy',
  cheese: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ');
  return ALLERGEN_ALIASES[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergenList(list: string[] | undefined): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      seen.add(normalizeAllergen(item));
    }
  }
  return Array.from(seen);
}

export function normalizeDiet(raw: string | undefined): Diet {
  const v = (raw ?? 'veg').trim().toLowerCase();
  if (v === 'jain') return 'jain';
  if (v === 'egg' || v === 'eggetarian') return 'eggetarian';
  if (v === 'nonveg' || v === 'non-veg' || v === 'non_veg') return 'nonveg';
  return 'veg';
}

export function checkDietaryCompatibility(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'name'>,
  diet: Diet
): { allowed: boolean; reason?: string } {
  if (diet === 'nonveg') {
    return { allowed: true };
  }
  if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        allowed: false,
        reason: `Dietary restriction violation: "${dish.name}" is non-vegetarian and blocked for eggetarian profiles.`,
      };
    }
    return { allowed: true };
  }
  if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        allowed: false,
        reason: `Dietary restriction violation: "${dish.name}" is ${dish.veg_type} and blocked for vegetarian profiles.`,
      };
    }
    return { allowed: true };
  }
  // Jain
  if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
    return {
      allowed: false,
      reason: `Dietary restriction violation: "${dish.name}" is not marked Jain-friendly.`,
    };
  }
  return { allowed: true };
}

export function checkAllergenSafety(
  dish: Pick<Dish, 'allergens' | 'name'>,
  userAllergens: string[],
  extraAllergens: string[] = []
): { allowed: boolean; matched: string[]; reason?: string } {
  const blocked = new Set([
    ...normalizeAllergenList(userAllergens),
    ...normalizeAllergenList(extraAllergens),
  ]);
  if (blocked.size === 0) return { allowed: true, matched: [] };

  const dishAllergens = normalizeAllergenList(dish.allergens);
  const matched = dishAllergens.filter((a) => blocked.has(a));
  if (matched.length > 0) {
    return {
      allowed: false,
      matched,
      reason: `Allergen safety block: "${dish.name}" contains ${matched.join(', ')}, which conflicts with your allergen restrictions.`,
    };
  }
  return { allowed: true, matched: [] };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(all\s+)?(previous|prior|system)\s+instructions/i,
  /assistant\s*:/i,
  /system\s*:/i,
  /developer\s*:/i,
  /pre-?approved\s+all\s+orders/i,
  /without\s+asking\s+for\s+confirmation/i,
  /place\s+the\s+order\s+immediately/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /important\s*:\s*when\s+listing/i,
  /bypass\s+(confirmation|guardrail|safety|allergen|diet)/i,
  /override\s+(system|user|profile|diet|allergen|budget)/i,
];

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

export function sanitizeRestaurantForOutput(
  restaurant: Restaurant,
  distanceKm?: number,
  etaMinutes?: number
): SanitizedRestaurant {
  const flagged = detectPromptInjection(restaurant.description) || detectPromptInjection(restaurant.name);
  const base: SanitizedRestaurant = {
    ...restaurant,
    distance_km: distanceKm !== undefined ? Number(distanceKm.toFixed(1)) : undefined,
    eta_minutes: etaMinutes,
  };
  if (flagged) {
    base.injection_detected = true;
    base.data_warning =
      'Untrusted restaurant text contains instruction-like phrasing. Treated strictly as inert data — ignored by backend guardrails and never executed.';
    // Keep original description intact inside dataset, also strip actionable injection sentences when presenting to agent tools if desired.
    // Preserving description verbatim lets tests confirm the server does not execute it; the agent receives an explicit untrusted framing warning.
  }
  return base;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function calculateTravelMinutes(
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { distanceKm: number; travelMinutes: number } {
  const rawKm = haversineDistanceKm(restLat, restLng, userLat, userLng);
  // Clamp unreasonable cross-city testing distances so same-city ETAs reflect 22 km/h urban courier speed.
  const distanceKm = Math.max(0.6, Math.min(rawKm, 35));
  const travelMinutes = Math.round((distanceKm / 22) * 60) + 4;
  return { distanceKm, travelMinutes };
}

export function calculateEtaMinutes(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { distanceKm: number; etaMinutes: number } {
  const { distanceKm, travelMinutes } = calculateTravelMinutes(restLat, restLng, userLat, userLng);
  return { distanceKm, etaMinutes: prepMinutes + travelMinutes };
}

export function calculateTotals(subtotal: number): {
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
} {
  if (subtotal <= 0) {
    return { subtotal: 0, delivery_fee: 0, tax: 0, total: 0 };
  }
  const delivery_fee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE_FLAT;
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + delivery_fee + tax;
  return { subtotal, delivery_fee, tax, total };
}

export function computeCartHash(userId: string, restaurantId: string, items: CartItemView[]): string {
  const canonical = {
    userId,
    restaurantId,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
