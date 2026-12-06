import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { ErrorMessage } from '../src/components/common/ErrorMessage';

describe('ErrorMessage Component', () => {
  it('renders the error message text', async () => {
    const { getByText } = await render(<ErrorMessage message="Something went wrong" />);
    expect(getByText('Something went wrong')).toBeTruthy();
  });

  it('returns null when message is empty', async () => {
    const { queryByText } = await render(<ErrorMessage message="" />);
    expect(queryByText('')).toBeNull();
  });

  it('returns null when message is falsy', async () => {
    const { container } = await render(<ErrorMessage message={'' as string} />);
    expect(container.children.length).toBe(0);
  });

  it('is an alert that screen readers read out when it appears or changes', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear();
    const view = await render(<ErrorMessage message="" />);
    expect(announce).not.toHaveBeenCalled();

    await view.rerender(<ErrorMessage message="Failed to save." />);
    expect(screen.getByRole('alert')).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(announce).toHaveBeenLastCalledWith('Failed to save.');

    await view.rerender(<ErrorMessage message="Slot taken." />);
    expect(announce).toHaveBeenLastCalledWith('Slot taken.');
    expect(announce).toHaveBeenCalledTimes(2);
    announce.mockRestore();
  });
});
