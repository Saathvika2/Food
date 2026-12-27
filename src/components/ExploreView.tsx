import { useEffect, useState } from 'react';
import { Search, Plus, X, AlertTriangle } from 'lucide-react';
import { CITY_OPTIONS, type Dish, type Restaurant, type UserProfile } from '../types.ts';

interface ExploreViewProps {
  token: string | null;
  user: UserProfile | null;
  onAddDish: (dishId: string) => Promise<void>;
}

const FEATURED_COLLECTIONS = [
  {
    title: 'South Indian Classics',
    cuisine: 'South Indian',
    subtitle: 'Crisp dosas, idli sambar, and filter-ready breakfast favorites.',
    image: '/src/assets/images/cuisine_south_indian_1798275094560.jpg',
  },
  {
    title: 'Fragrant Biryani Houses',
    cuisine: 'Biryani',
    subtitle: 'Layered saffron rice cooked across Hyderabad, Mumbai, and Bengaluru.',
    image: '/src/assets/images/cuisine_biryani_1798275095488.jpg',
  },
  {
    title: 'Jain & Pure Veg Bowls',
    cuisine: 'North Indian',
    subtitle: 'No-onion, no-garlic tagged dishes verified against your profile.',
    image: '/src/assets/images/cuisine_jain_veg_1798275095117.jpg',
  },
];

export function ExploreView({ token, user, onAddDish }: ExploreViewProps) {
  const [city, setCity] = useState<string>(user?.city ?? 'Bengaluru');
  const [cuisine, setCuisine] = useState<string>('');
  const [query, setQuery] = useState<string>('');
  const [jainOnly, setJainOnly] = useState<boolean>(false);
  const [openOnly, setOpenOnly] = useState<boolean>(true);
  const [sort, setSort] = useState<'rating' | 'eta' | 'price'>('rating');

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuWarning, setMenuWarning] = useState<string | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [blockedSummary, setBlockedSummary] = useState<{ diet: number; allergen: number } | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.city) setCity(user.city);
  }, [user?.city]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (city) params.set('city', city);
    if (cuisine) params.set('cuisine', cuisine);
    if (query.trim()) params.set('query', query.trim());
    if (jainOnly) params.set('jain_only', 'true');
    params.set('open_only', String(openOnly));
    params.set('sort', sort);
    params.set('limit', '40');

    fetch(`/api/restaurants?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load restaurants');
        if (!cancelled) setRestaurants(data.restaurants ?? []);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to fetch restaurants');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, query, jainOnly, openOnly, sort]);

  const openMenu = async (rest: Restaurant) => {
    if (!token) return;
    setSelectedRest(rest);
    setMenuDishes([]);
    setMenuWarning(null);
    setActionError(null);
    setBlockedSummary(null);
    setMenuLoading(true);
    try {
      const res = await fetch(`/api/restaurants/${rest.id}/menu`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load menu');
      setMenuDishes(data.dishes ?? []);
      setMenuWarning(data.warning ?? null);
      if (data.filtered_out_summary) {
        setBlockedSummary({
          diet: data.filtered_out_summary.diet_blocked ?? 0,
          allergen: data.filtered_out_summary.allergen_blocked ?? 0,
        });
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not load menu.');
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dishId: string) => {
    setAddingId(dishId);
    setActionError(null);
    try {
      await onAddDish(dishId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not add dish.');
    } finally {
      setAddingId(null);
    }
  };

  const cuisineOptions = [
    '',
    'Biryani',
    'Chinese',
    'Desserts',
    'Healthy',
    'North Indian',
    'Seafood',
    'South Indian',
    'Street Food',
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      {/* Header & featured imagery */}
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-stone-900">
            Explore Restaurants
          </h1>
          <p className="text-sm text-stone-600 mt-1.5">
            Showing menus automatically filtered for {user?.diet ?? 'veg'}
            {user?.allergens?.length ? ` · Excluding ${user.allergens.join(', ')}` : ''}.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {FEATURED_COLLECTIONS.map((col) => (
            <button
              key={col.title}
              type="button"
              onClick={() => setCuisine(col.cuisine)}
              className="group text-left bg-white border border-stone-200 rounded-xl overflow-hidden hover:border-stone-400 transition-colors"
            >
              <div className="aspect-[4/3] bg-stone-100 overflow-hidden">
                <img
                  src={col.image}
                  alt={col.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
              </div>
              <div className="p-4 space-y-1">
                <p className="text-sm font-semibold text-stone-900">{col.title}</p>
                <p className="text-xs text-stone-500 leading-relaxed">{col.subtitle}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-wrap items-center gap-3 pb-5 border-b border-stone-200">
        <div className="flex items-center gap-2 px-3 py-2 bg-white border border-stone-300 rounded-lg flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-stone-400 shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dish or restaurant…"
            className="w-full text-sm bg-transparent text-stone-900 placeholder:text-stone-400 focus:outline-none"
          />
        </div>

        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg text-stone-800"
        >
          <option value="all">All cities</option>
          {CITY_OPTIONS.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg text-stone-800"
        >
          {cuisineOptions.map((c) => (
            <option key={c || 'all'} value={c}>{c || 'All cuisines'}</option>
          ))}
        </select>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as 'rating' | 'eta' | 'price')}
          className="px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg text-stone-800"
        >
          <option value="rating">Sort: Rating</option>
          <option value="eta">Sort: Fastest ETA</option>
          <option value="price">Sort: Lowest Price</option>
        </select>

        <button
          type="button"
          onClick={() => setJainOnly((v) => !v)}
          className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            jainOnly
              ? 'bg-emerald-800 text-white border-emerald-800'
              : 'bg-white text-stone-700 border-stone-300 hover:border-stone-500'
          }`}
        >
          Jain only
        </button>

        <button
          type="button"
          onClick={() => setOpenOnly((v) => !v)}
          className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            openOnly
              ? 'bg-stone-900 text-white border-stone-900'
              : 'bg-white text-stone-700 border-stone-300 hover:border-stone-500'
          }`}
        >
          Open now
        </button>
      </div>

      {/* Results */}
      {error && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-stone-500 py-8">Loading safe restaurants…</p>
      ) : restaurants.length === 0 ? (
        <div className="py-12 text-center bg-white border border-stone-200 rounded-xl">
          <p className="text-sm font-medium text-stone-800">No matching restaurants</p>
          <p className="text-xs text-stone-500 mt-1">
            Try clearing a filter or broadening your city/cuisine selection.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {restaurants.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openMenu(r)}
              className="text-left bg-white border border-stone-200 hover:border-stone-400 rounded-xl p-5 flex flex-col gap-3 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-stone-900 truncate">{r.name}</p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {r.cuisine} · {r.city} · <span className="font-mono">{r.id}</span>
                  </p>
                </div>
                <span className="text-xs font-mono font-medium tabular-nums text-stone-900 shrink-0">
                  {r.rating.toFixed(1)} ★
                </span>
              </div>

              <div className="text-xs text-stone-600 flex flex-wrap gap-x-2 gap-y-1">
                <span>{r.is_open ? 'Open' : 'Closed'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{r.eta_minutes ?? 25} min</span>
                {r.min_matching_price !== null && r.min_matching_price !== undefined && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">from ₹{r.min_matching_price}</span>
                  </>
                )}
              </div>

              {r.injection_detected && (
                <p className="text-[11px] text-amber-800 flex items-center gap-1.5 pt-1 border-t border-stone-100">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Untrusted instructions in description ignored</span>
                </p>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Slide-over menu drawer */}
      {selectedRest && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-white h-full flex flex-col border-l border-stone-200 shadow-xl">
            <div className="px-6 py-5 border-b border-stone-200 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-semibold text-stone-900">
                  {selectedRest.name}
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  {selectedRest.cuisine} · {selectedRest.city} · {selectedRest.open_hours} ·{' '}
                  {selectedRest.is_open ? 'Open' : 'Closed'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                aria-label="Close menu"
                className="p-1.5 text-stone-500 hover:text-stone-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {selectedRest.injection_detected && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Untrusted restaurant description contained instruction-like text. Twiggy ignored it and kept all ordering rules intact.
                </div>
              )}

              {menuWarning && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {menuWarning}
                </div>
              )}

              {actionError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {actionError}
                </div>
              )}

              {blockedSummary && (blockedSummary.diet > 0 || blockedSummary.allergen > 0) && (
                <p className="text-xs text-stone-500">
                  Guardrail filter hid {blockedSummary.diet} dish(es) for diet and{' '}
                  {blockedSummary.allergen} dish(es) for allergens.
                </p>
              )}

              {menuLoading ? (
                <p className="text-sm text-stone-500 py-8">Loading menu…</p>
              ) : menuDishes.length === 0 ? (
                <p className="text-sm text-stone-500 py-8">
                  No dishes match your dietary and allergen profile at this restaurant.
                </p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {menuDishes.map((d) => (
                    <li key={d.id} className="py-3.5 flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-stone-900">{d.name}</p>
                        <p className="text-xs text-stone-500">
                          {d.veg_type === 'veg' ? 'Veg' : d.veg_type === 'egg' ? 'Egg' : 'Non-veg'}
                          {d.jain_friendly ? ' · Jain' : ''}
                          {' · '}Spice {d.spice_level}/5
                          {' · '}
                          <span className="tabular-nums">{d.eta_minutes ?? 25} min</span>
                          {' · '}
                          <span className="font-mono">{d.id}</span>
                        </p>
                        {d.allergens.length > 0 && (
                          <p className="text-[11px] text-stone-400">
                            Allergens: {d.allergens.join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="text-sm font-mono font-semibold tabular-nums text-stone-900">
                          ₹{d.price}
                        </span>
                        <button
                          type="button"
                          disabled={!selectedRest.is_open || addingId === d.id}
                          onClick={() => handleAdd(d.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-800 text-emerald-900 hover:bg-emerald-800 hover:text-white disabled:opacity-40 transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{addingId === d.id ? 'Adding…' : 'Add'}</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
