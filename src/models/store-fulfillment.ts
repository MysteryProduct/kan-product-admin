import { isAxiosError } from 'axios';
import axiosInstance from '@/lib/axios';
import { pickDefined } from '@/lib/pick-defined';
import { storeOrderListParams } from '@/lib/store-order-list';
import {
  ConvertToDeliveryDto,
  CreateCustomReturnDto,
  CreateParcelDto,
  CreateStoreReturnDto,
  DecideCancellationDto,
  DecideLatePaymentDto,
  RecordManualRefundDto,
  StoreLatePayment,
  StoreRefund,
  EditParcelAddressDto,
  HandoverDto,
  ParcelAddressHistoryEntry,
  PickupContactLogDto,
  RecordParcelReturnDto,
  SecondAppointmentDto,
  StoreOrderList,
  StoreOrderListFilters,
  StoreOrderWithParcels,
  StoreTaxInvoiceRequestList,
  StoreAmountMismatch,
  StoreHeldCardRequest,
  CloseHeldCardRequestResult,
} from '@/types/store-fulfillment';

// The API rejects unknown body fields, so each request carries only these.
// Top-level lists are checked against its DTOs by tests/api-write-contract.test.mjs;
// the nested item lists are checked there by their own test.
const ADDRESS_FIELDS = [
  'recipient_name',
  'recipient_phone',
  'address_line1',
  'address_line2',
  'district',
  'province',
  'postal_code',
] as const;
const PARCEL_FIELDS = ['carrier_name', 'tracking_number', ...ADDRESS_FIELDS] as const;
const EDIT_ADDRESS_FIELDS = [...ADDRESS_FIELDS, 'reason'] as const;
const CONVERT_FIELDS = [...ADDRESS_FIELDS, 'note'] as const;
const PARCEL_RETURN_FIELDS = ['reason', 'contact_outcome', 'contact_note'] as const;
const DECISION_FIELDS = ['decision', 'note'] as const;
const MANUAL_REFUND_FIELDS = ['reference', 'amount', 'transferred_at'] as const;
const RETURN_FIELDS = ['return_reference', 'reason', 'note'] as const;
const CUSTOM_RETURN_FIELDS = [
  'return_reference',
  'reason',
  'note',
  'goods_returned',
  'refund_account_name',
  'refund_account_bank',
  'refund_account_number',
] as const;
const APPOINTMENT_FIELDS = ['scheduled_at', 'note'] as const;
const CONTACT_LOG_FIELDS = ['channel', 'outcome', 'note'] as const;
const HANDOVER_FIELDS = ['phone', 'recipient_name'] as const;
const CLOSE_CARD_REQUEST_FIELDS = ['reason'] as const;

class StoreFulfillmentModel {
  // TASK-0038: newest first, for staff to find orders waiting on a document.
  async listTaxInvoiceRequests(
    page = 1,
    limit = 10,
  ): Promise<StoreTaxInvoiceRequestList> {
    const response = await axiosInstance.get<StoreTaxInvoiceRequestList>(
      '/fulfillment/tax-invoices',
      { params: { page, limit } },
    );
    return response.data;
  }

  // TASK-0436, TASK-0446: held card requests of a shipping charge or of an order, oldest first.
  async listHeldCardRequests(): Promise<StoreHeldCardRequest[]> {
    const response = await axiosInstance.get<StoreHeldCardRequest[]>('/fulfillment/card-requests/held');
    return response.data;
  }

  // TASK-0436: the API searches Omise again before it closes; it may link the charge instead.
  async closeHeldCardRequest(requestId: string, reason: string): Promise<CloseHeldCardRequestResult> {
    const response = await axiosInstance.post<CloseHeldCardRequestResult>(
      `/fulfillment/card-requests/${requestId}/close`,
      pickDefined({ reason }, CLOSE_CARD_REQUEST_FIELDS),
    );
    return response.data;
  }

  // TASK-0492: payments of another amount still to go back, oldest first. An API before it has no such list.
  async listAmountMismatches(): Promise<StoreAmountMismatch[]> {
    try {
      const response = await axiosInstance.get<StoreAmountMismatch[]>('/fulfillment/amount-mismatches');
      return response.data;
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) return [];
      throw error;
    }
  }

  // TASK-0498: those staff closed without returning the money, latest first. An API before it has no such list.
  async listClosedMismatches(): Promise<StoreAmountMismatch[]> {
    try {
      const response = await axiosInstance.get<StoreAmountMismatch[]>('/fulfillment/amount-mismatches/closed');
      return response.data;
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) return [];
      throw error;
    }
  }

  // TASK-0498: closed without returning the money. The API asks Omise about a card one first.
  async closeAmountMismatch(attemptId: string, reason: string): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/amount-mismatches/${attemptId}/close`,
      pickDefined({ reason }, CLOSE_CARD_REQUEST_FIELDS),
    );
  }

  // TASK-0492: a PromptPay one staff transferred back. The API checks the amount with Omise first.
  async recordMismatchRefund(
    attemptId: string,
    dto: { reference: string; amount: number; transferred_at: string },
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/amount-mismatches/${attemptId}/refund`,
      pickDefined(dto, MANUAL_REFUND_FIELDS),
    );
  }

  // TASK-0088: find an order by phone, name, member email, sale order code or
  // id, and filter by status, method and day. Newest first.
  async listOrders(
    filters: StoreOrderListFilters,
    page = 1,
    limit = 20,
  ): Promise<StoreOrderList> {
    const response = await axiosInstance.get<StoreOrderList>(
      '/fulfillment/orders',
      { params: storeOrderListParams(filters, page, limit) },
    );
    return response.data;
  }

  async getOrder(storeOrderId: string): Promise<StoreOrderWithParcels> {
    const response = await axiosInstance.get<StoreOrderWithParcels>(
      `/fulfillment/orders/${storeOrderId}`,
    );
    return response.data;
  }

  async createParcel(
    storeOrderId: string,
    dto: CreateParcelDto,
  ): Promise<{ parcelId: string }> {
    const response = await axiosInstance.post<{ parcelId: string }>(
      `/fulfillment/orders/${storeOrderId}/parcels`,
      {
        ...pickDefined(dto, PARCEL_FIELDS),
        // A missing list is left out so the API refuses it, instead of failing here.
        ...(dto.items !== undefined && {
          items: dto.items.map((item) => pickDefined(item, ['sale_order_list_id', 'quantity'] as const)),
        }),
      },
    );
    return response.data;
  }

  async holdParcel(parcelId: string, reason?: string): Promise<void> {
    await axiosInstance.post(`/fulfillment/parcels/${parcelId}/hold`, { reason });
  }

  async editParcelAddress(
    parcelId: string,
    dto: EditParcelAddressDto,
  ): Promise<void> {
    await axiosInstance.patch(
      `/fulfillment/parcels/${parcelId}/address`,
      pickDefined(dto, EDIT_ADDRESS_FIELDS),
    );
  }

  async shipParcel(parcelId: string): Promise<void> {
    await axiosInstance.post(`/fulfillment/parcels/${parcelId}/ship`);
  }

  // Gives the parcel's quantities back to the order so they can be recorded
  // again correctly. The API refuses this once the parcel has shipped.
  async voidParcel(parcelId: string, reason: string): Promise<void> {
    await axiosInstance.post(`/fulfillment/parcels/${parcelId}/void`, {
      reason,
    });
  }

  // TASK-0037: only after the second pickup appointment was missed. The API
  // decides whether shipping is owed; the answer says how much.
  async convertToDelivery(
    storeOrderId: string,
    dto: ConvertToDeliveryDto,
  ): Promise<{ shippingFee: number }> {
    const response = await axiosInstance.post<{ shippingFee: number }>(
      `/fulfillment/orders/${storeOrderId}/convert-to-delivery`,
      pickDefined(dto, CONVERT_FIELDS),
    );
    return response.data;
  }

  // A shipped parcel that came back. The API gives its quantities back and
  // issues the shipping charge the resend must wait for.
  async recordParcelReturn(
    parcelId: string,
    dto: RecordParcelReturnDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/parcels/${parcelId}/return`,
      pickDefined(dto, PARCEL_RETURN_FIELDS),
    );
  }

  async getAddressHistory(parcelId: string): Promise<ParcelAddressHistoryEntry[]> {
    const response = await axiosInstance.get<ParcelAddressHistoryEntry[]>(
      `/fulfillment/parcels/${parcelId}/address-history`,
    );
    return response.data;
  }

  // Approving also starts the refund, so the API answers with whatever the
  // gateway said about it - that result is what staff act on next.
  async decideCancellation(
    requestId: string,
    dto: DecideCancellationDto,
  ): Promise<{ status: string; refund?: StoreRefund }> {
    const response = await axiosInstance.post<{
      status: string;
      refund?: StoreRefund;
    }>(`/fulfillment/cancellations/${requestId}/decision`, pickDefined(dto, DECISION_FIELDS));
    return response.data;
  }

  // TASK-0423: null once the payment has been decided about.
  async getLatePayment(storeOrderId: string): Promise<StoreLatePayment | null> {
    const response = await axiosInstance.get<{ payment: StoreLatePayment | null }>(
      `/fulfillment/late-payments/${storeOrderId}`,
    );
    return response.data.payment;
  }

  // A card refund is started at once; PromptPay waits for the transfer to be
  // recorded, as for a cancellation.
  async decideLatePayment(
    storeOrderId: string,
    dto: DecideLatePaymentDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/late-payments/${storeOrderId}/decision`,
      pickDefined(dto, DECISION_FIELDS),
    );
  }

  // Retry for a refund that failed or is still pending at the gateway. Safe
  // to press again: the API never asks for the same money twice.
  async retryRefund(refundId: string): Promise<StoreRefund> {
    const response = await axiosInstance.post<StoreRefund>(
      `/fulfillment/cancellations/refunds/${refundId}/attempt`,
    );
    return response.data;
  }

  // Records a refund the shop transferred itself, for money the gateway
  // cannot return. The evidence is required by the API, not just by the form.
  async recordManualRefund(
    refundId: string,
    dto: RecordManualRefundDto,
  ): Promise<StoreRefund> {
    const response = await axiosInstance.post<StoreRefund>(
      `/fulfillment/cancellations/refunds/${refundId}/manual`,
      pickDefined(dto, MANUAL_REFUND_FIELDS),
    );
    return response.data;
  }

  // A shipping payment the shop was not owed (TASK-0037). A card payment is
  // refunded through the gateway at once; PromptPay waits for the transfer
  // to be recorded through recordManualRefund().
  async refundExcessShipping(gatewayChargeId: string): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/cancellations/shipping-payments/${encodeURIComponent(gatewayChargeId)}/refund`,
    );
  }

  // TASK-0109: goods the customer returned after receipt. A card refund is
  // started at once; PromptPay waits for the transfer to be recorded through
  // recordManualRefund(), like any other transfer refund.
  async createReturn(
    storeOrderId: string,
    dto: CreateStoreReturnDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/returns/orders/${storeOrderId}`,
      {
        ...pickDefined(dto, RETURN_FIELDS),
        ...(dto.items !== undefined && {
          items: dto.items.map((item) =>
            pickDefined(item, ['sale_order_list_id', 'quantity', 'restock'] as const),
          ),
        }),
      },
    );
  }

  // TASK-0217: a Custom order returned after delivery. The API returns the
  // whole order and opens a transfer refund for everything received; the
  // transfer is then recorded through recordManualRefund().
  async createCustomReturn(
    storeOrderId: string,
    dto: CreateCustomReturnDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/returns/orders/${storeOrderId}/custom`,
      pickDefined(dto, CUSTOM_RETURN_FIELDS),
    );
  }

  async markPickupReady(storeOrderId: string): Promise<void> {
    await axiosInstance.post(`/fulfillment/pickup/orders/${storeOrderId}/ready`);
  }

  async scheduleSecondAppointment(
    storeOrderId: string,
    dto: SecondAppointmentDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/pickup/orders/${storeOrderId}/second-appointment`,
      pickDefined(dto, APPOINTMENT_FIELDS),
    );
  }

  async logPickupContact(
    storeOrderId: string,
    dto: PickupContactLogDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/pickup/orders/${storeOrderId}/contact-log`,
      pickDefined(dto, CONTACT_LOG_FIELDS),
    );
  }

  async handoverPickup(
    storeOrderId: string,
    dto: HandoverDto,
  ): Promise<void> {
    await axiosInstance.post(
      `/fulfillment/pickup/orders/${storeOrderId}/handover`,
      pickDefined(dto, HANDOVER_FIELDS),
    );
  }
}

export default StoreFulfillmentModel;
