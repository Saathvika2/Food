import { useEffect } from 'react';
import { Check, XCircle } from 'lucide-react';
import type { OrderRecord, OrderStatus } from '../types.ts';

interface OrdersViewProps {
  token: string | null;
  orders: OrderRecord[];
  onOrderUpdate: (order: OrderRecord) => void;
  onCancelOrder: (orderId: string) => Promise<void>;
}

const STAGES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STAGE_LABEL: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function OrdersView({ token, orders, onOrderUpdate, onCancelOrder }: OrdersViewProps) {
  // Attach SSE live streams for any active (non-terminal) orders
  useEffect(() => {
    if (!token) return;
    const activeOrders = orders.filter(
      (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
    );
    if (activeOrders.length === 0) return;

    const controllers = activeOrders.map((o) => {
      const controller = new AbortController();
      (async () => {
        try {
          const res = await fetch(`/api/orders/${o.id}/stream`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) return;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
              if (dataLine) {
                try {
                  const updated = JSON.parse(dataLine.slice(5).trim()) as OrderRecord;
                  onOrderUpdate(updated);
                } catch {
                  // ignore malformed event chunk
                }
              }
            }
          }
        } catch {
          // aborted on unmount
        }
      })();
      return controller;
    });

    return () => {
      controllers.forEach((c) => c.abort());
    };
  }, [token, orders.map((o) => `${o.id}:${o.status}`).join(','), onOrderUpdate]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="border-b border-stone-200 pb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-stone-900">
          Live Orders
        </h1>
        <p className="text-sm text-stone-600 mt-2">
          Active orders advance automatically in real time via Server-Sent Events.
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-stone-800">No orders placed yet</p>
          <p className="text-xs text-stone-500 mt-1">
            Confirm a cart preview with Genie or in the cart drawer to track it here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {orders.map((order) => {
            const currentIdx = STAGES.indexOf(order.status);
            const isCancelled = order.status === 'CANCELLED';
            const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status);

            return (
              <article
                key={order.id}
                className="bg-white border border-stone-200 rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono text-stone-500">{order.id}</p>
                    <h2 className="text-lg font-semibold text-stone-900 mt-0.5">
                      {order.restaurant_name}
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      ETA {order.eta_minutes} min · {order.delivery_address}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-mono font-semibold tabular-nums text-stone-900">
                      ₹{order.total}
                    </p>
                    <p
                      className={`text-xs font-medium mt-0.5 ${
                        isCancelled ? 'text-stone-500' : 'text-emerald-800'
                      }`}
                    >
                      {STAGE_LABEL[order.status]}
                    </p>
                  </div>
                </div>

                {/* Progress Timeline */}
                {isCancelled ? (
                  <div className="flex items-center gap-2 text-xs text-stone-600 py-2 border-y border-stone-100">
                    <XCircle className="w-4 h-4 text-stone-500" />
                    <span>This order was cancelled.</span>
                  </div>
                ) : (
                  <ol className="grid grid-cols-5 gap-2 py-2 border-y border-stone-100">
                    {STAGES.map((stage, idx) => {
                      const done = idx <= currentIdx;
                      return (
                        <li key={stage} className="space-y-1.5">
                          <div
                            className={`h-1.5 rounded-full transition-colors ${
                              done ? 'bg-emerald-800' : 'bg-stone-200'
                            }`}
                          />
                          <div className="flex items-center gap-1 text-[11px]">
                            {done && <Check className="w-3 h-3 text-emerald-800 shrink-0" />}
                            <span className={done ? 'font-medium text-stone-900' : 'text-stone-400'}>
                              {STAGE_LABEL[stage]}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <ul className="space-y-1 text-xs text-stone-700">
                  {order.items.map((item) => (
                    <li key={item.dish_id} className="flex justify-between gap-2">
                      <span>
                        {item.quantity} × {item.name}
                      </span>
                      <span className="font-mono tabular-nums text-stone-500">
                        ₹{item.line_total}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 text-xs">
                  <span className="font-mono text-[11px] text-stone-400">
                    Verified ID: {order.confirmation_id.slice(0, 18)}…
                  </span>
                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => onCancelOrder(order.id)}
                      className="px-3 py-1.5 text-xs font-medium text-stone-700 border border-stone-300 hover:bg-stone-100 rounded-md transition-colors"
                    >
                      Cancel order
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
