import { useEffect } from 'react';
import {
  focusManager,
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { authApi } from '../../core/auth/auth';
import { useAuthStore } from '../../core/auth/useAuthStore';
import { queryKeys } from '../../query/queryKeys';

/** The address is proven: load the bookings the server kept back until now. */
function onVerified(queryClient: QueryClient): void {
  useAuthStore.getState().setEmailVerified(true);
  void queryClient.invalidateQueries({ queryKey: queryKeys.customerAppointments.all });
}

/**
 * Asks the server once whether the address is verified by now. Deliberately not a cached query: a
 * remembered "verified", with bookings that still answer 403, reloads them in an endless loop.
 */
async function recheck(queryClient: QueryClient): Promise<void> {
  try {
    if ((await authApi.me()).emailVerified) onVerified(queryClient);
  } catch {
    // Offline or a server error: the form stays, and the next return to the app asks again.
  }
}

/**
 * Asks again whenever the app returns to the foreground. The user leaves the app to read the code,
 * and may confirm the address on the website instead: without this the app would keep asking for a
 * code that is no longer needed.
 */
export const useVerificationRecheck = (): void => {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      focusManager.subscribe((focused) => {
        if (focused) void recheck(queryClient);
      }),
    [queryClient],
  );
};

export const useVerifyEmail = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => authApi.verifyEmail(code),
    onSuccess: () => onVerified(queryClient),
  });
};

export const useResendVerificationCode = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => authApi.resendVerificationCode(),
    // The server accepts this for a verified account too, but sends nothing: find out, so nobody
    // waits for a code that never comes.
    onSuccess: () => {
      void recheck(queryClient);
    },
  });
};
