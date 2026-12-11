import receivePayment from './articles/receive-payment';
import saleOrderCreate from './articles/sale-order-create';
import type { ManualArticle } from './types';

/** Every article, in reading order within its page. Loaded on demand through `useManual`. */
export const articles: ManualArticle[] = [saleOrderCreate, receivePayment];
