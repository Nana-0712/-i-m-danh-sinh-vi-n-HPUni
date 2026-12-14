/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { LogOut, Menu, X, ChevronDown, ChevronRight } from 'lucide-react';
import AvatarImage from './AvatarImage.tsx';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  children?: SidebarNavItem[];
  defaultSelectId?: string;
}

interface PortalSidebarLayoutProps {
  portalTitle: string;
  portalSubtitle: string;
  roleLabel: string;
  accentTheme: 'blue' | 'teal' | 'slate';
  userName: string;
  userMeta: string;
  userAvatarUrl?: string;
  userFallbackIcon: React.ReactNode;
  navItems: SidebarNavItem[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  onLogout: () => void;
  sidebarFooterExtra?: React.ReactNode;
  children: React.ReactNode;
}

function containsTabId(items: SidebarNavItem[] | undefined, targetId: string): boolean {
  if (!items) return false;
  return items.some((it) => it.id === targetId || containsTabId(it.children, targetId));
}

export default function PortalSidebarLayout({
  roleLabel,
  accentTheme,
  userName,
  userMeta,
  userAvatarUrl,
  userFallbackIcon,
  navItems,
  activeTab,
  onSelectTab,
  onLogout,
  sidebarFooterExtra,
  children,
}: PortalSidebarLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Auto-expand any parent menu whose descendant is currently active
  useEffect(() => {
    const updates: Record<string, boolean> = {};
    const checkItems = (items: SidebarNavItem[]) => {
      items.forEach((it) => {
        if (it.children && it.children.length > 0 && containsTabId(it.children, activeTab)) {
          updates[it.id] = true;
          checkItems(it.children);
        }
      });
    };
    checkItems(navItems);
    if (Object.keys(updates).length > 0) {
      setExpandedGroups((prev) => ({ ...prev, ...updates }));
    }
  }, [activeTab, navItems]);

  const themeClasses = {
    blue: {
      activeNav: 'bg-blue-600 text-white shadow-sm',
      activeParentNav: 'bg-blue-50 text-blue-800',
      inactiveNav: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
      roleText: 'text-blue-700',
      avatarBg: 'bg-blue-50 text-blue-600 border-blue-200',
      topAccent: 'bg-blue-600',
    },
    teal: {
      activeNav: 'bg-teal-700 text-white shadow-sm',
      activeParentNav: 'bg-teal-50 text-teal-800',
      inactiveNav: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
      roleText: 'text-teal-700',
      avatarBg: 'bg-teal-50 text-teal-700 border-teal-200',
      topAccent: 'bg-teal-700',
    },
    slate: {
      activeNav: 'bg-slate-900 text-white shadow-sm',
      activeParentNav: 'bg-slate-100 text-slate-900',
      inactiveNav: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
      roleText: 'text-slate-700',
      avatarBg: 'bg-slate-100 text-slate-700 border-slate-200',
      topAccent: 'bg-slate-900',
    },
  }[accentTheme];

  const renderNavItems = (items: SidebarNavItem[], depth = 0) => (
    <div className={depth === 0 ? 'space-y-1' : 'mt-1 ml-3 pl-2.5 border-l border-slate-200 space-y-1'}>
      {items.map((item) => {
        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isExactActive = item.id === activeTab;
        const hasActiveDescendant = hasChildren && containsTabId(item.children, activeTab);
        const isExpanded = Boolean(expandedGroups[item.id] ?? hasActiveDescendant);

        return (
          <div key={item.id}>
            <button
              type="button"
              onClick={() => {
                if (hasChildren) {
                  setExpandedGroups((prev) => ({ ...prev, [item.id]: !isExpanded }));
                } else {
                  onSelectTab(item.id);
                  setMobileMenuOpen(false);
                }
              }}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-left ${
                isExactActive
                  ? themeClasses.activeNav
                  : hasActiveDescendant
                  ? themeClasses.activeParentNav
                  : themeClasses.inactiveNav
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
              {hasChildren && (
                <span className="shrink-0 opacity-70">
                  {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                </span>
              )}
            </button>

            {hasChildren && isExpanded && item.children && renderNavItems(item.children, depth + 1)}
          </div>
        );
      })}
    </div>
  );

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      {/* Brand / Portal Identifier */}
      <div className="p-5 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <div
            className={`h-8 w-8 rounded-lg ${themeClasses.topAccent} text-white flex items-center justify-center font-extrabold text-xs shrink-0`}
          >
            HP
          </div>
          <div className="min-w-0">
            <div className={`text-[11px] font-bold uppercase tracking-wider truncate ${themeClasses.roleText}`}>
              {roleLabel}
            </div>
            <div className="text-sm font-extrabold text-slate-900 truncate">eHPUni Attendance</div>
          </div>
        </div>
      </div>

      {/* Left Vertical Navigation Menu */}
      <nav className="flex-1 overflow-y-auto p-3" aria-label="Danh mục điều hướng">
        {renderNavItems(navItems)}
      </nav>

      {/* User Summary & Logout */}
      <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 space-y-3">
        <div className="flex items-center gap-2.5">
          <AvatarImage
            src={userAvatarUrl}
            alt={userName}
            className="h-9 w-9 rounded-lg object-cover border border-slate-200 shrink-0"
            fallback={
              <div className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${themeClasses.avatarBg}`}>
                {userFallbackIcon}
              </div>
            }
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-900 truncate">{userName}</div>
            <div className="text-[11px] text-slate-500 font-mono truncate">{userMeta}</div>
          </div>
        </div>

        {sidebarFooterExtra}

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-red-600 bg-white border border-red-200 hover:bg-red-50 hover:border-red-300 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Đăng xuất
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex">
      {/* Desktop Fixed/Sticky Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              aria-label="Đóng menu"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Workspace (No white top bar) */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen bg-slate-50">
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto">
          <div className="lg:hidden mb-4">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Mở danh mục"
            >
              <Menu className="h-4 w-4" />
              Danh mục
            </button>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
