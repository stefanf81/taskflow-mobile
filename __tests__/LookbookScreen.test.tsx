import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { LookbookScreen } from '../src/features/landing/LookbookScreen';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

describe('LookbookScreen', () => {
  it('renders lookbook title', async () => {
    const { getByText } = await render(<LookbookScreen />);
    expect(getByText('Style Lookbook')).toBeTruthy();
  });

  it('renders subtitle', async () => {
    const { getByText } = await render(<LookbookScreen />);
    expect(getByText(/Explore signature cuts/)).toBeTruthy();
  });

  it('hands the catalog service of a card to the booking wizard', async () => {
    const { getAllByText } = await render(<LookbookScreen />);
    await fireEvent.press(getAllByText('Book This Look')[1]);
    expect(mockNavigate).toHaveBeenCalledWith('Booking', {
      lookbookStyle: { serviceId: 2, serviceName: 'Modern Skin Fade', category: 'hair' },
    });
  });
});
