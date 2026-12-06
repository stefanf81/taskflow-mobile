import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import {
  useBatchApproveAppointment,
  useUpdateAppointmentStatus,
  useDeleteAppointment,
} from '../../core/appointments/useAppointments';
import { getApiErrorMessage } from '../../utils/errors';
import type { AppointmentItem } from '../../types/api';

/** How many approvals a bulk approve has in flight at once (web: `BULK_CONCURRENCY`). */
export const BULK_CONCURRENCY = 4;

/** The outcome of one booking of a bulk approve: `error` is null when it was approved. */
export interface BulkApproveResult {
  id: number;
  error: unknown;
}

/**
 * Runs `task` for each id, at most `BULK_CONCURRENCY` at once, and collects every outcome in the
 * order they settle. A failure is recorded and the rest go on.
 */
async function forEachBounded(
  ids: readonly number[],
  task: (id: number) => Promise<unknown>,
): Promise<BulkApproveResult[]> {
  const results: BulkApproveResult[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < ids.length) {
      const id = ids[next++]!;
      try {
        await task(id);
        results.push({ id, error: null });
      } catch (error) {
        results.push({ id, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(BULK_CONCURRENCY, ids.length) }, worker));
  return results;
}

interface Feedback {
  showSuccess: (message: string) => void;
  showError: (message: string) => void;
}

/**
 * What the owner can do to a booking: approve, decline, cancel (after a confirmation), or approve
 * many. Used by the dashboard list and the calendar, so both lock a booking while its request is
 * in flight and report the same messages.
 */
export function useBookingActions({ showSuccess, showError }: Feedback) {
  // The stable functions, not the mutation results: those change identity at every state
  // (idle, pending, success), and every row's handlers with them (BENCHMARKS.md §79).
  const { mutateAsync: updateStatus } = useUpdateAppointmentStatus();
  const { mutateAsync: cancelAppointment } = useDeleteAppointment();
  const { approveOne, refresh } = useBatchApproveAppointment();
  const actionLocks = useRef(new Set<number>());
  const [busyIds, setBusyIds] = useState<number[]>([]);

  // The ref closes the gap before React renders the disabled row. Each row has its own lock.
  const lock = (id: number): boolean => {
    if (actionLocks.current.has(id)) return false;
    actionLocks.current.add(id);
    setBusyIds((ids) => [...ids, id]);
    return true;
  };

  const unlock = (id: number) => {
    actionLocks.current.delete(id);
    setBusyIds((ids) => ids.filter((busyId) => busyId !== id));
  };

  const runAction = (
    id: number,
    action: () => Promise<unknown>,
    success: string,
    fallback: string,
  ) => {
    if (!lock(id)) return;
    void Promise.resolve()
      .then(action)
      .then(
        () => {
          unlock(id);
          showSuccess(success);
        },
        (err: unknown) => {
          unlock(id);
          showError(getApiErrorMessage(err, fallback));
        },
      );
  };

  const approve = (id: number) =>
    runAction(
      id,
      () => updateStatus({ id, status: 'APPROVED' }),
      'Appointment APPROVED! Client notification email queued.',
      'Failed to approve appointment.',
    );

  const deny = (id: number) =>
    runAction(
      id,
      () => updateStatus({ id, status: 'DENIED' }),
      'Appointment DECLINED. Client notification email queued.',
      'Failed to decline appointment.',
    );

  // Takes the row's booking rather than finding it in a list, which changes on every refetch.
  const cancel = (appointment: AppointmentItem) => {
    const id = appointment.id;
    if (
      actionLocks.current.has(id) ||
      (appointment.status !== 'PENDING' && appointment.status !== 'APPROVED')
    )
      return;
    Alert.alert('Cancel Booking', 'Are you sure you want to cancel this booking?', [
      { text: 'Keep Booking', style: 'cancel' },
      {
        text: 'Cancel Booking',
        style: 'destructive',
        onPress: () => {
          void runAction(
            id,
            () => cancelAppointment(id),
            'Booking cancelled.',
            'Failed to cancel booking.',
          );
        },
      },
    ]);
  };

  /**
   * Approves each booking through the per-booking endpoint, `BULK_CONCURRENCY` at a time. Each one
   * succeeds or fails on its own (another request may have taken the slot or changed the status),
   * so one failure never stops the rest. Bookings already in flight are skipped; each is unlocked
   * as soon as its own request settles. The lists are refreshed once, after the last one. The
   * caller reports the outcome.
   */
  const approveMany = (ids: readonly number[]): Promise<BulkApproveResult[]> => {
    const targets = ids.filter((id) => lock(id));
    // No `finally` (the React Compiler cannot compile it): each branch unlocks.
    const approveAndUnlock = (id: number) =>
      Promise.resolve()
        .then(() => approveOne(id))
        .then(
          () => unlock(id),
          (err: unknown) => {
            unlock(id);
            throw err;
          },
        );
    return forEachBounded(targets, approveAndUnlock).then((results) => {
      if (results.length > 0) refresh();
      return results;
    });
  };

  return { busyIds, approve, deny, cancel, approveMany };
}
