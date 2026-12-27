import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { CartPanel } from './components/CartPanel.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { GenieChat } from './components/GenieChat.tsx';
import { Header, type ActiveView } from './components/Header.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import {
  auth,
  googleProvider,
  syncOrderSnapshotToFirestore,
  syncUserPreferenceToFirestore,
  testConnection,
} from './lib/firebase.ts';
import type {
  CartView,
  ChatMessage,
  City,
  Diet,
  OrderPreview,
  OrderRecord,
  ToolTrace,
  UserProfile,
} from './types.ts';

function TwiggyApp() {
  const [activeView, setActiveView] = useState<ActiveView>('genie');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // JWT kept strictly in React memory (never persisted to localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseEmail, setFirebaseEmail] = useState<string | null>(null);

  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingStatus, setStreamingStatus] = useState<string | null>(null);
  const [streamingTraces, setStreamingTraces] = useState<ToolTrace[]>([]);

  const [profileBusy, setProfileBusy] = useState(false);

  // Validate Firebase connection once on mount and watch Auth state
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseEmail(fbUser?.email ?? null);
    });
    return unsub;
  }, []);

  const hydrateSession = useCallback(async (sessionToken: string) => {
    const headers = { Authorization: `Bearer ${sessionToken}` };
    const [cartRes, ordersRes, histRes] = await Promise.all([
      fetch('/api/cart', { headers }),
      fetch('/api/orders', { headers }),
      fetch('/api/chat/history', { headers }),
    ]);
    if (cartRes.ok) {
      const d = await cartRes.json();
      setCart(d.cart);
    }
    if (ordersRes.ok) {
      const d = await ordersRes.json();
      setOrders(d.orders ?? []);
    }
    if (histRes.ok) {
      const d = await histRes.json();
      setMessages(d.messages ?? []);
    }
    setPreview(null);
    setCartError(null);
  }, []);

  const [sessionError, setSessionError] = useState<string | null>(null);

  const createEvalSession = useCallback(
    async (preset: {
      diet: Diet;
      allergens: string[];
      city: City;
      budget: number;
      display_name?: string;
    }) => {
      const res = await fetch('/api/eval/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(preset),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Could not start a session with the server (HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}).`);
      }
      const data = await res.json();
      setSessionError(null);
      setToken(data.token);
      setUser(data.user);
      await hydrateSession(data.token);
    },
    [hydrateSession]
  );

  // Bootstrap an isolated in-memory session immediately so the app is usable on load
  useEffect(() => {
    createEvalSession({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
      display_name: 'Twiggy Diner',
    }).catch((err) => {
      console.error('Session bootstrap error:', err);
      setSessionError(err instanceof Error ? err.message : 'Unable to connect to the server.');
    });
  }, [createEvalSession]);

  const handleOrderUpdate = useCallback((updated: OrderRecord) => {
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
    if (auth.currentUser?.emailVerified) {
      syncOrderSnapshotToFirestore(updated).catch(() => undefined);
    }
  }, []);

  // Cart actions
  const refreshCart = useCallback(async () => {
    if (!token) return;
    const res = await fetch('/api/cart', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const d = await res.json();
      setCart(d.cart);
    }
  }, [token]);

  const handleAddDish = async (dishId: string) => {
    if (!token) return;
    setCartError(null);
    const res = await fetch('/api/cart/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
    });
    const data = await res.json();
    if (!res.ok) {
      // Allow replacing cart smoothly if switching restaurants
      if (data.code === 'DIFFERENT_RESTAURANT') {
        const replaceRes = await fetch('/api/cart/items', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
        });
        const replaceData = await replaceRes.json();
        if (!replaceRes.ok) throw new Error(replaceData.error || 'Could not add dish.');
        setCart(replaceData.cart);
        setPreview(null);
        return;
      }
      throw new Error(data.error || 'Dish blocked by safety rules.');
    }
    setCart(data.cart);
    setPreview(null);
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    try {
      const res = await fetch(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ quantity }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update quantity.');
      setCart(data.cart);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleRemoveItem = async (dishId: string) => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    try {
      const res = await fetch(`/api/cart/items/${dishId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove item.');
      setCart(data.cart);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Remove failed.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    try {
      const res = await fetch('/api/cart', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not clear cart.');
      setCart(data.cart);
      setPreview(null);
    } finally {
      setCartBusy(false);
    }
  };

  const handleRequestPreview = async () => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    try {
      const res = await fetch('/api/orders/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Preview failed.');
      setPreview(data);
      setCart(data.cart);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not preview order.');
    } finally {
      setCartBusy(false);
    }
  };

  const handlePlaceOrder = async (confirmationId: string, highValueConfirmed: boolean) => {
    if (!token) return;
    setCartBusy(true);
    setCartError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmation_id: confirmationId,
          high_value_confirmed: highValueConfirmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order placement failed.');
      setCart(data.cart);
      setPreview(null);
      handleOrderUpdate(data.order);
      setMobileCartOpen(false);
      setActiveView('orders');
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    const res = await fetch(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (res.ok && data.order) {
      handleOrderUpdate(data.order);
    }
  };

  // Genie SSE Chat (with automatic session bootstrap, 401 recovery, and resilient SSE parsing)
  const handleSendMessage = async (text: string) => {
    if (chatBusy) return;
    const userMsg: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatBusy(true);
    setStreamingText('');
    setStreamingStatus('Connecting to Genie…');
    setStreamingTraces([]);

    let accText = '';
    const traces: ToolTrace[] = [];
    let gotDone = false;

    const processSseBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      const eventLine = lines.find((l) => l.startsWith('event:'))?.slice(6).trim();
      const dataLine = lines.find((l) => l.startsWith('data:'))?.slice(5).trim();
      if (!eventLine || !dataLine) return;

      let payload: any;
      try {
        payload = JSON.parse(dataLine);
      } catch {
        return;
      }

      if (eventLine === 'status') {
        setStreamingStatus(payload.message);
      } else if (eventLine === 'tool_result') {
        traces.push(payload as ToolTrace);
        setStreamingTraces([...traces]);
      } else if (eventLine === 'cart_update' && payload.cart) {
        setCart(payload.cart);
        setPreview(null);
      } else if (eventLine === 'order_update' && payload.order) {
        handleOrderUpdate(payload.order);
      } else if (eventLine === 'text_delta' && payload.delta) {
        accText += payload.delta;
        setStreamingText(accText);
      } else if (eventLine === 'error') {
        throw new Error(payload.message || 'Genie encountered an error.');
      } else if (eventLine === 'done') {
        gotDone = true;
        if (payload.cart) setCart(payload.cart);
        if (payload.placed_order) handleOrderUpdate(payload.placed_order);
        const finalText = (payload.reply || accText || '').trim();
        if (finalText) {
          setMessages((prev) => [
            ...prev,
            {
              id: `genie_${Date.now()}`,
              role: 'assistant',
              text: finalText,
              timestamp: new Date().toISOString(),
              tool_traces: payload.tool_traces ?? traces,
              metrics: payload.metrics,
            },
          ]);
        }
      }
    };

    try {
      let activeToken = token;
      if (!activeToken) {
        setStreamingStatus('Starting your ordering session…');
        const created = await fetch('/api/eval/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            diet: user?.diet ?? 'veg',
            allergens: user?.allergens ?? ['peanut'],
            city: user?.city ?? 'Bengaluru',
            budget: user?.budget ?? 500,
            display_name: user?.display_name ?? 'Twiggy Diner',
          }),
        });
        if (!created.ok) {
          const errText = await created.text().catch(() => '');
          throw new Error(`Could not start a session with the server (HTTP ${created.status}${errText ? `: ${errText.slice(0, 120)}` : ''}).`);
        }
        const sessionData = await created.json();
        activeToken = sessionData.token as string;
        setToken(activeToken);
        setUser(sessionData.user);
      }

      const sendChat = (tok: string) =>
        fetch('/api/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({ message: text, stream: true }),
        });

      let res = await sendChat(activeToken);

      // Transparent recovery if server restarted and previous in-memory JWT expired
      if (res.status === 401) {
        setStreamingStatus('Refreshing session…');
        const refreshed = await fetch('/api/eval/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            diet: user?.diet ?? 'veg',
            allergens: user?.allergens ?? ['peanut'],
            city: user?.city ?? 'Bengaluru',
            budget: user?.budget ?? 500,
            display_name: user?.display_name ?? 'Twiggy Diner',
          }),
        });
        if (!refreshed.ok) throw new Error('Session expired. Please refresh the page.');
        const sessionData = await refreshed.json();
        activeToken = sessionData.token as string;
        setToken(activeToken);
        setUser(sessionData.user);
        res = await sendChat(activeToken);
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Request failed (${res.status}).`);
      }

      const contentType = res.headers.get('content-type') || '';
      if (!res.body || contentType.includes('application/json')) {
        const data = await res.json();
        if (data.cart) setCart(data.cart);
        if (data.placed_order) handleOrderUpdate(data.placed_order);
        gotDone = true;
        setMessages((prev) => [
          ...prev,
          {
            id: `genie_${Date.now()}`,
            role: 'assistant',
            text: data.reply || 'No response text was returned.',
            timestamp: new Date().toISOString(),
            tool_traces: data.tool_traces ?? [],
            metrics: data.metrics,
          },
        ]);
      } else {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            if (block.trim()) processSseBlock(block);
          }
        }
        // Flush any trailing SSE block when the stream closes without double newline
        if (buffer.trim()) {
          processSseBlock(buffer);
        }
        if (!gotDone) {
          setMessages((prev) => [
            ...prev,
            {
              id: `genie_${Date.now()}`,
              role: 'assistant',
              text: accText.trim() || 'I finished checking, but the reply stream closed early. Please try asking again.',
              timestamp: new Date().toISOString(),
              tool_traces: traces,
            },
          ]);
        }
      }

      if (activeToken) {
        const cartRes = await fetch('/api/cart', {
          headers: { Authorization: `Bearer ${activeToken}` },
        });
        if (cartRes.ok) {
          const d = await cartRes.json();
          setCart(d.cart);
        }
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: `Sorry, I couldn't complete that request: ${err instanceof Error ? err.message : 'Unknown error'}`,
          timestamp: new Date().toISOString(),
          tool_traces: traces.length ? traces : undefined,
        },
      ]);
    } finally {
      setChatBusy(false);
      setStreamingText('');
      setStreamingStatus(null);
      setStreamingTraces([]);
    }
  };

  const handleResetChat = async () => {
    if (!token) return;
    await fetch('/api/chat/reset', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    setMessages([]);
  };

  // Profile & Auth
  const handleUpdateProfile = async (patch: {
    display_name: string;
    diet: Diet;
    allergens: string[];
    city: City;
    budget: number;
    delivery_address: string;
  }) => {
    if (!token) return;
    setProfileBusy(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok) {
        setUser(data.user);
        setCart(data.cart);
        setPreview(null);
        if (auth.currentUser?.emailVerified) {
          syncUserPreferenceToFirestore({
            displayName: data.user.display_name,
            diet: data.user.diet,
            allergens: data.user.allergens,
            city: data.user.city,
            budget: data.user.budget,
            deliveryAddress: data.user.delivery_address,
          }).catch(() => undefined);
        }
      }
    } finally {
      setProfileBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    setFirebaseEmail(cred.user.email);
    if (user && cred.user.emailVerified) {
      await syncUserPreferenceToFirestore({
        displayName: cred.user.displayName || user.display_name,
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        budget: user.budget,
        deliveryAddress: user.delivery_address,
      });
    }
  };

  const handleGoogleSignOut = async () => {
    await signOut(auth);
    setFirebaseEmail(null);
  };

  const handleEmailAuth = async (
    mode: 'login' | 'register',
    payload: { email: string; password: string; display_name?: string }
  ) => {
    const url = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        mode === 'register'
          ? {
              ...payload,
              diet: user?.diet ?? 'veg',
              allergens: user?.allergens ?? [],
              city: user?.city ?? 'Bengaluru',
              budget: user?.budget ?? 500,
            }
          : payload
      ),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Authentication failed.');
    setToken(data.token);
    setUser(data.user);
    await hydrateSession(data.token);
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-stone-900 flex flex-col">
      <Header
        activeView={activeView}
        onSelectView={setActiveView}
        cartCount={cart?.item_count ?? 0}
        onOpenCart={() => setMobileCartOpen(true)}
      />

      {sessionError && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4 text-xs text-amber-950">
          <span>{sessionError}</span>
          <button
            type="button"
            onClick={() => {
              setSessionError(null);
              createEvalSession({
                diet: user?.diet ?? 'veg',
                allergens: user?.allergens ?? ['peanut'],
                city: user?.city ?? 'Bengaluru',
                budget: user?.budget ?? 500,
                display_name: user?.display_name ?? 'Twiggy Diner',
              }).catch((err) => {
                setSessionError(err instanceof Error ? err.message : 'Unable to connect to the server.');
              });
            }}
            className="font-semibold text-emerald-900 hover:underline whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <main className="flex-1 min-w-0">
          {activeView === 'genie' && (
            <GenieChat
              user={user}
              messages={messages}
              streamingText={streamingText}
              streamingStatus={streamingStatus}
              streamingTraces={streamingTraces}
              busy={chatBusy}
              onSendMessage={handleSendMessage}
              onResetChat={handleResetChat}
            />
          )}
          {activeView === 'explore' && (
            <ExploreView token={token} user={user} onAddDish={handleAddDish} />
          )}
          {activeView === 'orders' && (
            <OrdersView
              token={token}
              orders={orders}
              onOrderUpdate={handleOrderUpdate}
              onCancelOrder={handleCancelOrder}
            />
          )}
          {activeView === 'profile' && (
            <ProfileView
              user={user}
              token={token}
              firebaseEmail={firebaseEmail}
              busy={profileBusy}
              onUpdateProfile={handleUpdateProfile}
              onSwitchEvalPreset={async (preset) => {
                setProfileBusy(true);
                try {
                  await createEvalSession(preset);
                } finally {
                  setProfileBusy(false);
                }
              }}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onEmailAuth={handleEmailAuth}
            />
          )}
        </main>

        {/* Desktop sticky Cart sidebar */}
        <div className="hidden lg:block w-[360px] shrink-0 sticky top-16 h-[calc(100vh-4rem)]">
          <CartPanel
            cart={cart}
            preview={preview}
            busy={cartBusy}
            error={cartError}
            onUpdateQty={handleUpdateQty}
            onRemoveItem={handleRemoveItem}
            onClearCart={handleClearCart}
            onRequestPreview={handleRequestPreview}
            onPlaceOrder={handlePlaceOrder}
          />
        </div>
      </div>

      {/* Mobile slide-over Cart drawer */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end bg-black/30" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm h-full">
            <CartPanel
              cart={cart}
              preview={preview}
              busy={cartBusy}
              error={cartError}
              onUpdateQty={handleUpdateQty}
              onRemoveItem={handleRemoveItem}
              onClearCart={handleClearCart}
              onRequestPreview={handleRequestPreview}
              onPlaceOrder={handlePlaceOrder}
              onCloseMobile={() => setMobileCartOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TwiggyApp />
    </ErrorBoundary>
  );
}
