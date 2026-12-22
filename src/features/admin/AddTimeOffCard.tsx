import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorMessage } from '../../components/common/ErrorMessage';
import { Input } from '../../components/common/Input';
import { useAddTimeOff, usePreviewTimeOff } from '../../core/barbers/useBarbers';
import { colors } from '../../theme/colors';
import type { BarberTimeOffRequest, SchedulePreviewResponse } from '../../types/api';
import { getApiErrorMessage } from '../../utils/errors';
import { ConfirmCheckbox } from './ConfirmCheckbox';

interface AddTimeOffCardProps {
  barberId: number | null;
  onMessage: (message: { error?: string; success?: string }) => void;
}

interface Review {
  barberId: number;
  data: BarberTimeOffRequest;
  result: SchedulePreviewResponse;
}

/**
 * Adds time off for the selected barber. The server refuses (409) a time off that would cancel
 * bookings unless the request names the reviewed ones, so every entry is previewed first: without
 * affected bookings it is saved at once, otherwise the owner confirms the cancellations.
 */
export const AddTimeOffCard: React.FC<AddTimeOffCardProps> = ({ barberId, onMessage }) => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const previewMutation = usePreviewTimeOff();
  const addMutation = useAddTimeOff();
  // `isPending` lags a render behind the tap, so a second tap could send the time off twice.
  const inFlight = useRef(false);
  const busy = previewMutation.isPending || addMutation.isPending;
  // A review is about one barber: it does not carry over to another.
  const currentReview = review && review.barberId === barberId ? review : null;

  // Editing the entry makes its review out of date.
  const edit = (setField: (value: string) => void) => (value: string) => {
    setField(value);
    setReview(null);
    setConfirmed(false);
  };

  const save = async ({ barberId: id, data, result }: Review) => {
    try {
      await addMutation.mutateAsync({
        barberId: id,
        data: { ...data, expectedConflicts: result.conflictsRevision },
      });
    } catch (err: unknown) {
      // The affected bookings may have changed: keep the entry, but review it again.
      setReview(null);
      setConfirmed(false);
      setError(getApiErrorMessage(err, 'Failed to record time-off.'));
      return;
    }
    setReview(null);
    setConfirmed(false);
    setStartDate('');
    setEndDate('');
    setReason('');
    const count = result.conflictCount;
    onMessage({
      success:
        count > 0
          ? `Time off added. ${count} ${count === 1 ? 'booking' : 'bookings'} cancelled.`
          : 'Time off added successfully.',
    });
  };

  const handleAdd = async () => {
    if (!barberId || inFlight.current) return;
    if (!startDate.trim() || !endDate.trim()) {
      setError('Start date and end date are required.');
      return;
    }
    inFlight.current = true;
    setError(null);
    onMessage({});
    const data = { startDate: startDate.trim(), endDate: endDate.trim(), reason: reason.trim() };
    // No `finally`: the React Compiler cannot compile one, so each branch releases the lock.
    let result: SchedulePreviewResponse;
    try {
      result = await previewMutation.mutateAsync({ barberId, data });
    } catch (err: unknown) {
      inFlight.current = false;
      setError(getApiErrorMessage(err, 'Failed to record time-off.'));
      return;
    }
    if (result.conflictCount > 0) {
      setReview({ barberId, data, result });
      setConfirmed(false);
    } else {
      await save({ barberId, data, result });
    }
    inFlight.current = false;
  };

  const handleConfirm = async () => {
    if (!currentReview || !confirmed || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    onMessage({});
    await save(currentReview);
    inFlight.current = false;
  };

  const count = currentReview?.result.conflictCount ?? 0;

  return (
    <Card style={styles.card} variant="goldBorder">
      <Text style={styles.title}>Schedule New Time-Off</Text>
      <ErrorMessage message={error || ''} />

      <Input
        label="Start Date (YYYY-MM-DD) *"
        placeholder="2026-08-01"
        value={startDate}
        editable={!busy}
        onChangeText={edit(setStartDate)}
      />
      <Input
        label="End Date (YYYY-MM-DD) *"
        placeholder="2026-08-05"
        value={endDate}
        editable={!busy}
        onChangeText={edit(setEndDate)}
      />
      <Input
        label="Reason / Notes"
        placeholder="Annual leave, illness, or workshop"
        value={reason}
        editable={!busy}
        onChangeText={edit(setReason)}
      />

      {currentReview ? (
        <View>
          <Text style={styles.warning} accessibilityRole="alert">
            {`This time off cancels ${count} ${count === 1 ? 'booking' : 'bookings'} and queues an email to each customer.`}
          </Text>
          <ConfirmCheckbox
            label="Confirm these cancellations"
            checked={confirmed}
            disabled={busy}
            onChange={setConfirmed}
          />
          <Button
            title="Save time off and cancel bookings"
            variant="danger"
            loading={addMutation.isPending}
            disabled={busy || !confirmed}
            onPress={handleConfirm}
            style={styles.button}
          />
        </View>
      ) : (
        <Button
          title="Add Time-Off Record"
          variant="primary"
          loading={busy}
          disabled={busy}
          onPress={handleAdd}
          style={styles.button}
        />
      )}
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 16,
    padding: 16,
  },
  title: {
    color: colors.gold.main,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
  },
  warning: {
    color: colors.status.pending,
    fontSize: 12,
  },
  button: {
    marginTop: 12,
  },
});
