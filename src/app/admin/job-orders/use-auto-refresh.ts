import { useCallback, useEffect, useRef, useState } from 'react';
import type { JobOrder } from '@/types/job-order';
import { diffJobs, refreshLabel, type JobsDiff } from './job-helpers';
import type { JobSnapshot } from './use-job-orders';

export const REFRESH_INTERVAL_MS = 30_000;

interface PendingRefresh {
	/** The jobs on screen it was compared with; once those change it no longer applies. */
	base: JobOrder[];
	snapshot: JobSnapshot;
	diff: JobsDiff;
	label: string;
}

/**
 * P9: every 30 seconds while the tab is visible, the range is loaded again quietly, one request at a
 * time, and never while a save is pending or a form or completion block is open (`blocked`). The
 * screen changes only when "มีงานใหม่ N งาน · แสดง" is pressed. A failed check says
 * "อัปเดตไม่สำเร็จ HH:MM" and the next one tries again. Pausing stops the requests (WCAG 2.2.2).
 */
export function useAutoRefresh({ active, blocked, jobs, loadedAt, fetchQuietly, apply }: {
	/** The first load has finished. */
	active: boolean;
	blocked: boolean;
	jobs: JobOrder[];
	loadedAt: Date | null;
	fetchQuietly: () => Promise<JobSnapshot | null>;
	apply: (snapshot: JobSnapshot) => void;
}) {
	const [paused, setPaused] = useState(false);
	const [pending, setPending] = useState<PendingRefresh | null>(null);
	const [checked, setChecked] = useState<{ at: Date; failed: boolean } | null>(null);
	const inFlight = useRef(false);
	const latest = useRef({ blocked, jobs, fetchQuietly });

	useEffect(() => {
		latest.current = { blocked, jobs, fetchQuietly };
	});

	useEffect(() => {
		if (!active || paused) return;
		const tick = async () => {
			if (document.visibilityState !== 'visible' || latest.current.blocked || inFlight.current) return;
			inFlight.current = true;
			const base = latest.current.jobs;
			try {
				const snapshot = await latest.current.fetchQuietly();
				if (!snapshot) return;
				setChecked({ at: new Date(), failed: false });
				const diff = diffJobs(base, snapshot.jobs);
				const label = refreshLabel(diff);
				setPending(label ? { base, snapshot, diff, label } : null);
			} catch (error) {
				console.error('Quiet refresh of job orders failed:', error);
				setChecked({ at: new Date(), failed: true });
			} finally {
				inFlight.current = false;
			}
		};
		const timer = window.setInterval(() => void tick(), REFRESH_INTERVAL_MS);
		return () => window.clearInterval(timer);
	}, [active, paused]);

	// A local save or a full load changes the jobs on screen; a check made against older jobs is dropped.
	const current = pending && pending.base === jobs ? pending : null;

	const show = useCallback(() => {
		if (!current) return;
		apply(current.snapshot);
		setPending(null);
	}, [apply, current]);

	// The newer of the last full load and the last quiet check.
	const status = checked && (!loadedAt || checked.at >= loadedAt) ? checked : loadedAt ? { at: loadedAt, failed: false } : null;

	return { paused, setPaused, pending: current, show, status };
}
