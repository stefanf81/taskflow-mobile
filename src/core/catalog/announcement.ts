import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  announcementResponseSchema,
  announcementSchema,
  AnnouncementRequest,
  AnnouncementResponse,
} from '@taskflow/schemas';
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
      // A refetch would not reach the server: `/public/shop` is cached for 5 minutes and the
      // native HTTP cache answers it from disk with the old text (docs/agents/gotchas.md). The
      // response is what the server stored, so it goes into the cache instead. A refetch already
      // in flight is cancelled first, so it cannot land the old text afterwards.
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
