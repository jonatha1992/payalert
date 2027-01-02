import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'components/DashboardSidebar.tsx'), 'utf8');

describe('DashboardSidebar responsive drawer', () => {
  it('does not pin a fixed desktop-width sidebar on mobile', () => {
    expect(source).not.toContain('w-64');
  });

  it('reuses the shared drawer state and responsive sidebar classes', () => {
    expect(source).toContain("from '@/hooks/useSidebarState'");
    expect(source).toContain('useSidebarState()');
    for (const className of [
      'sidebar-mobile-bar',
      'sidebar-backdrop',
      'sidebar-shell',
      'is-collapsed',
      'is-mobile-open',
      'sidebar-heading',
      'sidebar-brand',
      'sidebar-toggle',
      'sidebar-mobile-close',
      'sidebar-link',
      'sidebar-label',
      'sidebar-user',
    ]) {
      expect(source).toContain(className);
    }
  });

  it('uses clean solid heading text without gradient or tracking-widest uppercase', () => {
    expect(source).not.toContain('bg-clip-text');
    expect(source).not.toContain('text-transparent');
    expect(source).not.toContain('bg-gradient-to-r');
    expect(source).not.toContain('tracking-widest');
    expect(source).not.toContain('uppercase');
    expect(source).toContain('<h1 className="text-2xl font-bold tracking-tight text-white">');
  });

  it('gives mobile menu buttons 44px tap targets and accessible controls', () => {
    expect(source).toContain('aria-label="Abrir menú"');
    expect(source).toContain('aria-expanded={mobileOpen}');
    expect(source).toContain('aria-label="Cerrar menú"');
    expect((source.match(/min-w-11 min-h-11/g) || []).length).toBeGreaterThanOrEqual(2);

    const buttons = source.match(/<button\b[\s\S]*?>/g) || [];
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    for (const button of buttons) {
      expect(button).toContain('type="button"');
    }

    const iconTags = source.match(/<(?:Icon|Menu|X|ChevronLeft|LogOut)\b[\s\S]*?\/>/g) || [];
    expect(iconTags.length).toBeGreaterThanOrEqual(5);
    for (const icon of iconTags) {
      expect(icon).toContain('aria-hidden="true"');
    }
  });

  it('marks the active link and closes the mobile drawer when a nav link is clicked', () => {
    expect(source).toContain("aria-current={isActive ? 'page' : undefined}");
    expect(source).toContain(".closest('a')");
    expect(source).toContain('closeMobile()');
  });

  it('keeps role menus, subtitle, email and sign-out action', () => {
    expect(source).toContain("href: '/dashboard'");
    expect(source).toContain("href: '/dashboard/stores'");
    expect(source).toContain("href: '/dashboard/reports'");
    expect(source).toContain("href: '/dashboard/integrations'");
    expect(source).toContain("href: '/dashboard/expenses'");
    expect(source).toContain("href: '/dashboard/employees'");
    expect(source).toContain("href: '/dashboard/settings'");
    expect(source).not.toContain("href: '/dashboard/apps'");
    expect(source).toContain("name: 'Terminal', href: '/dashboard/terminal'");
    expect(source).toContain("profile?.role === 'employee' ? 'Terminal Empleado' : 'Panel de Dueño'");
    expect(source).toContain('profile?.email');
    expect(source).toContain('Cerrar Sesión');
    expect(source).toContain('signOut()');
  });

  it('keeps every menu link at least 40px tall', () => {
    const css = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8');
    expect(css).toMatch(/^\.sidebar-link \{[^}]*min-height: 2\.5rem;/m);
  });
});
