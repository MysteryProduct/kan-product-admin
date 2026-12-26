import bankAccountCreate from './articles/bank-account-create';
import categoryCreate from './articles/category-create';
import colorCreate from './articles/color-create';
import customAfterProduction from './articles/custom-after-production';
import customApprove from './articles/custom-approve';
import customCancel from './articles/custom-cancel';
import dataRequestGuest from './articles/data-request-guest';
import dataRequestMember from './articles/data-request-member';
import dataRequestReject from './articles/data-request-reject';
import amountMismatch from './articles/amount-mismatch';
import decideCancellation from './articles/decide-cancellation';
import jobOrderCreate from './articles/job-order-create';
import jobOrderFinish from './articles/job-order-finish';
import jobOrderStatus from './articles/job-order-status';
import materialCreate from './articles/material-create';
import parcelReturned from './articles/parcel-returned';
import productCreate from './articles/product-create';
import readyGoods from './articles/ready-goods';
import receiptEdit from './articles/receipt-edit';
import receiptPrint from './articles/receipt-print';
import receivePayment from './articles/receive-payment';
import saleOrderApprove from './articles/sale-order-approve';
import saleOrderCancel from './articles/sale-order-cancel';
import saleOrderCreate from './articles/sale-order-create';
import saleOrderEdit from './articles/sale-order-edit';
import saleOrderReturn from './articles/sale-order-return';
import saleOrderStatus from './articles/sale-order-status';
import salesOverview from './articles/sales-overview';
import setupOrder from './articles/setup-order';
import shipOrder from './articles/ship-order';
import sizeCreate from './articles/size-create';
import stockView from './articles/stock-view';
import twoStepManage from './articles/two-step-manage';
import twoStepPasskey from './articles/two-step-passkey';
import twoStepSignIn from './articles/two-step-sign-in';
import unitCreate from './articles/unit-create';
import type { ManualArticle } from './types';

/** Every article, in reading order within its page. Loaded on demand through `useManual`. */
export const articles: ManualArticle[] = [
  salesOverview,
  setupOrder,
  twoStepSignIn,
  twoStepPasskey,
  twoStepManage,
  saleOrderCreate,
  saleOrderEdit,
  saleOrderApprove,
  saleOrderReturn,
  saleOrderCancel,
  customCancel,
  saleOrderStatus,
  readyGoods,
  receivePayment,
  receiptEdit,
  receiptPrint,
  jobOrderCreate,
  jobOrderFinish,
  jobOrderStatus,
  shipOrder,
  parcelReturned,
  decideCancellation,
  amountMismatch,
  dataRequestMember,
  dataRequestGuest,
  dataRequestReject,
  customApprove,
  customAfterProduction,
  productCreate,
  stockView,
  materialCreate,
  colorCreate,
  sizeCreate,
  categoryCreate,
  unitCreate,
  bankAccountCreate,
];
