import { useEffect, useState } from 'react';
import { Minus, Plus, Trash2, AlertTriangle, ShieldCheck, X } from 'lucide-react';
import type { CartView, OrderPreview } from '../types.ts';

interface CartPanelProps {
  cart: CartView | null;
  preview: OrderPreview | null;
  busy: boolean;
  error: string | null;
  onUpdateQty: (dishId: string, quantity: number) => void;
  onRemoveItem: (dishId: string) => void;
  onClearCart: () => void;
  onRequestPreview: () => void;
  onPlaceOrder: (confirmationId: string, highValueConfirmed: boolean) => void;
  onCloseMobile?: () => void;
}

export function CartPanel({
  cart,
  preview,
  busy,
  error,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onRequestPreview,
  onPlaceOrder,
  onCloseMobile,
}: CartPanelProps) {
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    setHighValueChecked(false);
    if (!preview) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.round((new Date(preview.expires_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [preview]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const items = cart?.items ?? [];
  const isEmpty = items.length === 0;
  const needsHighValue = Boolean(preview?.requires_high_value_confirmation);
  const expired = preview ? secondsLeft <= 0 : false;

  return (
    <aside className="flex flex-col h-full bg-white border-l border-stone-200/80">
      <div className="px-5 py-4 border-b border-stone-200/80 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Your Cart</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            {isEmpty
              ? 'No items selected yet'
              : `${cart?.restaurant_name} · ${cart?.eta_minutes ?? 25} min ETA`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isEmpty && (
            <button
              type="button"
              onClick={onClearCart}
              disabled={busy}
              className="text-xs font-medium text-stone-500 hover:text-stone-900 whitespace-nowrap shrink-0"
            >
              Clear
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close cart"
              className="p-1.5 text-stone-500 hover:text-stone-900 lg:hidden"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {isEmpty ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-stone-700">Your bag is empty</p>
            <p className="text-xs text-stone-500 mt-1 max-w-[240px] mx-auto leading-relaxed">
              Ask Genie to recommend safe dishes or browse restaurants in Explore to add items.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-stone-100">
            {items.map((item) => (
              <li key={item.dish_id} className="py-3 first:pt-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900 leading-snug">{item.name}</p>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {item.veg_type === 'veg' ? 'Veg' : item.veg_type === 'egg' ? 'Egg' : 'Non-veg'}
                      {item.jain_friendly ? ' · Jain' : ''}
                      {' · '}Spice {item.spice_level}/5
                      {' · '}
                      <span className="font-mono">{item.dish_id}</span>
                    </p>
                  </div>
                  <p className="text-sm font-medium text-stone-900 font-mono tabular-nums shrink-0">
                    ₹{item.line_total}
                  </p>
                </div>

                <div className="mt-2.5 flex items-center justify-between">
                  <div className="inline-flex items-center border border-stone-200 rounded-md">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                      aria-label={`Decrease quantity of ${item.name}`}
                      className="w-7 h-7 flex items-center justify-center text-stone-600 hover:bg-stone-50"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center text-xs font-mono font-medium tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                      aria-label={`Increase quantity of ${item.name}`}
                      className="w-7 h-7 flex items-center justify-center text-stone-600 hover:bg-stone-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRemoveItem(item.dish_id)}
                    aria-label={`Remove ${item.name}`}
                    className="inline-flex items-center gap-1 text-xs text-stone-400 hover:text-stone-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!isEmpty && cart && (
          <div className="pt-3 border-t border-stone-200 space-y-2 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">₹{cart.subtotal}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Delivery fee {cart.subtotal >= 499 ? '(Free above ₹499)' : ''}</span>
              <span className="font-mono tabular-nums">
                {cart.delivery_fee === 0 ? 'Free' : `₹${cart.delivery_fee}`}
              </span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Taxes (GST 5%)</span>
              <span className="font-mono tabular-nums">₹{cart.tax}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold text-stone-900 pt-2 border-t border-stone-200">
              <span>Total</span>
              <span className="font-mono tabular-nums">₹{cart.total}</span>
            </div>
            <p className="text-[11px] text-stone-500 pt-1">
              Delivering to: {cart.delivery_address}
            </p>
          </div>
        )}

        {!isEmpty && cart?.exceeds_budget && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Total (₹{cart.total}) exceeds your default budget (₹{cart.budget}).
          </div>
        )}

        {!isEmpty && preview && (
          <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                Order preview ready
              </span>
              <span className={`font-mono tabular-nums ${expired ? 'text-red-700' : 'text-stone-500'}`}>
                {expired ? 'Expired' : `Expires ${formatTimer(secondsLeft)}`}
              </span>
            </div>
            <p className="text-[11px] font-mono text-stone-600 break-all">
              ID: {preview.confirmation_id}
            </p>

            {needsHighValue && (
              <label className="flex items-start gap-2 pt-2 border-t border-stone-200 text-xs text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={highValueChecked}
                  onChange={(e) => setHighValueChecked(e.target.checked)}
                  className="mt-0.5 accent-emerald-800"
                />
                <span>
                  I confirm this order exceeds ₹2,000 (total ₹{preview.cart.total}).
                </span>
              </label>
            )}
          </div>
        )}
      </div>

      {!isEmpty && (
        <div className="p-4 border-t border-stone-200 bg-white space-y-2">
          {!preview || expired ? (
            <button
              type="button"
              onClick={onRequestPreview}
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {busy ? 'Validating cart…' : 'Preview & verify order'}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onPlaceOrder(preview.confirmation_id, highValueChecked)}
                disabled={busy || (needsHighValue && !highValueChecked)}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
              >
                {busy ? 'Placing order…' : `Confirm & place order · ₹${preview.cart.total}`}
              </button>
              <button
                type="button"
                onClick={onRequestPreview}
                disabled={busy}
                className="w-full py-1.5 text-xs font-medium text-stone-500 hover:text-stone-900"
              >
                Refresh confirmation
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
