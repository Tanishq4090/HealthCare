import { supabase } from '../lib/supabase';

export const PAYSLIP_SENT_STATUS = 'Paid';

export function isSyntheticPayrollItem(item: { id?: string; _isSynthetic?: boolean }): boolean {
    return Boolean(item._isSynthetic || String(item.id || '').startsWith('synth-'));
}

export function isPayslipDispatchedStatus(status?: string | null): boolean {
    return status === PAYSLIP_SENT_STATUS || status === 'Paid' || status === 'Settled';
}

export interface PayrollBalanceBreakdown {
    totalGross: number;
    paidAmount: number;
    advanceAmount: number;
    totalPaid: number;
    remainingDue: number;
    isFullyPaid: boolean;
    isPartiallyPaid: boolean;
    displayStatus: 'Paid' | 'Partially Paid' | 'Pending Payment' | 'Sent';
}

export function computePayrollBalance(item: any): PayrollBalanceBreakdown {
    const totalGross = Number(item.total_amount != null ? item.total_amount : ((item.days_worked || 0) * (item.daily_rate || 0)));
    const advanceAmount = Number(item.advance_amount || 0);
    
    // If status is marked 'Paid' or 'Settled' and paid_amount wasn't explicitly recorded, assume totalGross was paid
    let paidAmount = Number(item.paid_amount || 0);
    if ((item.status === 'Paid' || item.status === 'Settled') && paidAmount === 0 && totalGross > 0) {
        paidAmount = Math.max(0, totalGross - advanceAmount);
    }
    
    const totalPaid = paidAmount + advanceAmount;
    const remainingDue = Math.max(0, totalGross - totalPaid);
    const isFullyPaid = remainingDue <= 0 && (totalPaid > 0 || item.status === 'Paid' || item.status === 'Settled');
    const isPartiallyPaid = !isFullyPaid && paidAmount > 0 && remainingDue > 0;

    let displayStatus: 'Paid' | 'Partially Paid' | 'Pending Payment' | 'Sent' = 'Pending Payment';
    if (isFullyPaid) {
        displayStatus = 'Paid';
    } else if (isPartiallyPaid) {
        displayStatus = 'Partially Paid';
    } else if (item.status === 'Sent') {
        displayStatus = 'Sent';
    }

    return {
        totalGross,
        paidAmount,
        advanceAmount,
        totalPaid,
        remainingDue,
        isFullyPaid,
        isPartiallyPaid,
        displayStatus,
    };
}

/** Toggle worker payment status between Paid, Partially Paid, and Pending Payment */
export async function toggleWorkerPaidStatus(
    item: any,
    currentStatus?: string
): Promise<{ newStatus: string; paidAmount: number; remainingDue: number }> {
    const balance = computePayrollBalance(item);
    const isCurrentlyPaid = balance.isFullyPaid;
    
    // If currently fully paid, toggle back to pending (0 paid)
    // If currently pending or partially paid, pay off the remaining balance!
    const newPaidAmount = isCurrentlyPaid ? 0 : Math.max(0, balance.totalGross - balance.advanceAmount);
    const newNetBalance = isCurrentlyPaid ? Math.max(0, balance.totalGross - balance.advanceAmount) : 0;
    const newStatus = isCurrentlyPaid ? 'Pending Payment' : 'Paid';

    const payload: any = {
        status: newStatus,
        paid_amount: newPaidAmount,
        net_balance: newNetBalance,
        paid_through_date: isCurrentlyPaid ? null : new Date().toISOString().split('T')[0],
        updated_at: new Date().toISOString(),
    };

    if (!isSyntheticPayrollItem(item) && item.id) {
        const { error } = await supabase.from('payroll').update(payload).eq('id', item.id);
        if (error) throw error;
        await cleanupCoveredPendingForWorker(item.worker_id, item.worker);
        return { newStatus, paidAmount: newPaidAmount, remainingDue: newNetBalance };
    }

    if (item.assignment_id) {
        const itemStart = (item.start_date || item.period_start || '').split('T')[0];
        let query = supabase
            .from('payroll')
            .select('id')
            .eq('assignment_id', item.assignment_id);

        if (itemStart) {
            query = query.eq('period_start', itemStart);
        }

        const { data: existingRows } = await query;
        const existing = existingRows && existingRows.length > 0 ? existingRows[0] : null;

        if (existing?.id) {
            const { error } = await supabase.from('payroll').update(payload).eq('id', existing.id);
            if (error) throw error;
            await cleanupCoveredPendingForWorker(item.worker_id, item.worker);
            return { newStatus, paidAmount: newPaidAmount, remainingDue: newNetBalance };
        }

        const { error } = await supabase
            .from('payroll')
            .insert({
                worker: item.worker,
                worker_id: item.worker_id ?? null,
                assignment_id: item.assignment_id,
                client_name: item.client_name || item.client || 'N/A',
                days_worked: item.days_worked ?? 0,
                advance_amount: item.advance_amount ?? 0,
                deposit_received: item.deposit_received ?? 0,
                period_start: item.start_date || item.period_start || null,
                period_end: item.end_date || item.period_end || null,
                service_month: item.month || item.service_month || null,
                daily_rate: item.daily_rate ?? 0,
                total_amount: item.total_amount ?? balance.totalGross,
                net_balance: newNetBalance,
                paid_amount: newPaidAmount,
                paid_through_date: isCurrentlyPaid ? null : new Date().toISOString().split('T')[0],
                payslip_type: 'worker',
                payroll_type: 'payslip',
                status: newStatus,
            });

        if (error) throw error;
        await cleanupCoveredPendingForWorker(item.worker_id, item.worker);
        return { newStatus, paidAmount: newPaidAmount, remainingDue: newNetBalance };
    }

    return { newStatus, paidAmount: newPaidAmount, remainingDue: newNetBalance };
}

/** Persist WhatsApp payslip dispatch — automatically marks status as Paid and records payment. */
export async function markPayslipDispatched(
    item: Record<string, any>,
    totals: {
        netBalance: number;
        totalEarning: number;
        dailyRate?: number;
        workerPhone?: string;
    },
): Promise<string | null> {
    const advance = Number(item.advance_amount || 0);
    const paidAmount = Math.max(0, totals.totalEarning - advance);
    const payload = {
        status: 'Paid',
        paid_amount: paidAmount,
        net_balance: 0,
        paid_through_date: new Date().toISOString().split('T')[0],
        total_amount: totals.totalEarning,
        daily_rate: totals.dailyRate ?? item.daily_rate ?? 0,
        worker_phone: totals.workerPhone ?? item.worker_phone ?? null,
        payroll_type: item.payroll_type || 'payslip',
        payslip_type: 'worker',
        updated_at: new Date().toISOString(),
    };

    const applyUpdate = async (id: string) => {
        const { error } = await supabase.from('payroll').update(payload).eq('id', id);
        if (error) throw error;
        await cleanupCoveredPendingForWorker(item.worker_id, item.worker);
        return id;
    };

    if (!isSyntheticPayrollItem(item) && item.id) {
        return applyUpdate(item.id);
    }

    if (item.assignment_id) {
        const itemStart = (item.start_date || item.period_start || '').split('T')[0];
        let query = supabase
            .from('payroll')
            .select('id')
            .eq('assignment_id', item.assignment_id);

        if (itemStart) {
            query = query.eq('period_start', itemStart);
        }

        const { data: existingRows } = await query;
        const existing = existingRows && existingRows.length > 0 ? existingRows[0] : null;

        if (existing?.id) {
            return applyUpdate(existing.id);
        }

        const { data: inserted, error } = await supabase
            .from('payroll')
            .insert({
                worker: item.worker,
                worker_id: item.worker_id ?? null,
                assignment_id: item.assignment_id,
                client_name: item.client_name || item.client || 'N/A',
                days_worked: item.days_worked ?? 0,
                advance_amount: item.advance_amount ?? 0,
                deposit_received: item.deposit_received ?? 0,
                period_start: item.start_date || item.period_start || null,
                period_end: item.end_date || item.period_end || null,
                service_month: item.month || item.service_month || null,
                ...payload,
            })
            .select('id')
            .single();

        if (error) throw error;
        await cleanupCoveredPendingForWorker(item.worker_id, item.worker);
        return inserted?.id ?? null;
    }

    const clientName = item.client_name || item.client || 'N/A';
    const { data: byWorker } = await supabase
        .from('payroll')
        .select('id')
        .eq('worker', item.worker)
        .eq('client_name', clientName)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

    if (byWorker?.id) {
        return applyUpdate(byWorker.id);
    }

    const { data: inserted, error } = await supabase
        .from('payroll')
        .insert({
            worker: item.worker,
            worker_id: item.worker_id ?? null,
            client_name: clientName,
            days_worked: item.days_worked ?? 0,
            advance_amount: item.advance_amount ?? 0,
            deposit_received: item.deposit_received ?? 0,
            period_start: item.period_start || null,
            period_end: item.period_end || null,
            service_month: item.month || item.service_month || null,
            ...payload,
        })
        .select('id')
        .single();

    if (error) throw error;
    await cleanupCoveredPendingForWorker(item.worker_id, item.worker);
    return inserted?.id ?? null;
}

export interface DateInterval {
    start: string;
    end: string;
}

export interface TrimmedPendingPayroll {
    row: any;
    newStart: string;
    newEnd: string;
}

const INVALID_CLIENT_NAMES = new Set(['', 'n/a', 'unassigned', 'internal / general operations']);

/** Extract YYYY-MM-DD from an ISO or date string. */
export function normalizePayrollDate(val?: string | null): string {
    if (!val) return '';
    return String(val).split('T')[0].trim();
}

/** Add calendar days to a YYYY-MM-DD date string without timezone drift. */
export function addDaysToISODate(isoDate: string, days: number): string {
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return isoDate;
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whether a payroll row represents a settled/paid record rather than pending pay. */
export function isSettledPayrollRecord(row: any): boolean {
    if (!row) return false;
    if (row.status === 'Paid' || row.status === 'Settled') return true;
    const isExplicitPending =
        row.status === 'Pending Payment' ||
        row.status === 'Pending' ||
        row.status === 'Partially Paid' ||
        row.status === 'Sent';
    return Boolean(row.paid_through_date) && !isExplicitPending;
}

/** Check whether two payroll rows belong to the same worker and assignment/client scope. */
export function doPayrollRowsShareScope(a: any, b: any): boolean {
    if (!a || !b) return false;
    const aWorkerId = a.worker_id || null;
    const bWorkerId = b.worker_id || null;
    if (aWorkerId && bWorkerId) {
        if (aWorkerId !== bWorkerId) return false;
    } else {
        const aWorker = (a.worker || '').trim().toLowerCase();
        const bWorker = (b.worker || '').trim().toLowerCase();
        if (!aWorker || !bWorker || aWorker !== bWorker) return false;
    }

    if (a.assignment_id && b.assignment_id && a.assignment_id === b.assignment_id) {
        return true;
    }

    const aClient = (a.client_name || a.client || '').trim().toLowerCase();
    const bClient = (b.client_name || b.client || '').trim().toLowerCase();
    return !INVALID_CLIENT_NAMES.has(aClient) && !INVALID_CLIENT_NAMES.has(bClient) && aClient === bClient;
}

/** Sort and merge overlapping or contiguous (end + 1 day == next.start) date intervals. */
export function mergeDateIntervals(intervals: DateInterval[]): DateInterval[] {
    const valid = intervals
        .filter(iv => iv.start && iv.end && iv.start <= iv.end)
        .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end.localeCompare(b.end)));

    const merged: DateInterval[] = [];
    for (const iv of valid) {
        if (merged.length === 0) {
            merged.push({ ...iv });
            continue;
        }
        const last = merged[merged.length - 1];
        if (iv.start <= addDaysToISODate(last.end, 1)) {
            if (iv.end > last.end) last.end = iv.end;
        } else {
            merged.push({ ...iv });
        }
    }
    return merged;
}

/** Merged settled/paid intervals matching a target payroll row or scope object. */
export function getMergedPaidIntervalsForScope(scopeTarget: any, allRows: any[]): DateInterval[] {
    const matchingPaid = (allRows || []).filter(
        r => isSettledPayrollRecord(r) && doPayrollRowsShareScope(scopeTarget, r),
    );
    return mergeDateIntervals(
        matchingPaid.map(r => ({
            start: normalizePayrollDate(r.period_start),
            end: normalizePayrollDate(r.paid_through_date || r.period_end),
        })),
    );
}

/**
 * Identify pending payroll rows that are completely covered by paid slices (for removal)
 * or partially overlapped on their start/end edges (for trimming to remaining unpaid dates).
 */
export function reconcilePendingAgainstPaidSlices(rows: any[]): {
    coveredPendingIds: string[];
    trimmedPending: TrimmedPendingPayroll[];
} {
    const settledRows = (rows || []).filter(r => isSettledPayrollRecord(r));
    const pendingRows = (rows || []).filter(r => !isSettledPayrollRecord(r) && r?.id);

    const coveredPendingIds: string[] = [];
    const trimmedPending: TrimmedPendingPayroll[] = [];

    for (const p of pendingRows) {
        const pStart = normalizePayrollDate(p.period_start);
        const pEnd = normalizePayrollDate(p.period_end);
        if (!pStart || !pEnd || pStart > pEnd) continue;

        const paidIntervals = getMergedPaidIntervalsForScope(p, settledRows);
        if (paidIntervals.length === 0) continue;

        if (paidIntervals.some(iv => iv.start <= pStart && iv.end >= pEnd)) {
            coveredPendingIds.push(p.id);
            continue;
        }

        let remStart = pStart;
        let remEnd = pEnd;

        for (const iv of paidIntervals) {
            if (iv.start <= remStart && iv.end >= remStart) {
                remStart = addDaysToISODate(iv.end, 1);
            }
        }
        for (let i = paidIntervals.length - 1; i >= 0; i--) {
            const iv = paidIntervals[i];
            if (iv.start <= remEnd && iv.end >= remEnd) {
                remEnd = addDaysToISODate(iv.start, -1);
            }
        }

        if (remStart > remEnd) {
            coveredPendingIds.push(p.id);
        } else if (remStart !== pStart || remEnd !== pEnd) {
            trimmedPending.push({ row: p, newStart: remStart, newEnd: remEnd });
        }
    }

    return { coveredPendingIds, trimmedPending };
}

/**
 * Fetch all attendance rows without Supabase's 1,000-row default truncation.
 */
export async function fetchAllAttendanceLogs(
    columns = 'worker_id, status, hours_worked, is_half_day, is_absent, duty_date, assignment_id',
): Promise<any[]> {
    const PAGE_SIZE = 1000;
    const allRows: any[] = [];
    let from = 0;

    while (true) {
        const { data, error } = await supabase
            .from('attendance')
            .select(columns)
            .order('duty_date', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

        if (error) {
            console.warn('Error fetching paginated attendance:', error);
            break;
        }
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }

    return allRows;
}

/** Deduplicate logs by duty_date and compute total worked days (1.0 present, 0.5 half, 0 absent). */
export function countWorkedDaysFromAttendance(logs: any[]): number {
    const byDate = new Map<string, any>();
    for (const log of logs || []) {
        const dateKey = normalizePayrollDate(log?.duty_date);
        if (dateKey && !byDate.has(dateKey)) {
            byDate.set(dateKey, log);
        }
    }

    let total = 0;
    for (const r of byDate.values()) {
        const isHalf = Boolean(r?.is_half_day || r?.status === 'Half Day' || r?.status === 'half_day');
        const isAbs = Boolean(r?.is_absent || r?.status === 'Absent' || r?.status === 'absent');
        if (isHalf) total += 0.5;
        else if (!isAbs) total += 1;
    }
    return total;
}

function formatSliceLabel(startISO: string, endISO: string): string {
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fmt = (iso: string, withYear: boolean) => {
        const [y, m, d] = iso.split('-').map(Number);
        if (!y || !m || !d) return iso;
        const mon = MONTHS[m - 1] || '';
        return withYear ? `${String(d).padStart(2, '0')} ${mon} ${y}` : `${String(d).padStart(2, '0')} ${mon}`;
    };
    return `${fmt(startISO, false)} – ${fmt(endISO, true)}`;
}

/**
 * Resolve assignment IDs belonging to the same worker + client scope as a payroll row,
 * preventing attendance logs from a different client assignment leaking in.
 */
function resolveClientScopedAssignmentIds(row: any, assignments?: any[]): Set<string> {
    const ids = new Set<string>();
    if (row.assignment_id) ids.add(row.assignment_id);
    if (!assignments || assignments.length === 0) return ids;

    const rowClient = (row.client_name || row.client || '').trim().toLowerCase();
    for (const a of assignments) {
        if (row.worker_id && a.employee_id !== row.worker_id) continue;
        const aClient = (a.clients?.client_name || a.clients?.name || '').trim().toLowerCase();
        if (rowClient && aClient && rowClient === aClient) {
            ids.add(a.id);
        }
    }
    return ids;
}

/**
 * Reconcile pending payroll rows against paid slices in Supabase:
 * deletes fully covered pending rows (and zero-balance leftovers alongside paid slices)
 * and trims/recalculates partially covered ones.
 */
export async function syncCoveredPendingPayrolls(
    rows: any[],
    opts?: {
        attendanceLogs?: any[];
        assignments?: any[];
        fallbackDailyRate?: number;
    },
): Promise<{
    rows: any[];
    deletedIds: string[];
    trimmedIds: string[];
}> {
    const { coveredPendingIds, trimmedPending } = reconcilePendingAgainstPaidSlices(rows);

    // Also clean up any unsettled 0-day / ₹0 pending row that already sits alongside paid slices
    // (for example after a worker moved to another client with no payable days left here).
    const trimmedIdSet = new Set(trimmedPending.map(t => t.row.id));
    for (const r of rows || []) {
        if (!r?.id || isSettledPayrollRecord(r) || coveredPendingIds.includes(r.id) || trimmedIdSet.has(r.id)) {
            continue;
        }
        const paidIntervals = getMergedPaidIntervalsForScope(r, rows);
        const days = Number(r.days_worked ?? r.days_counted ?? 0);
        const total = Number(r.total_amount ?? 0);
        const net = Number(r.net_balance ?? total);
        if (paidIntervals.length > 0 && days <= 0 && total <= 0 && net <= 0) {
            coveredPendingIds.push(r.id);
        }
    }

    if (coveredPendingIds.length > 0) {
        const { error } = await supabase.from('payroll').delete().in('id', coveredPendingIds);
        if (error) {
            console.warn('Failed to delete covered pending payroll rows:', error);
        }
    }

    const updatedById = new Map<string, any>();
    const zeroRemainingIds: string[] = [];
    for (const { row, newStart, newEnd } of trimmedPending) {
        let rangeLogs: any[] = [];
        const scopedAsgnIds = resolveClientScopedAssignmentIds(row, opts?.assignments);

        if (opts?.attendanceLogs) {
            const workerRangeLogs = opts.attendanceLogs.filter(s => {
                if (row.worker_id && s.worker_id !== row.worker_id) return false;
                const d = normalizePayrollDate(s.duty_date);
                return d >= newStart && d <= newEnd;
            });
            const asgnMatched = scopedAsgnIds.size > 0
                ? workerRangeLogs.filter(s => !s.assignment_id || scopedAsgnIds.has(s.assignment_id))
                : workerRangeLogs;
            rangeLogs = (asgnMatched.length > 0 || (opts?.assignments && opts.assignments.length > 0))
                ? asgnMatched
                : workerRangeLogs;
        } else if (row.worker_id) {
            const baseQ = () =>
                supabase
                    .from('attendance')
                    .select('duty_date, status, is_half_day, is_absent, assignment_id')
                    .eq('worker_id', row.worker_id)
                    .gte('duty_date', newStart)
                    .lte('duty_date', newEnd);

            if (scopedAsgnIds.size > 0) {
                const res = await baseQ().in('assignment_id', Array.from(scopedAsgnIds));
                if (!res.error && res.data && res.data.length > 0) {
                    rangeLogs = res.data;
                } else {
                    const fallback = await baseQ();
                    rangeLogs = fallback.data || [];
                }
            } else {
                const res = await baseQ();
                rangeLogs = res.data || [];
            }
        }

        const daysWorked = countWorkedDaysFromAttendance(rangeLogs);
        const dailyRate = Number(row.daily_rate || opts?.fallbackDailyRate || 0);
        const totalAmount = daysWorked * dailyRate;
        const paidAmount = Number(row.paid_amount || 0);
        const advanceAmount = Number(row.advance_amount || 0);
        const netBalance = Math.max(0, totalAmount - paidAmount - advanceAmount);

        if (daysWorked === 0 || netBalance <= 0) {
            const { error } = await supabase.from('payroll').delete().eq('id', row.id);
            if (!error) {
                zeroRemainingIds.push(row.id);
            } else {
                console.warn('Failed to delete zero-balance trimmed pending row:', error);
            }
            continue;
        }

        const serviceMonth = formatSliceLabel(newStart, newEnd);

        const patch = {
            period_start: newStart,
            period_end: newEnd,
            days_worked: daysWorked,
            days_counted: daysWorked,
            total_amount: totalAmount,
            net_balance: netBalance,
            service_month: serviceMonth,
            updated_at: new Date().toISOString(),
        };

        const { error } = await supabase.from('payroll').update(patch).eq('id', row.id);
        if (error) {
            console.warn('Failed to trim overlapping pending payroll row:', error);
        } else {
            updatedById.set(row.id, { ...row, ...patch });
        }
    }

    const allDeletedIds = [...coveredPendingIds, ...zeroRemainingIds];
    const deletedSet = new Set(allDeletedIds);
    const cleanedRows = (rows || [])
        .filter(r => !deletedSet.has(r.id))
        .map(r => updatedById.get(r.id) || r);

    return {
        rows: cleanedRows,
        deletedIds: allDeletedIds,
        trimmedIds: Array.from(updatedById.keys()),
    };
}

async function cleanupCoveredPendingForWorker(workerId?: string | null, workerName?: string | null) {
    if (!workerId && !workerName) return;
    const query = supabase.from('payroll').select('*');
    const { data, error } = workerId
        ? await query.eq('worker_id', workerId)
        : await query.eq('worker', workerName);
    if (error || !data || data.length === 0) return;
    await syncCoveredPendingPayrolls(data);
}
