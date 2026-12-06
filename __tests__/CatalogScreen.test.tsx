import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
let mockRouteNames: string[];
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    dispatch: mockDispatch,
    getState: () => ({ routes: mockRouteNames.map((name) => ({ name })) }),
  }),
  CommonActions: { navigate: (payload: unknown) => ({ type: 'NAVIGATE', payload }) },
  CompositeNavigationProp: jest.fn(),
}));

// 'failed': the first load failed (no data); 'stale': a background refetch failed (data kept).
let mockIsError: false | 'failed' | 'stale';
const mockRefetch = jest.fn();

jest.mock('../src/core/catalog/useCatalog', () => ({
  useCatalog: () => ({
    data: mockIsError === 'failed' ? undefined : [
      { id: 1, name: 'Classic Haircut', price: 45, durationMinutes: 30, category: 'hair', description: 'Classic' },
      { id: 2, name: 'Luxury Shave', price: 35, durationMinutes: 45, category: 'beard', description: 'Premium' },
      { id: 3, name: 'Gold Combo', price: 1250, durationMinutes: 75, category: 'combo', description: 'Full package' },
    ],
    isLoading: false,
    isError: mockIsError !== false,
    refetch: mockRefetch,
  }),
}));

import { CatalogScreen, getBookingRouteName } from '../src/features/landing/CatalogScreen';

describe('CatalogScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsError = false;
    mockRouteNames = ['Home', 'Booking', 'Catalog', 'Lookbook'];
  });

  it('renders catalog title', async () => {
    await render(<CatalogScreen />);
    expect(screen.getByText('Service Catalog')).toBeTruthy();
  });

  it('renders service items', async () => {
    await render(<CatalogScreen />);
    expect(screen.getByText('Classic Haircut')).toBeTruthy();
    expect(screen.getByText('Luxury Shave')).toBeTruthy();
    expect(screen.getByText('Gold Combo')).toBeTruthy();
  });

  it('renders prices', async () => {
    await render(<CatalogScreen />);
    expect(screen.getByText('$45.00')).toBeTruthy();
    expect(screen.getByText('$35.00')).toBeTruthy();
    // The shared formatter, as on web: with a thousands separator.
    expect(screen.getByText('$1,250.00')).toBeTruthy();
  });

  it('ignores spaces around the search text', async () => {
    await render(<CatalogScreen />);
    await fireEvent.changeText(screen.getByPlaceholderText('Search services...'), ' shave ');
    expect(screen.getByText('Luxury Shave')).toBeTruthy();
    expect(screen.queryByText('Classic Haircut')).toBeNull();
  });

  it('renders category filter chips from backend category values', async () => {
    await render(<CatalogScreen />);
    expect(screen.getByText('All Services')).toBeTruthy();
    // 'Haircuts' appears as a chip AND as the Classic Haircut badge
    expect(screen.getAllByText('Haircuts').length).toBeGreaterThanOrEqual(1);
    // 'Beards & Shaves' appears as a chip AND as the Luxury Shave badge
    expect(screen.getAllByText('Beards & Shaves').length).toBeGreaterThanOrEqual(1);
    // 'Combos' appears as a chip AND as the Gold Combo badge
    expect(screen.getAllByText('Combos').length).toBeGreaterThanOrEqual(1);
  });

  it('filters services by category', async () => {
    await render(<CatalogScreen />);
    // [0] is the filter chip (rendered before the list); badges share the label
    await fireEvent.press(screen.getAllByText('Haircuts')[0]);
    expect(screen.getByText('Classic Haircut')).toBeTruthy();
    expect(screen.queryByText('Luxury Shave')).toBeNull();
    expect(screen.queryByText('Gold Combo')).toBeNull();

    await fireEvent.press(screen.getAllByText('Beards & Shaves')[0]);
    expect(screen.getByText('Luxury Shave')).toBeTruthy();
    expect(screen.queryByText('Classic Haircut')).toBeNull();

    await fireEvent.press(screen.getAllByText('Combos')[0]);
    expect(screen.getByText('Gold Combo')).toBeTruthy();
    expect(screen.queryByText('Luxury Shave')).toBeNull();
  });

  // ============ ERROR STATE ============
  it('shows error state and retries when the catalog fails to load', async () => {
    mockIsError = 'failed';
    await render(<CatalogScreen />);
    expect(screen.getByText("Couldn't load the service catalog.")).toBeTruthy();
    expect(screen.queryByText('No Services Found')).toBeNull();
    expect(screen.queryByText('Classic Haircut')).toBeNull();
    await fireEvent.press(screen.getByText('Retry'));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the loaded catalog when a background refetch fails', async () => {
    mockIsError = 'stale';
    await render(<CatalogScreen />);
    expect(screen.getByText("Couldn't refresh the catalog. Showing the last loaded services.")).toBeTruthy();
    expect(screen.getByText('Classic Haircut')).toBeTruthy();
    expect(screen.queryByText("Couldn't load the service catalog.")).toBeNull();
  });
});

describe('CatalogScreen "Book" navigation (MOB-7)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsError = false;
  });

  it('navigates to "Booking" in the guest tab navigator with the service preselected', async () => {
    mockRouteNames = ['Home', 'Booking', 'Catalog', 'Lookbook'];
    await render(<CatalogScreen />);
    await fireEvent.press(screen.getAllByText('Book')[1]!);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'NAVIGATE',
      payload: { name: 'Booking', params: { preselectedService: 'Luxury Shave' } },
    });
  });

  it('navigates to "NewBooking" in the customer tab navigator (the Book button used to do nothing)', async () => {
    mockRouteNames = ['CustomerAppointments', 'NewBooking', 'CustomerCatalog'];
    await render(<CatalogScreen />);
    await fireEvent.press(screen.getAllByText('Book')[0]!);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'NAVIGATE',
      payload: { name: 'NewBooking', params: { preselectedService: 'Classic Haircut' } },
    });
  });

  it('getBookingRouteName chooses by the current navigator route names', () => {
    expect(getBookingRouteName(['Home', 'Booking', 'Catalog', 'Lookbook'])).toBe('Booking');
    expect(getBookingRouteName(['CustomerAppointments', 'NewBooking', 'CustomerCatalog'])).toBe(
      'NewBooking',
    );
    expect(getBookingRouteName([])).toBe('Booking');
  });
});
