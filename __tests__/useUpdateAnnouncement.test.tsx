import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '../src/api/client';
import { useUpdateAnnouncement } from '../src/core/catalog/announcement';
import { shopInfoQuery } from '../src/core/shop/useShopInfo';

jest.mock('../src/api/client', () => ({
  apiClient: { get: jest.fn(), put: jest.fn() },
}));

const client = apiClient as unknown as Record<'get' | 'put', jest.Mock>;

const shopInfo = (announcement: string) => ({
  timeZone: 'Europe/Berlin',
  maxAdvanceDays: 30,
  openingHours: [{ dayOfWeek: 1, opens: '09:00', closes: '17:00' }],
  announcement,
});

let queryClient: QueryClient;

const renderUpdate = () =>
  renderHook(() => useUpdateAnnouncement(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

describe('useUpdateAnnouncement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => queryClient.clear());

  // `/public/shop` is cached for 5 minutes and the native HTTP cache would answer a refetch
  // from disk with the old text, so the saved text has to come from the PUT's response.
  it('puts the stored text into the shop info instead of refetching it', async () => {
    queryClient.setQueryData(shopInfoQuery.queryKey, shopInfo('Old promo'));
    client.put.mockResolvedValueOnce({ data: { active: true, message: 'Summer sale' } });
    const { result } = await renderUpdate();

    await act(async () => {
      await result.current.mutateAsync({ message: 'Summer sale' });
    });

    expect(client.put).toHaveBeenCalledWith('/api/v1/catalog/announcement', { message: 'Summer sale' });
    expect(queryClient.getQueryData(shopInfoQuery.queryKey)).toEqual(shopInfo('Summer sale'));
    expect(client.get).not.toHaveBeenCalled();
  });

  it('clears the strip when the owner hides it', async () => {
    queryClient.setQueryData(shopInfoQuery.queryKey, shopInfo('Old promo'));
    client.put.mockResolvedValueOnce({ data: { active: false } });
    const { result } = await renderUpdate();

    await act(async () => {
      await result.current.mutateAsync({});
    });

    expect(queryClient.getQueryData(shopInfoQuery.queryKey)?.announcement).toBe('');
  });

  it('does not let a refetch already in flight land the old text afterwards', async () => {
    queryClient.setQueryData(shopInfoQuery.queryKey, shopInfo('Old promo'));
    let answerRefetch: (value: unknown) => void = () => {};
    client.get.mockReturnValueOnce(new Promise((resolve) => (answerRefetch = resolve)));
    // A refetch that started before the save (staleTime 0 forces it past the cached value).
    void queryClient.fetchQuery({ ...shopInfoQuery, staleTime: 0 }).catch(() => {});
    expect(client.get).toHaveBeenCalledTimes(1);
    client.put.mockResolvedValueOnce({ data: { active: true, message: 'Summer sale' } });
    const { result } = await renderUpdate();

    await act(async () => {
      await result.current.mutateAsync({ message: 'Summer sale' });
    });
    await act(async () => answerRefetch({ data: shopInfo('Old promo') }));

    expect(queryClient.getQueryData(shopInfoQuery.queryKey)?.announcement).toBe('Summer sale');
  });
});
