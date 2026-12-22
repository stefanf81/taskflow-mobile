import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { customerApi } from './customer';
import { useAuthStore } from '../../core/auth/useAuthStore';
import { getHttpStatus } from '../../utils/errors';
import {
  invalidateBookingQueries,
  queryKeys,
  recheckMoveSlots,
  updateCachedBooking,
} from '../../query/queryKeys';

export const useCustomerAppointments = (
  page = 0,
  size = 10,
  { subscribed = true, enabled = true }: { subscribed?: boolean; enabled?: boolean } = {},
) => {
  return useQuery({
    queryKey: queryKeys.customerAppointments.page(page, size),
    queryFn: async ({ signal }) => {
      try {
        return await customerApi.getAppointments(page, size, { signal });
      } catch (error) {
        // 403: the address is not verified after all. The session was restored before the backend
        // asked for a code. The portal then shows the code form and this query is disabled.
        if (getHttpStatus(error) === 403) useAuthStore.getState().setEmailVerified(false);
        throw error;
      }
    },
    staleTime: 10000,
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
    subscribed,
    enabled,
  });
};

export const useCancelCustomerAppointment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (publicId: string) => customerApi.cancelAppointment(publicId),
    // The cancelled slot is free again, and the admin list changed too. A soft cancel: the
    // booking stays, as CANCELLED.
    onSuccess: (_, publicId) => {
      updateCachedBooking(queryClient, { publicId }, { status: 'CANCELLED' });
      invalidateBookingQueries(queryClient);
    },
  });
};

export const useRescheduleCustomerAppointment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      publicId,
      bookingDate,
      bookingTime,
    }: {
      publicId: string;
      bookingDate: string;
      bookingTime: string;
    }) => customerApi.rescheduleAppointment(publicId, { bookingDate, bookingTime }),
    onSuccess: (updated) => {
      updateCachedBooking(queryClient, { publicId: updated.publicId }, updated);
      invalidateBookingQueries(queryClient);
    },
    onError: (_, { publicId }) => recheckMoveSlots(queryClient, publicId),
  });
};
