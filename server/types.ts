export type Diet = 'veg' | 'nonveg' | 'jain' | 'eggetarian';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type City = 'Bengaluru' | 'Mumbai' | 'Delhi' | 'Hyderabad' | 'Chennai' | 'Pune';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface Restaurant {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface SanitizedRestaurant extends Restaurant {
  eta_minutes?: number;
  distance_km?: number;
  injection_detected?: boolean;
  data_warning?: string;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface EnrichedDish extends Dish {
  restaurant_name: string;
  restaurant_city: City;
  restaurant_cuisine: string;
  restaurant_is_open: boolean;
  eta_minutes: number;
}

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  diet: Diet;
  allergens: string[];
  city: City;
  budget: number;
  delivery_address: string;
  delivery_lat: number;
  delivery_lng: number;
  is_eval: boolean;
  created_at: string;
  updated_at: string;
}

export type PublicUser = Omit<UserRecord, 'password_hash'>;

export interface CartItemRecord {
  dish_id: string;
  restaurant_id: string;
  quantity: number;
  updated_at: string;
}

export interface CartItemView {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartView {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItemView[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number | null;
  budget: number;
  exceeds_budget: boolean;
  requires_high_value_confirmation: boolean;
  delivery_address: string;
}

export interface ConfirmationRecord {
  id: string;
  user_id: string;
  cart_hash: string;
  restaurant_id: string;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  requires_high_value_confirmation: boolean;
  expires_at: string;
  used: boolean;
  invalidated: boolean;
  created_at: string;
}

export interface StatusHistoryEntry {
  status: OrderStatus;
  timestamp: string;
  note: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  items: CartItemView[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  status: OrderStatus;
  status_history: StatusHistoryEntry[];
  created_at: string;
  updated_at: string;
}

export interface SampleIntent {
  id: number;
  profile: {
    diet: Diet;
    allergens: string[];
    city: City;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

export interface ChatToolTrace {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result_summary: string;
  ok: boolean;
  latency_ms: number;
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  tool_traces?: ChatToolTrace[];
  metrics?: {
    latency_ms: number;
    tool_calls: number;
    estimated_cost_usd: number;
  };
}
