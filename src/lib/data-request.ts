import type { BadgeTone } from '@/components/StatusBadge';
import { addDays } from '@/lib/date-field';
import { formatThaiDate, formatThaiDateTime, todayLocalIso } from '@/lib/date-format';
import { DATA_REQUEST_OUTCOME_TONE, DATA_REQUEST_STATUS_TONE } from '@/lib/status-tones';
import type {
  DataRequest,
  DataRequestFilters,
  DataRequestKind,
  DataRequestOutcome,
  DataRequestStatus,
  DataRequestStep,
  DataRequestSubject,
} from '@/types/data-request';

export const DATA_REQUEST_STATUS_LABELS: Record<Exclude<DataRequestStatus, 'closed'>, string> = {
  new: 'ใหม่',
  waiting_customer: 'รอลูกค้ากดลิงก์',
  verified: 'ยืนยันตัวตนแล้ว',
};

export const DATA_REQUEST_OUTCOME_LABELS: Record<DataRequestOutcome, string> = {
  account_deleted: 'ลบบัญชีแล้ว',
  copy_given: 'ให้สำเนาแล้ว',
  order_data_retained: 'แจ้งผลแล้ว',
  rejected: 'ปฏิเสธ',
};

export const DATA_REQUEST_KIND_LABELS: Record<DataRequestKind, string> = {
  deletion: 'ลบข้อมูล',
  copy: 'สำเนาข้อมูล',
};

/** `guest` is every request about an order: a Guest's, or of someone who deleted the account. */
export const DATA_REQUEST_SUBJECT_LABELS: Record<DataRequestSubject, string> = {
  member: 'สมาชิก',
  guest: 'Guest / ลบบัญชีแล้ว',
};

/** A member has an account to delete; the others have only an order. */
export function dataRequestKindLabel(request: Pick<DataRequest, 'kind' | 'member'>): string {
  return request.kind === 'deletion' && request.member ? 'ลบบัญชี' : DATA_REQUEST_KIND_LABELS[request.kind];
}

/** What staff know the request by: the account's email or the order's code. */
export function dataRequestName(request: Pick<DataRequest, 'member' | 'order'>): string {
  if (request.member) return request.member.email ?? 'บัญชีที่ลบแล้ว';
  return request.order?.saleOrderCode ?? request.order?.customRequestCode ?? 'คำสั่งซื้อที่ไม่มีในระบบแล้ว';
}

export function dataRequestBadge(request: Pick<DataRequest, 'status' | 'closed'>): {
  label: string;
  tone: BadgeTone;
  live: boolean;
} {
  if (request.status !== 'closed') {
    return {
      label: DATA_REQUEST_STATUS_LABELS[request.status],
      tone: DATA_REQUEST_STATUS_TONE[request.status],
      live: request.status === 'new',
    };
  }
  const outcome = request.closed?.outcome ?? 'rejected';
  return { label: DATA_REQUEST_OUTCOME_LABELS[outcome], tone: DATA_REQUEST_OUTCOME_TONE[outcome], live: false };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayStart = (moment: number | string) => new Date(moment).setHours(0, 0, 0, 0);

/** From this many days left, the list marks the request as near its last day (TASK-0453 D3). */
const NEAR_DUE_DAYS = 7;

/** How long is left to answer, in calendar days; `tone` is absent while there is time. */
export function dueLabel(
  request: Pick<DataRequest, 'dueAt' | 'overdue'>,
  now: number,
): { text: string; tone?: 'danger' | 'warning' } {
  const days = Math.round((dayStart(request.dueAt) - dayStart(now)) / DAY_MS);
  if (request.overdue || days < 0) {
    return { text: days < 0 ? `เกินกำหนด ${-days} วัน` : 'เกินกำหนดแล้ว', tone: 'danger' };
  }
  if (days === 0) return { text: 'ครบกำหนดวันนี้', tone: 'warning' };
  return { text: `เหลือ ${days} วัน`, tone: days <= NEAR_DUE_DAYS ? 'warning' : undefined };
}

/** The query of one page of the list; the view and the status share the API's one `status`. */
export function dataRequestListParams(
  filters: DataRequestFilters,
  page: number,
  limit: number,
): Record<string, string | number> {
  const params: Record<string, string | number> = { page, limit };
  if (filters.view === 'closed') params.status = 'closed';
  else params.status = filters.status || 'open';
  if (filters.view === 'overdue') params.overdue = 'true';
  if (filters.kind) params.kind = filters.kind;
  if (filters.subject) params.subject = filters.subject;
  return params;
}

/** The API takes a request made at most 365 days ago, counted to the minute. */
export const earliestReceivedDate = () => addDays(todayLocalIso(), -364);

/** The start of the chosen day in Thailand; nothing for today, which the API reads as now. */
export const receivedAtOf = (date: string): string | undefined =>
  date === todayLocalIso() ? undefined : `${date}T00:00:00+07:00`;

/** Why a request is refused (TASK-0453 D7, approved by the owner); the last one needs its own words. */
export const REJECT_REASONS = ['ยืนยันตัวตนไม่ได้', 'ติดต่อลูกค้าไม่ได้', 'ลูกค้ายังมีรายการค้าง', 'ลูกค้าขอยกเลิกคำขอ', 'อื่นๆ'] as const;
export const OTHER_REASON = 'อื่นๆ';

export function rejectReasonText(reason: string, detail: string): string {
  const text = detail.trim();
  if (reason === OTHER_REASON) return text;
  return text ? `${reason}: ${text}` : reason;
}

export type DataRequestStepState = 'done' | 'now' | 'idle' | 'refused';

const doneBy = (step: DataRequestStep) =>
  [formatThaiDateTime(step.at), step.by?.name].filter((note): note is string => Boolean(note));

/** Taken, proved, answered: the steps of a request with when and by whom; a closed one shows only those done. */
export function dataRequestSteps(
  request: DataRequest,
): { state: DataRequestStepState; label: string; notes: string[] }[] {
  const { member, kind, closed, linkResent, dataShown, firstStepDueAt } = request;
  const proof = member ? request.linkSent : request.callback;
  const proofLabel = member ? 'ส่งลิงก์' : 'โทรยืนยันตัวตน';
  const taken = { state: 'done' as const, label: 'รับคำขอ', notes: doneBy(request.created) };
  const proved = proof && {
    state: 'done' as const,
    label: proofLabel,
    notes: [...doneBy(proof), ...(linkResent ? [`ส่งล่าสุด ${formatThaiDateTime(linkResent.at)}`] : [])],
  };

  if (closed) {
    const refused = closed.outcome === 'rejected';
    const downloaded = member && closed.outcome === 'copy_given';
    return [
      taken,
      ...(proved ? [proved] : []),
      {
        state: refused ? 'refused' : 'done',
        label: downloaded ? 'ลูกค้าดาวน์โหลดแล้ว' : DATA_REQUEST_OUTCOME_LABELS[closed.outcome],
        notes: doneBy(closed),
      },
    ];
  }

  const answer = member ? { deletion: 'ลูกค้ากดลิงก์', copy: 'ลูกค้าดาวน์โหลด' } : { deletion: 'แจ้งผล', copy: 'แจ้งข้อมูล' };
  const shown = dataShown ? doneBy(dataShown) : [];
  return [
    taken,
    proved ?? {
      state: 'now',
      label: proofLabel,
      notes: [`${member ? 'ควรส่ง' : 'ควรโทร'}ภายใน ${formatThaiDate(firstStepDueAt)}`],
    },
    {
      state: proved ? 'now' : 'idle',
      label: answer[kind],
      notes: shown.map((note, index) => (index === 0 ? `เปิดข้อมูล ${note}` : note)),
    },
  ];
}
