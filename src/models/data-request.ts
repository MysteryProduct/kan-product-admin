import axiosInstance from '@/lib/axios';
import { dataRequestListParams } from '@/lib/data-request';
import { pickDefined } from '@/lib/pick-defined';
import type {
  CloseDataRequestDto,
  CreateGuestDataRequestDto,
  CreateMemberDataRequestDto,
  DataRequestDetail,
  DataRequestFilters,
  DataRequestList,
  GuestDataCopy,
  RecipientDataCopy,
} from '@/types/data-request';

// Before it mails the link the API may ask the payment provider about a pending charge.
const SEND_LINK_TIMEOUT_MS = 30_000;

class DataRequestModel {
  async list(filters: DataRequestFilters, page: number, limit: number): Promise<DataRequestList> {
    const response = await axiosInstance.get<DataRequestList>('/data-requests', {
      params: dataRequestListParams(filters, page, limit),
    });
    return response.data;
  }

  async get(id: string): Promise<DataRequestDetail> {
    const response = await axiosInstance.get<DataRequestDetail>(`/data-requests/${encodeURIComponent(id)}`);
    return response.data;
  }

  async createForMember(dto: CreateMemberDataRequestDto): Promise<DataRequestDetail> {
    const response = await axiosInstance.post<DataRequestDetail>(
      '/data-requests/members',
      pickDefined(dto, ['kind', 'email', 'received_at'] as const),
    );
    return response.data;
  }

  async createForGuest(dto: CreateGuestDataRequestDto): Promise<DataRequestDetail> {
    const response = await axiosInstance.post<DataRequestDetail>(
      '/data-requests/guests',
      pickDefined(dto, ['kind', 'code', 'phone', 'received_at'] as const),
    );
    return response.data;
  }

  /** Mails the link to the account's own address; sending again voids the earlier link. */
  async sendLink(id: string): Promise<DataRequestDetail> {
    const response = await axiosInstance.post<DataRequestDetail>(`/data-requests/${id}/link`, undefined, {
      timeout: SEND_LINK_TIMEOUT_MS,
    });
    return response.data;
  }

  async recordCallback(id: string): Promise<DataRequestDetail> {
    const response = await axiosInstance.post<DataRequestDetail>(`/data-requests/${id}/callback`);
    return response.data;
  }

  /** The order's data, to read out to the customer. Every call is logged with the employee's name. */
  async openGuestCopy(id: string): Promise<GuestDataCopy | RecipientDataCopy> {
    const response = await axiosInstance.post<GuestDataCopy | RecipientDataCopy>(`/data-requests/${id}/guest-copy`);
    return response.data;
  }

  async close(id: string, dto: CloseDataRequestDto): Promise<DataRequestDetail> {
    const response = await axiosInstance.post<DataRequestDetail>(
      `/data-requests/${id}/close`,
      pickDefined(dto, ['outcome', 'reason'] as const),
    );
    return response.data;
  }
}

export default DataRequestModel;
