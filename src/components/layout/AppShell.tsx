import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  ClipboardCheck,
  Cog,
  Download,
  LayoutDashboard,
  MapPinCheck,
  Menu,
  Settings,
  SlidersHorizontal,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { CLUB_CONFIG, getInitials } from '../../config/clubConfig.ts';
import { useApp } from '../../context/AppContext.tsx';

interface NavItemConfig {
  to: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

interface AppShellProps {
  children: React.ReactNode;
}

/**
 * Single consistent navigation shell.
 * - Theme control lives ONLY inside Settings (no repeated toggle in header or sidebar).
 * - Account / Settings shortcuts live ONLY in the sidebar nav (footer is static identity info).
 * - Logout button lives ONLY inside Settings.
 */
export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const { currentUser, pendingCount } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen]);

  if (!currentUser) return null;

  const isAdmin = currentUser.role === 'admin';

  // Exact role-based sidebar lists per specification
  const navItems: NavItemConfig[] = isAdmin
    ? [
        { to: '/overview', label: 'Overview', icon: <LayoutDashboard size={18} /> },
        { to: '/export', label: 'Attendance Export', icon: <Download size={18} /> },
        {
          to: '/people',
          label: 'Club People',
          icon: <Users size={18} />,
          badge: pendingCount > 0 ? pendingCount : undefined,
        },
        {
          to: '/manual',
          label: 'Manual Attendance',
          icon: <ClipboardCheck size={18} />,
        },
        {
          to: '/configuration',
          label: 'Attendance Configuration',
          icon: <SlidersHorizontal size={18} />,
        },
        { to: '/account', label: 'Account', icon: <UserCircle size={18} /> },
        { to: '/settings', label: 'Settings', icon: <Settings size={18} /> },
      ]
    : [
        { to: '/overview', label: 'Overview', icon: <LayoutDashboard size={18} /> },
        {
          to: '/mark',
          label: 'Mark Attendance',
          icon: <MapPinCheck size={18} />,
        },
        { to: '/people', label: 'Club People', icon: <Users size={18} /> },
        { to: '/account', label: 'Account', icon: <UserCircle size={18} /> },
        { to: '/settings', label: 'Settings', icon: <Settings size={18} /> },
      ];

  const activeNav =
    navItems.find((item) => location.pathname.startsWith(item.to)) ?? navItems[0];

  return (
    <div className="app-shell">
      {/* Compact Mobile Header (hamburger + page label only — no repeated controls) */}
      <header className="mobile-header">
        <div className="mobile-header-left">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={20} />
          </button>
          <span className="mobile-header-title">{activeNav.label}</span>
        </div>
      </header>

      {/* Backdrop behind sliding mobile sidebar */}
      <div
        className={`sidebar-backdrop ${drawerOpen ? 'is-open' : ''}`}
        aria-hidden="true"
        onClick={() => setDrawerOpen(false)}
      />

      {/* Persistent Desktop Sidebar / Sliding Mobile Drawer */}
      <aside
        className={`sidebar ${drawerOpen ? 'is-open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-brand">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <Cog size={18} strokeWidth={2.2} />
            </div>
            <div className="brand-text">
              <span className="brand-name">{CLUB_CONFIG.clubName}</span>
              <span className="brand-subtitle">Attendance System</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm sidebar-close-btn"
            aria-label="Close navigation menu"
            onClick={() => setDrawerOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-role-strip">
          <span className="sidebar-section-label">
            {isAdmin ? 'Admin Console' : 'Member Portal'}
          </span>
          <span className={`badge ${isAdmin ? 'badge-accent' : 'badge-neutral'}`}>
            {isAdmin ? 'Admin' : 'Member'}
          </span>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`}
              onClick={() => setDrawerOpen(false)}
            >
              <span className="nav-item-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span style={{ lineHeight: 1.25 }}>{item.label}</span>
              {item.badge !== undefined && (
                <span className="nav-badge" aria-label={`${item.badge} pending`}>
                  {item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Static identity strip (not a duplicate Account button) */}
        <div className="sidebar-footer">
          <div className="sidebar-user" style={{ cursor: 'default' }}>
            <span className="avatar avatar-sm" aria-hidden="true">
              {getInitials(currentUser.name)}
            </span>
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{currentUser.name}</div>
              <div className="sidebar-user-role">
                {currentUser.rollNumber} · {currentUser.branch}
              </div>
            </div>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <div className="main-content">{children}</div>
      </main>
    </div>
  );
};
