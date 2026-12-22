import {
  activeCategory,
  ALL_CATEGORIES,
  categoryKey,
  categoryLabel,
  categoryOptions,
} from '../src/features/booking/serviceCategories';
import { filterServices, findLookbookService } from '../src/features/booking/bookingWizard';
import type { ServiceItem } from '../src/types/api';

const service = (id: number, name: string, category: string): ServiceItem => ({
  id,
  name,
  category,
  price: 45,
  durationMinutes: 30,
  description: '',
});

describe('service categories', () => {
  it('offers the seeded tabs until the catalog has services', () => {
    expect(categoryOptions([]).map((option) => option.value)).toEqual(['all', 'hair', 'beard', 'combo']);
  });

  it('follows the catalog: seeded categories in menu order, then the owner’s own', () => {
    const options = categoryOptions(
      [{ category: 'spa' }, { category: 'Combo' }, { category: 'Hair ' }, { category: 'SPA' }],
      'All Services',
    );
    expect(options).toEqual([
      { value: ALL_CATEGORIES, label: 'All Services' },
      { value: 'hair', label: 'Haircuts' },
      { value: 'combo', label: 'Combos' },
      { value: 'spa', label: 'Spa' },
    ]);
  });

  it('reads a category the same however it is typed', () => {
    expect(categoryKey(' Hair ')).toBe('hair');
    expect(categoryLabel(' HAIR')).toBe('Haircuts');
    expect(categoryLabel('hot towel')).toBe('Hot towel');
    const services = [service(1, 'Cut', 'Hair '), service(2, 'Shave', 'beard')];
    expect(filterServices(services, 'hair', '').map((s) => s.id)).toEqual([1]);
  });

  it('falls back to All once the catalog no longer has the selected tab', () => {
    const options = categoryOptions([{ category: 'hair' }]);
    expect(activeCategory(options, 'hair')).toBe('hair');
    expect(activeCategory(options, 'spa')).toBe(ALL_CATEGORIES);
  });
});

describe('findLookbookService', () => {
  const style = { serviceId: 1, serviceName: 'Classic Haircut', category: 'hair' };

  it('finds a renamed service by id before another one by name', () => {
    const services = [service(7, 'Classic Haircut', 'hair'), service(1, 'Signature Cut', 'hair')];
    expect(findLookbookService(services, style)?.name).toBe('Signature Cut');
  });

  it('finds a service that was added again by its name, in any case', () => {
    expect(findLookbookService([service(12, 'classic haircut', 'hair')], style)?.id).toBe(12);
  });

  it('is undefined when the catalog no longer offers it', () => {
    expect(findLookbookService([service(2, 'Beard Trim', 'beard')], style)).toBeUndefined();
  });
});
