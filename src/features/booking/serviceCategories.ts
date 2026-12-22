import type { ServiceItem } from '../../types/api';

/** The tab that shows the whole menu. */
export const ALL_CATEGORIES = 'all';

export interface CategoryOption {
  value: string;
  label: string;
}

/** The seeded categories (V5__create_service_catalog.sql), in menu order, with their tab labels. */
const KNOWN_CATEGORIES: readonly CategoryOption[] = [
  { value: 'hair', label: 'Haircuts' },
  { value: 'beard', label: 'Beards & Shaves' },
  { value: 'combo', label: 'Combos' },
];

/**
 * The key a service's category is filtered by. The owner types the category as free text, so
 * "Hair " and "hair" are the same tab.
 */
export function categoryKey(category: string): string {
  return category.trim().toLowerCase();
}

/** How a category is shown: the seeded ones by their label, any other as the owner typed it. */
export function categoryLabel(category: string): string {
  const key = categoryKey(category);
  const typed = category.trim();
  return (
    KNOWN_CATEGORIES.find((option) => option.value === key)?.label ??
    typed.charAt(0).toUpperCase() + typed.slice(1)
  );
}

/**
 * The category tabs for a catalog (web: `service-categories.ts`): All, then the seeded categories
 * the catalog uses, then any other category in the order the catalog lists it. An empty catalog
 * gets the seeded tabs, so the row does not change once the services arrive.
 */
export function categoryOptions(
  services: readonly Pick<ServiceItem, 'category'>[],
  allLabel = 'All',
): readonly CategoryOption[] {
  const all = { value: ALL_CATEGORIES, label: allLabel };
  if (services.length === 0) return [all, ...KNOWN_CATEGORIES];

  const used = new Map<string, string>();
  for (const { category } of services) {
    const key = categoryKey(category);
    if (key && key !== ALL_CATEGORIES && !used.has(key)) used.set(key, category);
  }
  const known = KNOWN_CATEGORIES.filter((option) => used.has(option.value));
  const others = [...used]
    .filter(([key]) => !known.some((option) => option.value === key))
    .map(([value, category]) => ({ value, label: categoryLabel(category) }));
  return [all, ...known, ...others];
}

/** The tab in effect: the selected one, or All once the catalog no longer has it. */
export function activeCategory(options: readonly CategoryOption[], selected: string): string {
  return options.some((option) => option.value === selected) ? selected : ALL_CATEGORIES;
}
