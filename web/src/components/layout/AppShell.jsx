import React, { useMemo } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Menu, PanelLeftClose, PanelLeftOpen, Search, LogOut, Plus, Store } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { SidebarNav } from './SidebarNav';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Card';
import { Drawer } from '../ui/Modal';
import { CommandPalette } from '../ui/CommandPalette';
import { MyAccountModal } from '../auth/MyAccountModal';
import { getAuthorizedNavItems, hasUserPermission } from '../../config/navigation';
import { toggleSidebar, setMobileDrawerOpen, setCommandPaletteOpen, setAccountModalOpen } from '../../store/uiSlice';
import { logoutUserThunk } from '../../store/authSlice';
import { cn } from '../../lib/format';

export function AppShell() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, shop } = useSelector((state) => state.auth);
  const { sidebarCollapsed, mobileDrawerOpen, accountModalOpen } = useSelector((state) => state.ui);

  const navItems = useMemo(() => getAuthorizedNavItems(user), [user]);
  const mobileBottomItems = useMemo(() => navItems.slice(0, 4), [navItems]);
  const canSellPos = hasUserPermission(user, 'pos', 'sell');
  const isPos = location.pathname.startsWith('/app/pos');

  const onLogout = async () => {
    await dispatch(logoutUserThunk());
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-[100dvh] bg-[#F8F7F4] text-[#14181F]">
      <aside className={cn('hidden md:flex md:flex-col md:shrink-0 border-r border-[#E5E2DC] bg-white transition-[width] duration-150', sidebarCollapsed ? 'md:w-[72px]' : 'md:w-[260px]')}>
        <div className="flex h-16 items-center justify-between border-b border-[#E5E2DC] px-3.5">
          <BrandMark compact={sidebarCollapsed} subtitle={shop?.shop_name || 'Retail POS'} />
          <button type="button" onClick={() => dispatch(toggleSidebar())} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="flex h-9 w-9 items-center justify-center rounded-lg text-[#525866] hover:bg-[#F2EFE9] cursor-pointer">
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3"><SidebarNav items={navItems} collapsed={sidebarCollapsed} /></div>
        <div className="border-t border-[#E5E2DC] p-3">
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => dispatch(setAccountModalOpen(true))}
              className="mb-2 w-full rounded-lg bg-[#F8F7F4] px-3 py-2 text-left hover:bg-[#F2EFE9] cursor-pointer"
            >
              <div className="truncate text-xs font-semibold text-[#14181F]">{user?.full_name}</div>
              <div className="text-[11px] text-[#525866]">{user?.role_name} • Profile</div>
            </button>
          ) : null}
          <Button variant="ghost" size="sm" leftIcon={LogOut} onClick={onLogout} aria-label="Sign out" className={cn('w-full', sidebarCollapsed ? 'justify-center px-0' : 'justify-start')}>
            {sidebarCollapsed ? '' : 'Sign Out'}
          </Button>
        </div>
      </aside>

      {renderMainAndMobileShell({
        shop, user, canSellPos, isPos, location, navigate, dispatch,
        mobileBottomItems, mobileDrawerOpen, accountModalOpen, navItems, onLogout,
      })}
    </div>
  );
}

function renderMainAndMobileShell({
  shop, user, canSellPos, isPos, location, navigate, dispatch,
  mobileBottomItems, mobileDrawerOpen, accountModalOpen, navItems, onLogout,
}) {
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#E5E2DC] bg-white/95 px-4 sm:px-6 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => dispatch(setMobileDrawerOpen(true))}
              aria-label="Open navigation menu"
              className="flex md:hidden h-11 w-11 items-center justify-center rounded-lg border border-[#E5E2DC] text-[#14181F] hover:bg-[#F2EFE9] cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Store className="hidden sm:block h-4 w-4 text-[#0F6B4E] shrink-0" aria-hidden="true" />
            <span className="truncate font-display text-sm sm:text-base font-semibold text-[#14181F]">
              {shop?.shop_name || 'Retail Store'}
            </span>
            {shop?.state ? (
              <span className="hidden lg:inline-flex">
                <Badge variant="neutral">{shop.state}</Badge>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => dispatch(setCommandPaletteOpen(true))}
              className="flex min-h-11 items-center gap-2 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-3 text-xs text-[#525866] hover:border-[#CFCAC0] hover:text-[#14181F] cursor-pointer"
              aria-label="Quick search navigation"
            >
              <Search className="h-4 w-4" />
              <span className="hidden sm:inline">Quick Jump</span>
              <kbd className="hidden lg:inline rounded border border-[#CFCAC0] bg-white px-1.5 py-0.5 font-mono-num text-[10px]">Ctrl K</kbd>
            </button>
            {canSellPos ? (
              <Button size="md" leftIcon={Plus} onClick={() => navigate('/app/pos')}>
                <span className="hidden sm:inline">New Sale</span>
                <span className="sm:hidden">POS</span>
              </Button>
            ) : null}
          </div>
        </header>

        <main id="main-content" key={isPos ? 'pos' : location.pathname} className={cn('flex-1 p-4 sm:p-6', isPos ? '' : 'route-transition-enter')}>
          <Outlet />
        </main>
      </div>

      <nav aria-label="Mobile primary navigation" className="fixed inset-x-0 bottom-0 z-40 flex md:hidden items-center justify-around gap-1 border-t border-[#E5E2DC] bg-white px-2 py-1">
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.key}
              to={item.path}
              className={({ isActive }) =>
                cn(
                  'flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium',
                  isActive ? 'text-[#0F6B4E] bg-[#E6F4EE]/70 font-semibold' : 'text-[#525866]'
                )
              }
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate max-w-[70px]">{item.key === 'pos' ? 'POS' : item.label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => dispatch(setMobileDrawerOpen(true))}
          className="flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium text-[#525866] cursor-pointer"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      <Drawer
        open={mobileDrawerOpen}
        onClose={() => dispatch(setMobileDrawerOpen(false))}
        title={shop?.shop_name || 'VyaparDesk'}
        subtitle={`${user?.full_name || ''} • ${user?.role_name || ''}`}
        side="left"
        footer={<Button variant="outline" leftIcon={LogOut} className="w-full" onClick={onLogout}>Sign Out</Button>}
      >
        <SidebarNav items={navItems} onSelect={() => dispatch(setMobileDrawerOpen(false))} />
      </Drawer>

      <CommandPalette />
      <MyAccountModal open={accountModalOpen} onClose={() => dispatch(setAccountModalOpen(false))} />
    </>
  );
}

