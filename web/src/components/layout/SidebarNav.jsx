import React from 'react';
import { NavLink } from 'react-router-dom';
import { DESIGN_SYSTEM_NAV } from '../../config/navigation';
import { cn } from '../../lib/format';

export function SidebarNav({ items = [], collapsed = false, onSelect = null }) {
  return (
    <nav aria-label="Main navigation" className="space-y-1">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.key}
            to={item.path}
            title={collapsed ? item.label : undefined}
            onClick={() => onSelect?.()}
            className={({ isActive }) =>
              cn(
                'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                collapsed ? 'justify-center px-2' : '',
                isActive
                  ? 'bg-[#E6F4EE] text-[#0F6B4E] font-semibold'
                  : 'text-[#525866] hover:bg-[#F2EFE9] hover:text-[#14181F]'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed ? <span className="truncate">{item.label}</span> : null}
          </NavLink>
        );
      })}

      <div className="my-2 border-t border-[#E5E2DC]" />
      <NavLink
        to={DESIGN_SYSTEM_NAV.path}
        title={collapsed ? DESIGN_SYSTEM_NAV.label : undefined}
        onClick={() => onSelect?.()}
        className={({ isActive }) =>
          cn(
            'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
            collapsed ? 'justify-center px-2' : '',
            isActive
              ? 'bg-[#E6F4EE] text-[#0F6B4E] font-semibold'
              : 'text-[#6E7687] hover:bg-[#F2EFE9] hover:text-[#14181F]'
          )
        }
      >
        <DESIGN_SYSTEM_NAV.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {!collapsed ? <span className="truncate">{DESIGN_SYSTEM_NAV.label}</span> : null}
      </NavLink>
    </nav>
  );
}
