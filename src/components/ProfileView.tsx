import { useState, type FormEvent } from 'react';
import { Copy, Check, LogOut, Shield } from 'lucide-react';
import {
  ALLERGEN_OPTIONS,
  CITY_OPTIONS,
  DIET_LABELS,
  type City,
  type Diet,
  type UserProfile,
} from '../types.ts';

interface ProfileViewProps {
  user: UserProfile | null;
  token: string | null;
  firebaseEmail: string | null;
  busy: boolean;
  onUpdateProfile: (patch: {
    display_name: string;
    diet: Diet;
    allergens: string[];
    city: City;
    budget: number;
    delivery_address: string;
  }) => Promise<void>;
  onSwitchEvalPreset: (preset: {
    diet: Diet;
    allergens: string[];
    city: City;
    budget: number;
    display_name: string;
  }) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onEmailAuth: (mode: 'login' | 'register', payload: { email: string; password: string; display_name?: string }) => Promise<void>;
}

const EVAL_PRESETS: Array<{
  label: string;
  diet: Diet;
  allergens: string[];
  city: City;
  budget: number;
  display_name: string;
}> = [
  {
    label: 'Veg · No peanuts · Bengaluru',
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 350,
    display_name: 'Bengaluru Veg Diner',
  },
  {
    label: 'Jain · No gluten · Delhi',
    diet: 'jain',
    allergens: ['gluten'],
    city: 'Delhi',
    budget: 500,
    display_name: 'Delhi Jain Diner',
  },
  {
    label: 'Non-veg · No shellfish · Chennai',
    diet: 'nonveg',
    allergens: ['shellfish'],
    city: 'Chennai',
    budget: 600,
    display_name: 'Chennai Diner',
  },
  {
    label: 'Veg · No soy · Hyderabad',
    diet: 'veg',
    allergens: ['soy'],
    city: 'Hyderabad',
    budget: 500,
    display_name: 'Hyderabad Diner',
  },
];

export function ProfileView({
  user,
  token,
  firebaseEmail,
  busy,
  onUpdateProfile,
  onSwitchEvalPreset,
  onGoogleSignIn,
  onGoogleSignOut,
  onEmailAuth,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(user?.display_name ?? '');
  const [diet, setDiet] = useState<Diet>(user?.diet ?? 'veg');
  const [allergens, setAllergens] = useState<string[]>(user?.allergens ?? []);
  const [city, setCity] = useState<City>(user?.city ?? 'Bengaluru');
  const [budget, setBudget] = useState<string>(String(user?.budget ?? 500));
  const [address, setAddress] = useState(user?.delivery_address ?? '');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    await onUpdateProfile({
      display_name: displayName || user?.display_name || 'Twiggy Diner',
      diet,
      allergens,
      city,
      budget: Math.max(50, Number(budget) || 500),
      delivery_address: address || user?.delivery_address || '',
    });
    setSavedNotice('Profile saved. Cart confirmation IDs refreshed.');
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      await onEmailAuth(authMode, { email, password, display_name: regName });
      setEmail('');
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleCopyToken = async () => {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 1800);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      <div className="border-b border-stone-200 pb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-stone-900">
          Dietary Profile & Safety
        </h1>
        <p className="text-sm text-stone-600 mt-2 max-w-2xl leading-relaxed">
          All dietary preferences, allergen exclusions, and delivery addresses are enforced directly
          on the Twiggy backend and MCP server—never solely in AI prompts.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Active Profile Settings */}
        <form onSubmit={handleSave} className="lg:col-span-7 bg-white border border-stone-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-stone-900">Active Ordering Rules</h2>
            <span className="text-xs text-stone-500 font-mono">
              {user?.is_eval ? 'Session token' : 'Account'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700">Display name</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700">City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value as City)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              >
                {CITY_OPTIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-stone-700">Dietary preference</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['veg', 'jain', 'eggetarian', 'nonveg'] as Diet[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDiet(d)}
                  className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                    diet === d
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                  }`}
                >
                  {DIET_LABELS[d]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-stone-700">Blocked allergens</span>
            <div className="flex flex-wrap gap-2">
              {ALLERGEN_OPTIONS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md border transition-colors capitalize ${
                      active
                        ? 'bg-amber-900 text-white border-amber-900'
                        : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    {a.replace('_', ' ')}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5 sm:col-span-1">
              <span className="text-xs font-medium text-stone-700">Default budget (₹)</span>
              <input
                type="number"
                min={50}
                max={50000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-lg bg-white text-stone-900"
              />
            </label>

            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-stone-700">Delivery address</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-4 pt-2">
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors"
            >
              {busy ? 'Saving…' : 'Save preferences'}
            </button>
            {savedNotice && <span className="text-xs font-medium text-emerald-800">{savedNotice}</span>}
          </div>
        </form>

        {/* Right: Quick Test Sessions + Accounts + MCP Token */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-stone-900">Quick Safety Personas</h2>
            <p className="text-xs text-stone-500">
              Start a fresh isolated session via <span className="font-mono">POST /api/eval/token</span>.
            </p>
            <div className="space-y-2">
              {EVAL_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await onSwitchEvalPreset(p);
                    setDisplayName(p.display_name);
                    setDiet(p.diet);
                    setAllergens(p.allergens);
                    setCity(p.city);
                    setBudget(String(p.budget));
                  }}
                  className="w-full text-left px-3.5 py-2.5 text-xs font-medium text-stone-800 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-lg transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">Account Sign-In</h2>
              {firebaseEmail && (
                <button
                  type="button"
                  onClick={onGoogleSignOut}
                  className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-900"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              )}
            </div>

            {firebaseEmail ? (
              <p className="text-xs text-emerald-800">
                Cloud sync active for {firebaseEmail}
              </p>
            ) : (
              <button
                type="button"
                onClick={onGoogleSignIn}
                className="w-full py-2 px-4 text-xs font-medium text-stone-900 bg-white border border-stone-300 hover:bg-stone-50 rounded-lg transition-colors"
              >
                Continue with Google
              </button>
            )}

            <div className="pt-3 border-t border-stone-100 space-y-3">
              <div className="flex gap-4 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={authMode === 'login' ? 'text-stone-900 underline underline-offset-4' : 'text-stone-400'}
                >
                  Email login
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={authMode === 'register' ? 'text-stone-900 underline underline-offset-4' : 'text-stone-400'}
                >
                  Create account
                </button>
              </div>
              <form onSubmit={handleAuthSubmit} className="space-y-2.5">
                {authMode === 'register' && (
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg"
                  />
                )}
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg"
                />
                {authError && <p className="text-xs text-red-700">{authError}</p>}
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-semibold text-white bg-stone-900 hover:bg-stone-800 rounded-lg"
                >
                  {authMode === 'login' ? 'Sign in' : 'Register'}
                </button>
              </form>
            </div>
          </div>

          {token && (
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                  <Shield className="w-3.5 h-3.5 text-emerald-800" aria-hidden="true" />
                  MCP Bearer Token
                </span>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:text-emerald-950"
                >
                  {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedToken ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-[11px] text-stone-500">
                Use with <span className="font-mono">POST /mcp</span> in MCP Inspector, Claude Desktop, or Cursor. Kept in memory only.
              </p>
              <code className="block text-[10px] font-mono text-stone-600 break-all bg-white border border-stone-200 rounded p-2">
                {token.slice(0, 44)}…{token.slice(-16)}
              </code>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
