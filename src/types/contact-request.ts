import { PaginationMeta } from './pagination';

export type ContactRequestStatus = 'new' | 'contacting' | 'closed';

export interface ContactRequest {
  contactRequestId: string;
  // ADR-0001: CR + Bangkok day + number, issued by the API on create.
  contactRequestCode: string;
  customerId: string | null;
  productId: string;
  productName: string;
  contactName: string;
  // Empty once the customer deleted the account: name, phone and message went with it, and the API refuses edits.
  contactPhone: string;
  quantity: number;
  message: string | null;
  status: ContactRequestStatus;
  contactResult: string | null;
  handledBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContactRequestResponse {
  data: ContactRequest[];
  meta: PaginationMeta;
}

export interface UpdateContactRequestDto {
  status?: ContactRequestStatus;
  contact_result?: string;
}
