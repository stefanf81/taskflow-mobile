import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { AdminNotificationsScreen } from '../src/features/admin/AdminNotificationsScreen';

// 'failed': the first load failed (no data); 'stale': a later poll failed (data kept).
let mockIsError: false | 'failed' | 'stale';
let mockIsFocused: boolean;
const mockRefetch = jest.fn();
const mockUseNotifications = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused,
}));

jest.mock('../src/features/admin/useNotifications', () => ({
  useNotifications: (...args: unknown[]) => mockUseNotifications(...args) ?? ({
    data: mockIsError === 'failed' ? undefined : [
      { id: 1, recipient: 'admin@taskflow.com', type: 'APPOINTMENT_CONFIRMED', message: 'Appointment confirmed for John', sentAt: '2026-07-24T10:00:00', status: 'SENT' },
      { id: 2, recipient: 'customer@ex.com', type: 'CANCELLATION', message: 'Booking cancelled', sentAt: '2026-07-23T15:00:00', status: 'SENT' },
    ],
    isLoading: false,
    isError: mockIsError !== false,
    refetch: mockRefetch,
  }),
}));

describe('AdminNotificationsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsError = false;
    mockIsFocused = true;
  });

  it('renders notification outbox title', async () => {
    const { getByText } = await render(<AdminNotificationsScreen />);
    expect(getByText('Email Audit Log')).toBeTruthy();
  });

  it('renders notification items', async () => {
    const { getByText } = await render(<AdminNotificationsScreen />);
    expect(getByText('admin@taskflow.com')).toBeTruthy();
    expect(getByText('customer@ex.com')).toBeTruthy();
  });

  it('renders notification messages', async () => {
    const { getByText } = await render(<AdminNotificationsScreen />);
    expect(getByText('Appointment confirmed for John')).toBeTruthy();
    expect(getByText('Booking cancelled')).toBeTruthy();
  });

  it('renders notification type', async () => {
    const { getByText } = await render(<AdminNotificationsScreen />);
    expect(getByText('Type: APPOINTMENT_CONFIRMED')).toBeTruthy();
    expect(getByText('Type: CANCELLATION')).toBeTruthy();
  });

  it('renders NOTIFICATION OUTBOX badge', async () => {
    const { getByText } = await render(<AdminNotificationsScreen />);
    expect(getByText('NOTIFICATION OUTBOX')).toBeTruthy();
  });

  it('shows error state and retries when the outbox fails to load', async () => {
    mockIsError = 'failed';
    await render(<AdminNotificationsScreen />);
    expect(screen.getByText("Couldn't load the notification outbox.")).toBeTruthy();
    expect(screen.queryByText('Outbox Empty')).toBeNull();
    await fireEvent.press(screen.getByText('Retry'));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the loaded outbox when a later poll fails', async () => {
    mockIsError = 'stale';
    await render(<AdminNotificationsScreen />);
    expect(screen.getByText("Couldn't refresh the outbox. Showing the last loaded emails.")).toBeTruthy();
    expect(screen.getByText('Booking cancelled')).toBeTruthy();
    expect(screen.queryByText("Couldn't load the notification outbox.")).toBeNull();
  });

  it('polls while the tab is focused', async () => {
    mockIsFocused = true;
    await render(<AdminNotificationsScreen />);
    expect(mockUseNotifications).toHaveBeenCalledWith({ poll: true });
  });

  it('stops polling when the tab is not focused', async () => {
    mockIsFocused = false;
    await render(<AdminNotificationsScreen />);
    expect(mockUseNotifications).toHaveBeenCalledWith({ poll: false });
  });
});
