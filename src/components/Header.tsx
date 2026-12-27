import { ShoppingBag } from 'lucide-react';

export type ActiveView = 'genie' | 'explore' | 'orders' | 'profile';

interface HeaderProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  cartCount: number;
  onOpenCart: () => void;
}

export function Header({ activeView, onSelectView, cartCount, onOpenCart }: HeaderProps) {
  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'genie', label: 'Genie' },
    { id: 'explore', label: 'Explore' },
    { id: 'orders', label: 'Orders' },
    { id: 'profile', label: 'Profile' },
  ];

  return (
    <header className="sticky top-0 z-30 h-16 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-stone-200/80">
      <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element display wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('genie')}
          className="font-display text-2xl font-semibold tracking-tight text-stone-900 whitespace-nowrap shrink-0"
        >
          Twiggy
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav aria-label="Primary" className="flex items-center gap-5 sm:gap-7 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  active
                    ? 'text-stone-900 border-emerald-800'
                    : 'text-stone-500 border-transparent hover:text-stone-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action (Cart) */}
        <button
          type="button"
          onClick={onOpenCart}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Cart</span>
          <span className="font-mono tabular-nums">({cartCount})</span>
        </button>
      </div>
    </header>
  );
}
