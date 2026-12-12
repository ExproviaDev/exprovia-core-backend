import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { isNotNull } from 'drizzle-orm';
import { db } from '../src/config/db';
import { serviceCategories, services } from '../src/db/schema';
import { LUCIDE_ICON_NAMES, LUCIDE_ICONS_VERSION } from '../src/lib/lucideIcons';

describe('Lucide icon names', () => {
  it('the name list matches the installed react-icons (else run pnpm icons:gen)', () => {
    const pkg = new URL('../node_modules/react-icons/', import.meta.url);
    const { version } = JSON.parse(readFileSync(new URL('package.json', pkg), 'utf8'));
    const dts = readFileSync(new URL('lu/index.d.ts', pkg), 'utf8');
    const names = [...dts.matchAll(/export declare const (Lu\w+): IconType;/g)].map((m) => m[1]);
    expect(LUCIDE_ICONS_VERSION).toBe(version);
    expect([...LUCIDE_ICON_NAMES].sort()).toEqual(names.sort());
  });

  it('migration 0020 turned the old enum names into Lucide names', async () => {
    // the 6 main services come from migration 0002 with the old names (chat, spark …)
    const cats = await db.select({ icon: serviceCategories.icon }).from(serviceCategories);
    const svc = await db
      .select({ icon: services.iconName })
      .from(services)
      .where(isNotNull(services.iconName));
    const icons = [...cats, ...svc].map((r) => r.icon!);
    expect(icons.length).toBeGreaterThan(6);
    expect(icons.filter((i) => !LUCIDE_ICON_NAMES.has(i))).toEqual([]);
  });
});
