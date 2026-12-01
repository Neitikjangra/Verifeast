import { Menu, ShoppingBag, X } from 'lucide-react';
import { useState } from 'react';
import { VERIFEAST_LOGO_URL } from '../data/verifeastData';

export type AppView = 'shop' | 'passport' | 'index' | 'failwall' | 'profile';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  bagCount: number;
  onOpenBag: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'passport', label: 'Passport' },
  { id: 'index', label: 'Index' },
  { id: 'shop', label: 'Shop' },
  { id: 'failwall', label: 'Fail Wall' },
  { id: 'profile', label: 'Profile' },
];

export function Header({
  activeView,
  onNavigate,
  bagCount,
  onOpenBag,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (view: AppView) => {
    onNavigate(view);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className="sticky top-0 z-40 bg-[#F5F2EB]/95 backdrop-blur-sm border-b border-[#E2DDD3]">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Verifeast Saffron Logo Mark + Wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('shop')}
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#112E24]"
        >
          <span className="w-9 h-9 rounded-md overflow-hidden border border-[#E2DDD3] bg-[#F5F2EB] shrink-0 flex items-center justify-center">
            <img
              src={VERIFEAST_LOGO_URL}
              alt="Verifeast saffron leaf mark"
              className="w-full h-full object-cover object-[50%_26%] scale-[1.7]"
            />
          </span>
          <span className="font-display text-xl font-semibold tracking-tight text-[#2B151B]">
            Verifeast
          </span>
        </button>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#112E24] ${
                  isActive
                    ? 'text-[#112E24] border-[#112E24]'
                    : 'text-[#5A625D] border-transparent hover:text-[#2B151B] hover:border-[#E2DDD3]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenBag}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#FAF8F4] bg-[#112E24] hover:bg-[#0A2018] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#112E24]"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">Bag ({bagCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            className="md:hidden p-2 text-[#171D1A] border border-[#E2DDD3] rounded-md bg-white"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-[#E2DDD3] bg-[#F5F2EB] px-4 py-3 flex flex-wrap gap-2"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`px-3 py-1.5 text-sm font-medium rounded-md whitespace-nowrap ${
                  isActive
                    ? 'bg-[#112E24] text-[#FAF8F4]'
                    : 'bg-white text-[#171D1A] border border-[#E2DDD3]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
