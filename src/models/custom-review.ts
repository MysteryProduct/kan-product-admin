import axiosInstance from '@/lib/axios';
import type { RecipeRefreshPreview, ReviewDetail, ReviewQueueResponse, ReviewStatus } from '@/types/custom-review';

// TASK-0210. The review requests carry only the revision looked at (and the
// reason for needs-changes): the reviewer comes from the session, and no file
// the employee opened in the browser is ever sent.
class CustomReviewModel {
  async list(params: { status?: ReviewStatus; q?: string; page?: number; limit?: number }, signal?: AbortSignal) {
    const response = await axiosInstance.get<ReviewQueueResponse>('/custom-request', {
      params: {
        ...(params.status && { status: params.status }),
        ...(params.q && { q: params.q }),
        page: params.page ?? 1,
        limit: params.limit ?? 100,
      },
      signal,
    });
    return response.data;
  }

  async detail(id: string, signal?: AbortSignal) {
    const response = await axiosInstance.get<ReviewDetail>(`/custom-request/${id}`, { signal });
    return response.data;
  }

  async received(id: string, revision: number) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/review/received`, { revision });
    return response.data;
  }

  async needsChanges(id: string, revision: number, reason: string) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/review/needs-changes`, {
      revision,
      reason,
    });
    return response.data;
  }

  /** `finishDate` (YYYY-MM-DD) is what the shop tells the customer (TASK-0459). */
  async approve(id: string, revision: number, finishDate: string) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/review/approve`, {
      revision,
      finish_date: finishDate,
    });
    return response.data;
  }

  /** TASK-0459: tells the customer another date; the first one still decides who was late. */
  async moveFinishDate(id: string, finishDate: string) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/finish-date`, {
      finish_date: finishDate,
    });
    return response.data;
  }

  /** TASK-0211: the signed-in employee is the one who makes the job. `targetDate` is YYYY-MM-DD (TASK-0219 D4). */
  async createJob(id: string, revision: number, employeeId: string, targetDate: string) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/job-order`, {
      revision,
      employee_id: employeeId,
      target_date: targetDate,
    });
    return response.data;
  }

  /** TASK-0390: the recipe on sale against the list the request reserves now. */
  async previewRecipe(id: string, signal?: AbortSignal) {
    const response = await axiosInstance.get<RecipeRefreshPreview>(`/custom-request/${id}/materials/refresh`, { signal });
    return response.data;
  }

  /** `templateRevision` is the one the dialog showed; a later publish is refused (409). */
  async refreshRecipe(id: string, revision: number, templateRevision: number) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/materials/refresh`, {
      revision,
      template_revision: templateRevision,
    });
    return response.data;
  }

  async cancelJob(id: string, reason: string) {
    const response = await axiosInstance.post<ReviewDetail>(`/custom-request/${id}/job-order/cancel`, { reason });
    return response.data;
  }
}

export default CustomReviewModel;
export const customReviewModel = new CustomReviewModel();
