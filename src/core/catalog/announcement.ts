import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  announcementResponseSchema,
  announcementSchema,
} from '@taskflow/schemas';
import { AnnouncementRequest, AnnouncementResponse } from '../../types/api';
import { apiClient } from '../../api/client';
import { parseContract, parseRequest } from '../../api/contracts';
import { shopInfoQuery } from '../shop/useShopInfo';

/**
 * The owner's edit of the home screen's promo strip. Guests read the strip from the shop info
 * (`useShopInfo().announcement`), which a save updates with the text the server stored.
 */
export const announcementApi = {
  updateAnnouncement: async (request: AnnouncementRequest): Promise<AnnouncementResponse> => {
    const payload = parseRequest(announcementSchema, request, 'PUT /api/v1/catalog/announcement');
    const response = await apiClient.put<unknown>('/api/v1/catalog/announcement', payload);
    return parseContract(announcementResponseSchema, response.data, 'PUT /api/v1/catalog/announcement');
  },
};

export const useUpdateAnnouncement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: AnnouncementRequest) => announcementApi.updateAnnouncement(request),
    onSuccess: async (saved) => {
      // The response is what the server stored, so it goes straight into the cache instead of
      // refetching `/public/shop`. A refetch already in flight (a launch prefetch, a focus refetch)
      // is cancelled first: it may have read the old text and would otherwise land it afterwards.
      await queryClient.cancelQueries({ queryKey: shopInfoQuery.queryKey });
      if (queryClient.getQueryData(shopInfoQuery.queryKey) === undefined) {
        void queryClient.invalidateQueries({ queryKey: shopInfoQuery.queryKey });
        return;
      }
      queryClient.setQueryData(shopInfoQuery.queryKey, (current) =>
        current ? { ...current, announcement: saved.message } : current,
      );
    },
  });
};
