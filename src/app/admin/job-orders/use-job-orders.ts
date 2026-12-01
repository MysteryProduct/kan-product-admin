import { useCallback, useEffect, useRef, useState } from 'react';
import JobOrderModel from '@/models/job-order';
import type { JobOrder } from '@/types/job-order';
import { loadErrorText } from '@/components/LoadErrorBanner';

/** At most this many jobs of a range are shown; the page says so when the range holds more (P7). */
export const JOB_LIMIT = 300;

export interface JobSnapshot {
	jobs: JobOrder[];
	/** The range holds more than JOB_LIMIT jobs. */
	truncated: boolean;
}

/**
 * The jobs whose target date falls in `range`, reloaded whenever the range or the sort changes, once
 * `enabled` (the view is known, so a remembered calendar does not load the board's range first). A
 * failed load keeps the jobs already on screen and reports "โหลดงานผลิตไม่สำเร็จ: …" until a load succeeds.
 */
export function useJobOrders(jobOrderModel: JobOrderModel, range: { start: string; end: string }, sortDirection: 'ASC' | 'DESC', enabled = true) {
	const [jobOrders, setJobOrders] = useState<JobOrder[]>([]);
	const [truncated, setTruncated] = useState(false);
	const [isLoading, setIsLoading] = useState(true);
	const [hasLoaded, setHasLoaded] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [loadedAt, setLoadedAt] = useState<Date | null>(null);
	const requestIdRef = useRef(0);

	// The list response's `total` does not survive JobOrderModel (its meta falls back to the page's length),
	// so one job past the limit is asked for: getting it back means the range holds more than the limit.
	const request = useCallback(async (): Promise<JobSnapshot> => {
		const response = await jobOrderModel.getJobOrders(1, JOB_LIMIT + 1, sortDirection, undefined, undefined, range.start || undefined, range.end || undefined);
		const data = response.data || [];
		return { jobs: data.slice(0, JOB_LIMIT), truncated: data.length > JOB_LIMIT };
	}, [jobOrderModel, range, sortDirection]);

	const apply = useCallback((snapshot: JobSnapshot) => {
		setJobOrders(snapshot.jobs);
		setTruncated(snapshot.truncated);
		setHasLoaded(true);
		setLoadError(null);
		setLoadedAt(new Date());
	}, []);

	const fetchJobOrders = useCallback(async () => {
		// Only the latest request may update the board, so a slow earlier response cannot overwrite a newer range.
		const requestId = ++requestIdRef.current;
		setIsLoading(true);
		try {
			const snapshot = await request();
			if (requestId !== requestIdRef.current) return;
			apply(snapshot);
		} catch (error) {
			if (requestId !== requestIdRef.current) return;
			console.error('Failed to fetch job orders:', error);
			setLoadError(loadErrorText('งานผลิต', error));
		} finally {
			if (requestId === requestIdRef.current) setIsLoading(false);
		}
	}, [request, apply]);

	/**
	 * The same range loaded quietly (P9): no loading bar and nothing on screen changes. Resolves to null
	 * when a newer load started meanwhile; rejects when the request fails.
	 */
	const fetchQuietly = useCallback(async (): Promise<JobSnapshot | null> => {
		const requestId = requestIdRef.current;
		const snapshot = await request();
		return requestId === requestIdRef.current ? snapshot : null;
	}, [request]);

	useEffect(() => {
		if (!enabled) return;
		// Started after the effect returns, so the loading flag is not set synchronously inside the effect;
		// the request id already ignores a response that a newer range has replaced.
		void Promise.resolve().then(fetchJobOrders);
	}, [fetchJobOrders, enabled]);

	return { jobOrders, setJobOrders, truncated, isLoading, hasLoaded, loadError, loadedAt, fetchJobOrders, fetchQuietly, apply };
}
