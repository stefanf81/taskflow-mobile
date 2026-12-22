import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { freezeDate, restoreClock } from '../test/fakeClock';

const mockNavigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
  setParams: jest.fn(),
  addListener: () => () => undefined,
};
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: undefined }),
  useNavigation: () => mockNavigation,
}));

import { useBookingWizard } from '../src/features/booking/useBookingWizard';
import {
  usePublicRescheduleAppointment,
  useRescheduleAvailability,
} from '../src/core/appointments/useAppointments';
import { useRescheduleCustomerAppointment } from '../src/features/customer/useCustomer';
import { appointmentsApi } from '../src/core/appointments/appointments';
import { customerApi } from '../src/features/customer/customer';
import { catalogApi } from '../src/core/catalog/catalog';
import { barbersApi } from '../src/core/barbers/barbers';
import { queryClient } from '../src/query/queryClient';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
const refusal = (status: number) =>
  Object.assign(new Error('refused'), {
    isAxiosError: true,
    response: { status, data: { message: 'This slot was just taken.' } },
  });

/**
 * A refused booking or move most often means the slot was taken since the free slots were loaded.
 * Without asking again the picker kept offering it, and every retry failed the same way.
 */
describe('a refused booking or move asks for the free slots again', () => {
  beforeEach(() => {
    freezeDate('2026-08-12T08:00:00'); // a Wednesday, before opening
    jest.spyOn(catalogApi, 'getAllServices').mockResolvedValue([
      { id: 1, name: 'Classic Haircut', category: 'hair', price: 45, durationMinutes: 30, description: '' },
    ]);
    jest.spyOn(barbersApi, 'getPublicBarbers').mockResolvedValue([]);
    jest.spyOn(appointmentsApi, 'getShopInfo').mockRejectedValue(refusal(404));
  });
  afterEach(() => {
    queryClient.clear();
    jest.restoreAllMocks();
    restoreClock();
  });

  const submitRefused = async (status: number) => {
    const getBusySlots = jest.spyOn(appointmentsApi, 'getBusySlots').mockResolvedValue([]);
    jest.spyOn(appointmentsApi, 'createAppointment').mockRejectedValue(refusal(status));
    const hook = await renderHook(() => useBookingWizard(), { wrapper });
    await settle();
    for (let step = 1; step < 4; step++) {
      await act(async () => hook.result.current.goToNextStep());
      await settle();
    }
    await act(async () => {
      hook.result.current.setContactField('name', 'Jane');
      hook.result.current.setContactField('email', 'jane@example.com');
      hook.result.current.setContactField('phone', '555');
    });
    expect(getBusySlots).toHaveBeenCalledTimes(1);

    // Someone else has the slot by now.
    const { selectedTime } = hook.result.current;
    getBusySlots.mockResolvedValue([selectedTime]);
    await act(async () => hook.result.current.submitBooking());
    await settle();
    expect(hook.result.current.error).toBeTruthy();
    return { hook, getBusySlots, selectedTime };
  };

  it.each([400, 409])('booking wizard, on a %i', async (status) => {
    const { hook, getBusySlots, selectedTime } = await submitRefused(status);

    expect(getBusySlots).toHaveBeenCalledTimes(2);
    expect(hook.result.current.availability.busySlots).toEqual([selectedTime]);
    await act(async () => hook.result.current.goToPreviousStep());
    await act(async () => hook.result.current.goToNextStep());
    expect(hook.result.current.step).toBe(3);
    expect(hook.result.current.error).toMatch(/already booked/);
    await hook.unmount();
  });

  it('booking wizard, not on a server error, which says nothing about the slot', async () => {
    const { hook, getBusySlots } = await submitRefused(500);
    expect(getBusySlots).toHaveBeenCalledTimes(1);
    await hook.unmount();
  });

  it('guest reschedule', async () => {
    const availability = jest
      .spyOn(appointmentsApi, 'publicRescheduleAvailability')
      .mockResolvedValue([]);
    jest.spyOn(appointmentsApi, 'publicRescheduleAppointment').mockRejectedValue(refusal(400));
    const hook = await renderHook(
      () => ({
        slots: useRescheduleAvailability('TF-1', '2026-08-13', 'jane@example.com'),
        move: usePublicRescheduleAppointment(),
      }),
      { wrapper },
    );
    await settle();
    availability.mockResolvedValue(['10:00']);
    await act(async () =>
      hook.result.current.move.mutate({
        publicId: 'TF-1',
        email: 'jane@example.com',
        bookingDate: '2026-08-13',
        bookingTime: '10:00',
      }),
    );
    await settle();

    expect(availability).toHaveBeenCalledTimes(2);
    expect(hook.result.current.slots.data).toEqual(['10:00']);
    await hook.unmount();
  });

  it('customer reschedule', async () => {
    const availability = jest
      .spyOn(appointmentsApi, 'customerRescheduleAvailability')
      .mockResolvedValue([]);
    jest.spyOn(customerApi, 'rescheduleAppointment').mockRejectedValue(refusal(409));
    const hook = await renderHook(
      () => ({
        slots: useRescheduleAvailability('TF-1', '2026-08-13'),
        move: useRescheduleCustomerAppointment(),
      }),
      { wrapper },
    );
    await settle();
    availability.mockResolvedValue(['10:00']);
    await act(async () =>
      hook.result.current.move.mutate({
        publicId: 'TF-1',
        bookingDate: '2026-08-13',
        bookingTime: '10:00',
      }),
    );
    await settle();

    expect(availability).toHaveBeenCalledTimes(2);
    expect(hook.result.current.slots.data).toEqual(['10:00']);
    await hook.unmount();
  });
});
