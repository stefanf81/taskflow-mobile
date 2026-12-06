import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Only the transport is mocked: the mutation hooks, the cache writes and the invalidation are real.
const mockUpdateAppointmentStatusFn = jest.fn();
jest.mock('../src/core/appointments/appointments', () => ({
  appointmentsApi: {
    updateAppointmentStatus: (...args: unknown[]) => mockUpdateAppointmentStatusFn(...args),
    deleteAppointment: jest.fn(),
  },
}));

import { BULK_CONCURRENCY, useBookingActions } from '../src/features/admin/useBookingActions';

const booking = (id: number, status: string) => ({
  id,
  publicId: `TF-${id}`,
  customerName: `Customer ${id}`,
  customerEmail: `c${id}@ex.com`,
  customerPhone: '+15550000000',
  barberName: 'Alex',
  bookingDate: '2026-11-23',
  bookingTime: '10:00',
  serviceType: 'Classic Haircut',
  status,
  createdAt: '2026-11-20T10:00:00Z',
  updatedAt: '2026-11-20T10:00:00Z',
});

const adminKey = ['appointments', undefined, undefined, 0, 10];

/** Each approval request waits until the test settles it. */
function deferApprovals() {
  const pending = new Map<number, { resolve: () => void; reject: (err: unknown) => void }>();
  mockUpdateAppointmentStatusFn.mockImplementation(
    (id: number) =>
      new Promise((resolve, reject) => {
        pending.set(id, { resolve: () => resolve(booking(id, 'APPROVED')), reject });
      }),
  );
  return pending;
}

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

let queryClient: QueryClient;

async function renderActions() {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
  return renderHook(() => useBookingActions({ showSuccess: jest.fn(), showError: jest.fn() }), {
    wrapper,
  });
}

describe('useBookingActions.approveMany', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterEach(() => queryClient.clear());

  it(`approves each booking through the per-booking endpoint, ${BULK_CONCURRENCY} at a time`, async () => {
    const pending = deferApprovals();
    const { result } = await renderActions();

    let done!: Promise<{ id: number; error: unknown }[]>;
    await act(async () => {
      done = result.current.approveMany([1, 2, 3, 4, 5, 6]);
    });
    await flush();
    expect(BULK_CONCURRENCY).toBe(4);
    expect(mockUpdateAppointmentStatusFn.mock.calls.map(([id]) => id)).toEqual([1, 2, 3, 4]);
    expect(mockUpdateAppointmentStatusFn.mock.calls.every(([, status]) => status === 'APPROVED')).toBe(true);

    // A finished one frees its worker for the next booking.
    await act(async () => pending.get(2)!.resolve());
    await flush();
    expect(mockUpdateAppointmentStatusFn).toHaveBeenCalledTimes(5);

    await act(async () => {
      [1, 3, 4, 5].forEach((id) => pending.get(id)!.resolve());
    });
    await flush();
    await act(async () => pending.get(6)!.resolve());
    const results = await done;

    expect(results.map((r) => r.id).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(results.every((r) => r.error === null)).toBe(true);
  });

  it('goes on after a failure and returns the error of each failed booking', async () => {
    const conflict = { response: { status: 409, data: { message: 'Slot already taken' } } };
    mockUpdateAppointmentStatusFn.mockImplementation((id: number) =>
      id === 12 ? Promise.reject(conflict) : Promise.resolve(booking(id, 'APPROVED')),
    );
    const { result } = await renderActions();

    let results: { id: number; error: unknown }[] = [];
    await act(async () => {
      results = await result.current.approveMany([11, 12, 13]);
    });

    expect(mockUpdateAppointmentStatusFn).toHaveBeenCalledTimes(3);
    expect(results.find((r) => r.id === 12)?.error).toBe(conflict);
    expect(results.filter((r) => r.error === null).map((r) => r.id).sort()).toEqual([11, 13]);
    expect(result.current.busyIds).toEqual([]);
  });

  it('refreshes the lists once, after the last approval, not per booking', async () => {
    const pending = deferApprovals();
    const { result } = await renderActions();
    const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');

    let done!: Promise<unknown>;
    await act(async () => {
      done = result.current.approveMany([1, 2, 3]);
    });
    await flush();
    await act(async () => {
      pending.get(1)!.resolve();
      pending.get(2)!.reject({ response: { status: 409 } });
    });
    await flush();
    expect(invalidateQueries).not.toHaveBeenCalled();

    await act(async () => {
      pending.get(3)!.resolve();
      await done;
    });
    const appointmentsInvalidations = invalidateQueries.mock.calls.filter(
      ([filters]) => (filters?.queryKey as unknown[] | undefined)?.[0] === 'appointments',
    );
    expect(appointmentsInvalidations).toHaveLength(1);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['calendarAppointments'] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['busySlots'] });
  });

  it('writes each approval into the cached list as soon as it is answered', async () => {
    const pending = deferApprovals();
    const { result } = await renderActions();
    queryClient.setQueryData(adminKey, {
      page: {
        content: [booking(1, 'PENDING'), booking(2, 'PENDING')],
        page: { number: 0, size: 10, totalElements: 2, totalPages: 1 },
      },
      stats: null,
    });
    const statuses = () =>
      queryClient
        .getQueryData<{ page: { content: { status: string }[] } }>(adminKey)
        ?.page.content.map((item) => item.status);

    let done!: Promise<unknown>;
    await act(async () => {
      done = result.current.approveMany([1, 2]);
    });
    await flush();
    await act(async () => pending.get(1)!.resolve());
    await flush();
    expect(statuses()).toEqual(['APPROVED', 'PENDING']);

    await act(async () => {
      pending.get(2)!.resolve();
      await done;
    });
    expect(statuses()).toEqual(['APPROVED', 'APPROVED']);
  });

  it('skips bookings already in flight and unlocks each one when its own request settles', async () => {
    const pending = deferApprovals();
    const { result } = await renderActions();

    await act(async () => result.current.approve(1));
    await flush();
    expect(result.current.busyIds).toEqual([1]);

    let done!: Promise<{ id: number; error: unknown }[]>;
    await act(async () => {
      done = result.current.approveMany([1, 2, 3]);
    });
    await flush();
    // Booking 1 has one request (its own), not a second one from the batch.
    expect(mockUpdateAppointmentStatusFn.mock.calls.map(([id]) => id)).toEqual([1, 2, 3]);
    expect([...result.current.busyIds].sort()).toEqual([1, 2, 3]);

    await act(async () => pending.get(2)!.resolve());
    await flush();
    expect([...result.current.busyIds].sort()).toEqual([1, 3]);

    await act(async () => {
      pending.get(3)!.resolve();
      await done;
    });
    expect((await done).map((r) => r.id)).toEqual([2, 3]);
    expect(result.current.busyIds).toEqual([1]);
    await act(async () => pending.get(1)!.resolve());
    await flush();
    expect(result.current.busyIds).toEqual([]);
  });

  it('sends and refreshes nothing when every booking is already in flight', async () => {
    deferApprovals();
    const { result } = await renderActions();
    await act(async () => result.current.approve(1));
    const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');

    let results: unknown[] = [null];
    await act(async () => {
      results = await result.current.approveMany([1]);
    });

    expect(results).toEqual([]);
    expect(mockUpdateAppointmentStatusFn).toHaveBeenCalledTimes(1);
    expect(invalidateQueries).not.toHaveBeenCalled();
  });
});
