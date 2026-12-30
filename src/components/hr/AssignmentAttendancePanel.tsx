import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CheckCircle2, XCircle, Clock, ChevronDown, ChevronUp, Loader2, Users, ChevronLeft, ChevronRight, AlertTriangle, UserMinus, Lock, Coffee, QrCode, MapPin } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toast } from 'sonner';
import { format, eachDayOfInterval, parseISO, isAfter, isToday, isBefore, startOfDay } from 'date-fns';

interface BreakInterval {
  start: string;
  end?: string | null;
}

function parseAttendanceBreaks(notes?: string | null): { breaks: BreakInterval[]; totalBreakMinutes: number } {
  if (!notes) return { breaks: [], totalBreakMinutes: 0 };
  try {
    const parsed = JSON.parse(notes);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.breaks)) {
      const breaks = parsed.breaks.filter((b: any) => b && typeof b.start === 'string') as BreakInterval[];
      let totalMs = 0;
      const nowMs = Date.now();
      for (const b of breaks) {
        const s = new Date(b.start).getTime();
        const e = b.end ? new Date(b.end).getTime() : nowMs;
        if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
          totalMs += e - s;
        }
      }
      return { breaks, totalBreakMinutes: Math.max(0, Math.round(totalMs / 60000)) };
    }
  } catch {
    // plain text note
  }
  return { breaks: [], totalBreakMinutes: 0 };
}

function formatBreakTimeIst(iso?: string | null): string {
  if (!iso) return 'Ongoing';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

interface AttendanceDay {
  date: string;
  status: 'Present' | 'Absent' | 'Half Day' | 'Blocked' | null;
  attendanceId: string | null;
  isHalfDay: boolean;
  isBlocked?: boolean;
  blockedReason?: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  hoursWorked?: number | null;
  checkInMethod?: string | null;
  distanceMeters?: number | null;
  checkInSelfieUrl?: string | null;
  checkOutSelfieUrl?: string | null;
  breaks?: BreakInterval[];
  totalBreakMinutes?: number;
  rawStatus?: string | null;
}

interface AssignmentAttendancePanelProps {
  assignment: {
    id: string;
    employee_id: string;
    start_date?: string | null;
    assigned_at?: string;
    end_date: string | null;
    service_type?: string | null;
    employees: { full_name: string; job_title: string } | null;
    clients: { client_name: string; id?: string } | null;
    client_id?: string;
    service_name?: string | null;
    notes?: string | null;
  };
  onSummaryChange?: (summary: { daysPresent: number; daysAbsent: number; daysHalf: number }) => void;
  onAssignmentCompleted?: (assignment: any) => void;
  onAttendanceMarked?: () => void;
}

export default function AssignmentAttendancePanel({ assignment, onSummaryChange, onAssignmentCompleted, onAttendanceMarked }: AssignmentAttendancePanelProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(`hr_att_expanded_${assignment.id}`) === 'true';
    } catch {
      return false;
    }
  });

  const toggleExpanded = () => {
    setIsExpanded(prev => {
      const next = !prev;
      try {
        if (next) {
          sessionStorage.setItem(`hr_att_expanded_${assignment.id}`, 'true');
          const clientId = assignment.client_id || (assignment.clients as any)?.id || assignment.clients?.client_name;
          if (clientId) {
            sessionStorage.setItem('hr_last_attendance_client', String(clientId));
          }
        } else {
          sessionStorage.removeItem(`hr_att_expanded_${assignment.id}`);
        }
      } catch (e) {
        console.warn('sessionStorage error', e);
      }
      return next;
    });
  };

  const [days, setDays] = useState<AttendanceDay[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [markingDate, setMarkingDate] = useState<string | null>(null);
  const [isBulkMarking, setIsBulkMarking] = useState(false);
  const [showCompletionPopup, setShowCompletionPopup] = useState(false);
  const [isReleasing, setIsReleasing] = useState(false);

  const today = startOfDay(new Date());

    const { startDate, endDate, allDays, isAssignmentOver, isOpenEnded } = useMemo(() => {
        const fallbackStart = assignment.start_date || assignment.assigned_at;
        const startDate = fallbackStart ? parseISO(fallbackStart) : new Date();

        // No end_date → open-ended. Fixed end_date → bounded assignment.
        const openEnded = !assignment.end_date;

        let endDate: Date;
        if (assignment.end_date) {
            endDate = parseISO(assignment.end_date);
        } else {
            const now = new Date();
            // open-ended: attendance window grows daily up to today, or includes at least up to startDate if future
            endDate = isAfter(startDate, now) ? startDate : now;
        }

        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(0, 0, 0, 0);

        let allDays: Date[] = [];
        if (!isAfter(startDate, endDate)) {
            allDays = eachDayOfInterval({ start: startDate, end: endDate });
        }

        const isAssignmentOver = assignment.end_date
            ? isBefore(endDate, startOfDay(new Date()))
            : false;

        return { startDate, endDate, allDays, isAssignmentOver, isOpenEnded: openEnded };
    }, [assignment.start_date, assignment.assigned_at, assignment.end_date, assignment.service_type]);

  const pastDays = useMemo(() => {
    return allDays.filter(d => !isAfter(d, today));
  }, [allDays, today]);

  const pageSize = 6;
  const totalPages = Math.ceil(allDays.length / pageSize);

  const initialPage = useMemo(() => {
    if (allDays.length <= pageSize) return 0;
    const todayIndex = allDays.findIndex(d => isToday(d));
    if (todayIndex !== -1) return Math.floor(todayIndex / pageSize);
    if (allDays[0] && isAfter(today, allDays[0])) return totalPages - 1;
    return 0;
  }, [allDays, totalPages, today]);

  const [currentPage, setCurrentPage] = useState(initialPage);
  useEffect(() => { setCurrentPage(initialPage); }, [initialPage]);

  const visibleDays = useMemo(() => {
    const startIdx = currentPage * pageSize;
    return allDays.slice(startIdx, startIdx + pageSize);
  }, [allDays, currentPage]);

  const onSummaryChangeRef = useRef(onSummaryChange);
  useEffect(() => { onSummaryChangeRef.current = onSummaryChange; }, [onSummaryChange]);

  const daysPresent = days.filter(d => d.status === 'Present' && !d.isBlocked).length;
  const daysHalf = days.filter(d => d.status === 'Half Day' && !d.isBlocked).length;
  const daysAbsent = days.filter(d => d.status === 'Absent' && !d.isBlocked).length;
  const effectiveDays = daysPresent + daysHalf * 0.5;

  const markableAllDays = useMemo(() => {
    return allDays.filter(d => {
      const ds = format(d, 'yyyy-MM-dd');
      return !days.find(x => x.date === ds)?.isBlocked;
    });
  }, [allDays, days]);

  const blockedDaysCount = useMemo(() => {
    return days.filter(d => d.isBlocked).length;
  }, [days]);

  const fetchAttendance = useCallback(async () => {
    setIsLoading(true);
    try {
      // 1. Fetch past assignments for this worker (completed/relieved/ended)
      const { data: pastAssignments } = await supabase
        .from('worker_assignments')
        .select('id, start_date, end_date')
        .eq('employee_id', assignment.employee_id)
        .neq('id', assignment.id)
        .in('assignment_status', ['completed', 'relieved', 'ended']);

      const pastAssignmentIds = new Set((pastAssignments || []).map((p: any) => p.id));

      // 2. Fetch past final payroll records for this worker
      const { data: pastPayrolls } = await supabase
        .from('payroll')
        .select('period_end, period_start')
        .eq('worker_id', assignment.employee_id)
        .eq('type', 'final');

      // 3. Fetch attendance records for this worker in the interval
      const { data, error } = await supabase
        .from('attendance')
        .select('id, duty_date, status, is_half_day, assignment_id, check_in_time, check_out_time, hours_worked, check_in_method, distance_meters, check_in_selfie_url, check_out_selfie_url, notes')
        .eq('worker_id', assignment.employee_id)
        .gte('duty_date', format(startDate, 'yyyy-MM-dd'))
        .lte('duty_date', format(endDate, 'yyyy-MM-dd'));

      if (error) throw error;

      const currentAssignmentAttMap: Record<string, any> = {};
      const priorAssignmentAttMap: Record<string, any> = {};

      (data || []).forEach((r: any) => {
        if (r.assignment_id === assignment.id) {
          currentAssignmentAttMap[r.duty_date] = r;
        } else if (r.assignment_id && r.assignment_id !== assignment.id) {
          priorAssignmentAttMap[r.duty_date] = r;
        } else if (pastAssignmentIds.has(r.assignment_id)) {
          priorAssignmentAttMap[r.duty_date] = r;
        } else {
          // If assignment_id is null, check if date falls in past assignments
          const fallsInPast = (pastAssignments || []).some((p: any) => {
            const pStart = p.start_date ? p.start_date.split('T')[0] : null;
            const pEnd = p.end_date ? p.end_date.split('T')[0] : null;
            return pStart && pEnd && r.duty_date >= pStart && r.duty_date <= pEnd;
          });
          if (fallsInPast) {
            priorAssignmentAttMap[r.duty_date] = r;
          } else {
            currentAssignmentAttMap[r.duty_date] = r;
          }
        }
      });

      const mapped: AttendanceDay[] = allDays.map(d => {
        const dateStr = format(d, 'yyyy-MM-dd');
        const currentRec = currentAssignmentAttMap[dateStr];
        const priorRec = priorAssignmentAttMap[dateStr];

        // Check if covered by past completed assignment or past final payroll
        const isCoveredByPastAssignment = (pastAssignments || []).some((p: any) => {
          const pStart = p.start_date ? p.start_date.split('T')[0] : null;
          const pEnd = p.end_date ? p.end_date.split('T')[0] : null;
          return pStart && pEnd && dateStr >= pStart && dateStr <= pEnd;
        });

        const isCoveredByPastPayroll = (pastPayrolls || []).some((p: any) => {
          const pStart = p.period_start ? p.period_start.split('T')[0] : null;
          const pEnd = p.period_end ? p.period_end.split('T')[0] : null;
          return pEnd && dateStr <= pEnd && (!pStart || dateStr >= pStart);
        });

        const isBlocked = !currentRec && (!!priorRec || isCoveredByPastAssignment || isCoveredByPastPayroll);

        if (isBlocked) {
          return {
            date: dateStr,
            status: 'Blocked',
            attendanceId: null,
            isHalfDay: false,
            isBlocked: true,
            blockedReason: priorRec
              ? `Already marked ${priorRec.status || 'Present'} in prior shift on ${dateStr}`
              : `Worker was already relieved on ${dateStr} in a prior duty`,
          };
        }

        const parsedBreaks = currentRec ? parseAttendanceBreaks(currentRec.notes) : { breaks: [], totalBreakMinutes: 0 };

        return {
          date: dateStr,
          status: currentRec
            ? (currentRec.is_half_day ? 'Half Day' : (currentRec.status === 'present' || currentRec.status === 'Present' || currentRec.status === 'On Duty') ? 'Present' : 'Absent') as AttendanceDay['status']
            : null,
          attendanceId: currentRec?.id || null,
          isHalfDay: currentRec?.is_half_day || false,
          isBlocked: false,
          checkInTime: currentRec?.check_in_time || null,
          checkOutTime: currentRec?.check_out_time || null,
          hoursWorked: currentRec?.hours_worked ?? null,
          checkInMethod: currentRec?.check_in_method || null,
          distanceMeters: currentRec?.distance_meters ?? null,
          checkInSelfieUrl: currentRec?.check_in_selfie_url || null,
          checkOutSelfieUrl: currentRec?.check_out_selfie_url || null,
          breaks: parsedBreaks.breaks,
          totalBreakMinutes: parsedBreaks.totalBreakMinutes,
          rawStatus: currentRec?.status || null,
        };
      });

      setDays(mapped);
      onSummaryChangeRef.current?.({
        daysPresent: mapped.filter(d => d.status === 'Present' && !d.isBlocked).length,
        daysAbsent: mapped.filter(d => d.status === 'Absent' && !d.isBlocked).length,
        daysHalf: mapped.filter(d => d.status === 'Half Day' && !d.isBlocked).length,
      });
    } catch (err: any) {
      toast.error('Failed to load attendance: ' + err.message);
    } finally {
      setIsLoading(false);
    }
  }, [assignment.employee_id, assignment.id, startDate, endDate, allDays]);

  useEffect(() => { fetchAttendance(); }, [fetchAttendance]);

  const markDay = async (dateStr: string, status: 'Present' | 'Absent' | 'Half Day' | null) => {
    const existing = days.find(d => d.date === dateStr);
    if (existing?.isBlocked) {
      toast.warning('This date is blocked because it was already worked and settled in a prior assignment.');
      return;
    }

    setMarkingDate(dateStr);
    try {
      const isHalfDay = status === 'Half Day';
      const dbStatus = status === null ? null : (status === 'Half Day' ? 'Present' : status);

      if (status === null) {
        if (existing?.attendanceId) {
          const { error } = await supabase.from('attendance').delete().eq('id', existing.attendanceId);
          if (error) throw error;
        } else {
          await supabase.from('attendance').delete()
            .eq('worker_id', assignment.employee_id)
            .eq('assignment_id', assignment.id)
            .eq('duty_date', dateStr);
        }
      } else {
        const payload = {
          worker_id: assignment.employee_id,
          assignment_id: assignment.id,
          duty_date: dateStr,
          status: dbStatus,
          is_half_day: isHalfDay,
          hours_worked: status === 'Present' ? 8 : (status === 'Half Day' ? 4 : 0),
          check_in_time: new Date(`${dateStr}T09:00:00`).toISOString(),
          check_out_time: status !== 'Absent' ? new Date(`${dateStr}T${status === 'Half Day' ? '13' : '17'}:00:00`).toISOString() : null,
          is_absent: status === 'Absent',
          is_leave: false
        };

        const { error } = await supabase.from('attendance').upsert([payload], {
          onConflict: 'worker_id, duty_date'
        });
        if (error) throw error;
      }

      await fetchAttendance();

      // Automatically keep an open, unpaid payroll record in sync if one exists (never mutate Paid/Settled/slice rows)
      try {
        const { data: existingPayroll } = await supabase
          .from('payroll')
          .select('*')
          .eq('assignment_id', assignment.id)
          .neq('type', 'final')
          .neq('type', 'slice')
          .not('status', 'in', '("Paid","Settled")')
          .is('paid_through_date', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (
          existingPayroll &&
          existingPayroll.status !== 'Paid' &&
          existingPayroll.status !== 'Settled' &&
          existingPayroll.type !== 'slice' &&
          !existingPayroll.paid_through_date
        ) {
          const pStart = existingPayroll.period_start || format(startDate, 'yyyy-MM-dd');
          const pEnd = existingPayroll.period_end ? (dateStr > existingPayroll.period_end ? dateStr : existingPayroll.period_end) : format(endDate, 'yyyy-MM-dd');

          const { data: periodAtt } = await supabase
            .from('attendance')
            .select('status, is_half_day, is_absent')
            .eq('worker_id', assignment.employee_id)
            .eq('assignment_id', assignment.id)
            .gte('duty_date', pStart)
            .lte('duty_date', pEnd);

          if (periodAtt) {
            const pres = periodAtt.filter(r => !r.is_half_day && r.status !== 'Half Day' && (r.status === 'Present' || r.status === 'present' || r.status === 'On Duty')).length;
            const half = periodAtt.filter(r => r.is_half_day || r.status === 'Half Day').length;
            const totalDays = pres + half * 0.5;
            const rate = existingPayroll.daily_rate || 600;
            const totalAmt = totalDays * rate;
            const paid = Number(existingPayroll.paid_amount || 0);
            const adv = Number(existingPayroll.advance_amount || 0);

            await supabase.from('payroll').update({
              days_worked: totalDays,
              days_counted: totalDays,
              total_amount: totalAmt,
              net_balance: Math.max(0, totalAmt - paid - adv),
              period_end: pEnd
            }).eq('id', existingPayroll.id);
          }
        }
      } catch (e) {
        console.warn('Silent payroll sync skipped:', e);
      }

      const prevMarked = days.filter(d => d.status !== null && !d.isBlocked).length;
      if (status !== null && !isOpenEnded && prevMarked + 1 >= markableAllDays.length) setShowCompletionPopup(true);
      
      try {
        const clientId = assignment.client_id || (assignment.clients as any)?.id || assignment.clients?.client_name;
        if (clientId) {
          sessionStorage.setItem('hr_last_attendance_client', String(clientId));
        }
        const scrollEl = document.getElementById('admin-main-scroll-container');
        if (scrollEl) {
          sessionStorage.setItem('hr_attendance_scroll_top', String(scrollEl.scrollTop));
        }
      } catch (e) {
        console.warn('sessionStorage error', e);
      }

      onAttendanceMarked?.();
    } catch (err: any) {
      toast.error('Failed to update attendance: ' + err.message);
    } finally {
      setMarkingDate(null);
    }
  };

  const bulkMarkPresent = async () => {
    setIsBulkMarking(true);
    toast.loading('Bulk marking past days as Present...', { id: 'bulk-assign' });
    try {
      const unmarkedPast = pastDays.filter(d => {
        const ds = format(d, 'yyyy-MM-dd');
        const day = days.find(x => x.date === ds);
        return !day?.isBlocked && day?.status === null;
      });

      if (unmarkedPast.length === 0) {
        toast.success(blockedDaysCount > 0 ? 'All markable past days already marked (blocked dates preserved)!' : 'All past days already marked!', { id: 'bulk-assign' });
        return;
      }

      const inserts = unmarkedPast.map(d => {
        const dateStr = format(d, 'yyyy-MM-dd');
        return {
          worker_id: assignment.employee_id,
          assignment_id: assignment.id,
          duty_date: dateStr,
          status: 'Present',
          is_half_day: false,
          hours_worked: 8,
          check_in_time: new Date(`${dateStr}T09:00:00`).toISOString(),
          check_out_time: new Date(`${dateStr}T17:00:00`).toISOString(),
          is_absent: false,
          is_leave: false
        };
      });

      const { error } = await supabase.from('attendance').upsert(inserts, {
        onConflict: 'worker_id, duty_date'
      });
      if (error) throw error;

      toast.success(
        isOpenEnded
          ? `Marked ${inserts.length} past days as Present. Attendance is up to date!`
          : `Marked ${inserts.length} days as Present.`,
        { id: 'bulk-assign' }
      );
      await fetchAttendance();
      try {
        const clientId = assignment.client_id || (assignment.clients as any)?.id || assignment.clients?.client_name;
        if (clientId) {
          sessionStorage.setItem('hr_last_attendance_client', String(clientId));
        }
        const scrollEl = document.getElementById('admin-main-scroll-container');
        if (scrollEl) {
          sessionStorage.setItem('hr_attendance_scroll_top', String(scrollEl.scrollTop));
        }
      } catch (e) {
        console.warn('sessionStorage error', e);
      }
      onAttendanceMarked?.();
      const prevMarked = days.filter(d => d.status !== null).length;
      if (!isOpenEnded && prevMarked + unmarkedPast.length >= allDays.length) {
        setShowCompletionPopup(true);
      }
    } catch (err: any) {
      toast.error('Bulk mark failed: ' + err.message, { id: 'bulk-assign' });
    } finally {
      setIsBulkMarking(false);
    }
  };

  // ── Release Worker ─────────────────────────────────────────
  const handleReleaseWorker = async () => {
    if (!window.confirm(`Release ${assignment.employees?.full_name} from this assignment?\n\nThis will generate a final payslip for their days worked.`)) return;

    setIsReleasing(true);
    const toastId = toast.loading('Releasing worker...');
    try {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      // If there are attendance records logged for today or later, ensure the release date encompasses them
      const latestAttendanceDate = days.filter(d => d.status !== null).reduce((max, d) => d.date > max ? d.date : max, todayStr);
      const effectiveReleaseDate = latestAttendanceDate > todayStr ? latestAttendanceDate : todayStr;

      // 1. Try to find the new service_worker_assignment mapped to this legacy assignment
      const clientId = assignment.client_id || (assignment.clients as any)?.id;
      let newAssignmentId = null;
      
      if (clientId) {
        const { data: activeService } = await supabase
          .from('services')
          .select('id')
          .eq('client_id', clientId)
          .eq('status', 'active')
          .maybeSingle();

        if (activeService) {
          const { data: swaData } = await supabase
            .from('service_worker_assignments')
            .select('id')
            .eq('service_id', activeService.id)
            .eq('employee_id', assignment.employee_id)
            .is('end_date', null)
            .maybeSingle();
          newAssignmentId = swaData?.id;
        }
      }

      if (newAssignmentId) {
        // Use the new service lifecycle release with explicit effectiveReleaseDate
        const { error } = await supabase.rpc('release_worker', { 
          p_assignment_id: newAssignmentId,
          p_release_date: effectiveReleaseDate
        });
        if (error) throw error;

        // Also sync legacy worker_assignments record to completed if it exists
        await supabase.from('worker_assignments').update({
          assignment_status: 'completed',
          end_date: effectiveReleaseDate
        }).eq('id', assignment.id);
        await supabase.from('id_card_links').update({ is_active: false }).eq('assignment_id', assignment.id);

        toast.success(`${assignment.employees?.full_name} released and payslip generated!`, { id: toastId });
        
        await fetchAttendance();
        onAssignmentCompleted?.({ ...assignment, end_date: effectiveReleaseDate, assignment_status: 'completed' });
      } else {
        // Fallback to legacy logic if no service was migrated
        await supabase.from('worker_assignments').update({
          assignment_status: 'completed',
          end_date: effectiveReleaseDate
        }).eq('id', assignment.id);
        await supabase.from('id_card_links').update({ is_active: false }).eq('assignment_id', assignment.id);
        await supabase.from('employees').update({ status: 'available', assigned_client: null, updated_at: new Date().toISOString() }).eq('id', assignment.employee_id);
        
        const clientId = assignment.client_id || (assignment.clients as any)?.id;
        if (clientId) {
          await supabase.from('crm_leads').update({
            pipeline_stage: 'Monthly Billing',
            assigned_worker_name: null,
            assigned_worker_role: null
          }).eq('id', clientId);
        }
        toast.success(`${assignment.employees?.full_name} released!`, { id: toastId });
        
        await fetchAttendance();
        onAssignmentCompleted?.({ ...assignment, end_date: effectiveReleaseDate, assignment_status: 'completed' });
      }
    } catch (err: any) {
      toast.error('Failed to release worker: ' + err.message, { id: toastId });
    } finally {
      setIsReleasing(false);
    }
  };

  const getDayColor = (status: AttendanceDay['status'], isBlocked?: boolean) => {
    if (isBlocked || status === 'Blocked') return 'bg-amber-50/80 border-amber-200 text-amber-900';
    if (status === 'Present') return 'bg-emerald-100 border-emerald-300 text-emerald-800';
    if (status === 'Half Day') return 'bg-amber-100 border-amber-300 text-amber-800';
    if (status === 'Absent') return 'bg-red-100 border-red-300 text-red-800';
    return 'bg-slate-50 border-slate-200 text-slate-400';
  };

  return (
    <div className={`border rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow ${isAssignmentOver ? 'border-amber-300' : 'border-slate-200'}`}>
      {/* Overdue Banner */}
      {isAssignmentOver && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="text-xs font-bold text-amber-800">
              Assignment period ended on {format(endDate, 'dd MMM yyyy')}. Please mark attendance and release the worker.
            </p>
          </div>
          <button
            onClick={handleReleaseWorker}
            disabled={isReleasing}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-60 shadow-sm"
          >
            {isReleasing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserMinus className="w-3.5 h-3.5" />}
            Release Worker
          </button>
        </div>
      )}

      {/* Header */}
      <button
        onClick={toggleExpanded}
        className="w-full p-4 bg-white flex items-center justify-between hover:bg-slate-50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-primary" />
          </div>
          <div className="text-left">
            {(() => {
              const isInvalid = (v?: string | null) => {
                if (!v) return true;
                const s = v.trim().toLowerCase();
                return s === 'date_range' || s === 'open_ended' || s === 'one_day' || s.includes('superseded');
              };
              const displaySvc = (!isInvalid(assignment.service_name) ? assignment.service_name : null)
                || (!isInvalid(assignment.notes) ? assignment.notes : null);

              return (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-slate-900 text-sm">{assignment.employees?.full_name || 'Unknown'}</h3>
                    {displaySvc && (
                      <span className="text-[10px] font-bold text-teal-700 bg-teal-50 border border-teal-200/70 px-2 py-0.5 rounded-full">
                        {displaySvc}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    {displaySvc ? (
                      <>
                        <span className="font-semibold text-slate-700">
                          {displaySvc}
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="text-slate-500">{assignment.employees?.job_title || 'Staff'}</span>
                      </>
                    ) : (
                      <span>{assignment.employees?.job_title || 'Staff'}</span>
                    )}
                    <span className="text-slate-400">→</span>
                    <span className="font-medium text-slate-700">{assignment.clients?.client_name || 'Unknown Client'}</span>
                  </p>
                </>
              );
            })()}
            <p className="text-[11px] text-slate-400 mt-0.5">
              {format(startDate, 'dd MMM yyyy')} – {assignment.end_date ? format(parseISO(assignment.end_date), 'dd MMM yyyy') : 'Open-ended'}
              {isOpenEnded
                ? ` · ${markableAllDays.length} ${markableAllDays.length === 1 ? 'day' : 'days'} to mark so far${blockedDaysCount > 0 ? ` (${blockedDaysCount} blocked from prior shift)` : ''}`
                : ` (${markableAllDays.length} ${markableAllDays.length === 1 ? 'day' : 'days'} assigned${blockedDaysCount > 0 ? `, ${blockedDaysCount} blocked` : ''})`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2">
            {(() => {
              const todayStr = format(today, 'yyyy-MM-dd');
              const todayRec = days.find(d => d.date === todayStr);
              const activeBrk = todayRec?.breaks?.find(b => !b.end);
              if (activeBrk) {
                return (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                    <Coffee className="w-3.5 h-3.5" /> On Break ({todayRec?.totalBreakMinutes || 0}m)
                  </span>
                );
              }
              if (todayRec?.rawStatus === 'On Duty') {
                return (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-100 text-teal-800 border border-teal-200">
                    <QrCode className="w-3.5 h-3.5" /> On Duty ({formatBreakTimeIst(todayRec.checkInTime)})
                  </span>
                );
              }
              if ((todayRec?.totalBreakMinutes || 0) > 0) {
                return (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                    <Coffee className="w-3.5 h-3.5" /> {todayRec?.totalBreakMinutes}m break today
                  </span>
                );
              }
              return null;
            })()}
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />{effectiveDays} days worked
            </span>
            {daysAbsent > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">
                <XCircle className="w-3.5 h-3.5" />{daysAbsent} absent
              </span>
            )}
            {blockedDaysCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                <Lock className="w-3.5 h-3.5 text-amber-600" />{blockedDaysCount} blocked (prior shift)
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
              {days.filter(d => d.status !== null && !d.isBlocked).length}/{markableAllDays.length} {isOpenEnded ? 'days logged' : 'marked'}
            </span>
          </div>
          {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </div>
      </button>

      {/* Expanded Attendance Grid */}
      {isExpanded && (
        <div className="border-t border-slate-100 bg-slate-50 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex gap-3 text-sm">
              <span className="flex items-center gap-1.5 font-semibold text-emerald-600"><CheckCircle2 className="w-4 h-4" /> {daysPresent} Present</span>
              <span className="flex items-center gap-1.5 font-semibold text-amber-600"><Clock className="w-4 h-4" /> {daysHalf} Half Day</span>
              <span className="flex items-center gap-1.5 font-semibold text-red-500"><XCircle className="w-4 h-4" /> {daysAbsent} Absent</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={bulkMarkPresent}
                disabled={isBulkMarking}
                className="px-4 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-60 flex items-center gap-2"
              >
                {isBulkMarking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Mark All Past Days Present
              </button>
              {/* Release button also accessible from expanded view even if not overdue */}
              {!isAssignmentOver && (
                <button
                  onClick={handleReleaseWorker}
                  disabled={isReleasing}
                  className="px-3 py-1.5 bg-slate-700 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-60 flex items-center gap-1.5"
                >
                  {isReleasing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserMinus className="w-3.5 h-3.5" />}
                  Release
                </button>
              )}
            </div>
          </div>

          {isLoading && days.length === 0 ? (
            <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
          ) : (
            <div className="space-y-3">
              {totalPages > 1 && visibleDays.length > 0 && (
                <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-slate-200 text-xs">
                  <button onClick={() => setCurrentPage(prev => Math.max(prev - 1, 0))} disabled={currentPage === 0} className="flex items-center gap-0.5 px-2 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded border border-slate-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed font-semibold">
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <span className="text-slate-600 font-medium">
                    Days {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, allDays.length)} of {allDays.length}
                  </span>
                  <button onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages - 1))} disabled={currentPage === totalPages - 1} className="flex items-center gap-0.5 px-2 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded border border-slate-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed font-semibold">
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {visibleDays.map(d => {
                  const dateStr = format(d, 'yyyy-MM-dd');
                  const dayData = days.find(x => x.date === dateStr);
                  const isBlocked = !!dayData?.isBlocked;
                  const isFuture = isAfter(d, today) && !isToday(d);
                  const isMarking = markingDate === dateStr;

                  return (
                    <div
                      key={dateStr}
                      title={isBlocked ? (dayData?.blockedReason || 'Already worked & settled in prior assignment on this date') : undefined}
                      className={`relative rounded-lg border p-2 text-center transition-all ${
                        isBlocked
                          ? 'cursor-not-allowed bg-amber-50/70 border-amber-200 text-amber-900 ring-1 ring-amber-300/50'
                          : isFuture
                          ? 'opacity-40 cursor-not-allowed bg-slate-50 border-slate-100'
                          : 'cursor-pointer hover:scale-105'
                      } ${getDayColor(dayData?.status || null, isBlocked)}`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wide">{format(d, 'EEE')}</div>
                      <div className="text-sm font-bold mt-0.5">{format(d, 'd')}</div>
                      <div className="text-[9px] text-current/70">{format(d, 'MMM')}</div>
                      {(dayData?.checkInMethod === 'qr' || dayData?.checkInMethod === 'gps_selfie' || (dayData?.totalBreakMinutes || 0) > 0) && (
                        <div className="mt-1 flex items-center justify-center gap-1 flex-wrap">
                          {dayData?.checkInMethod === 'qr' && (
                            <span className="text-[8px] font-extrabold uppercase px-1 py-0.2 rounded bg-teal-100 text-teal-800 border border-teal-200">
                              QR
                            </span>
                          )}
                          {dayData?.checkInMethod === 'gps_selfie' && (
                            <span className="text-[8px] font-extrabold uppercase px-1 py-0.2 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                              Selfie
                            </span>
                          )}
                          {(dayData?.totalBreakMinutes || 0) > 0 && (
                            <span className="text-[8px] font-extrabold px-1 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-0.5">
                              <Coffee className="w-2 h-2" /> {dayData?.totalBreakMinutes}m
                            </span>
                          )}
                        </div>
                      )}
                      {isMarking && (
                        <div className="absolute inset-0 flex items-center justify-center bg-white/70 rounded-lg">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                        </div>
                      )}
                      {isBlocked ? (
                        <div className="mt-1.5 flex flex-col items-center justify-center">
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-100/90 border border-amber-300/80 px-1.5 py-0.5 rounded flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5 text-amber-600" /> Blocked
                          </span>
                          <span className="text-[8px] text-amber-600/90 font-medium mt-0.5">Prior Shift</span>
                        </div>
                      ) : !isFuture && !isMarking ? (
                        <div className="mt-1.5 flex justify-center gap-1">
                          <button title="Present" onClick={() => markDay(dateStr, dayData?.status === 'Present' ? null : 'Present')} className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] transition-colors ${dayData?.status === 'Present' ? 'bg-emerald-500 text-white' : 'bg-white/60 hover:bg-emerald-200 text-emerald-600'}`}>P</button>
                          <button title="Half Day" onClick={() => markDay(dateStr, dayData?.status === 'Half Day' ? null : 'Half Day')} className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] transition-colors ${dayData?.status === 'Half Day' ? 'bg-amber-500 text-white' : 'bg-white/60 hover:bg-amber-200 text-amber-600'}`}>H</button>
                          <button title="Absent" onClick={() => markDay(dateStr, dayData?.status === 'Absent' ? null : 'Absent')} className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] transition-colors ${dayData?.status === 'Absent' ? 'bg-red-500 text-white' : 'bg-white/60 hover:bg-red-200 text-red-500'}`}>A</button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* QR Punch & Break Timing Log */}
          {(() => {
            const detailedLogs = [...days]
              .filter(d => !d.isBlocked && (d.checkInMethod === 'qr' || d.checkInMethod === 'gps_selfie' || d.checkInMethod === 'client_manual' || (d.breaks && d.breaks.length > 0)))
              .sort((a, b) => b.date.localeCompare(a.date))
              .slice(0, 7);

            return (
              <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Coffee className="w-3.5 h-3.5 text-amber-600" />
                    Staff App Punches & Break Timings
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {detailedLogs.length} verified log{detailedLogs.length === 1 ? '' : 's'}
                  </span>
                </div>

                {detailedLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No mobile QR punch-ins or break intervals logged for this assignment yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {detailedLogs.map(log => {
                      const brks = log.breaks || [];
                      return (
                        <div key={log.date} className="py-2 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-800">{format(parseISO(log.date), 'dd MMM')}</span>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
                              log.checkInMethod === 'qr'
                                ? 'bg-teal-50 text-teal-700 border border-teal-200'
                                : log.checkInMethod === 'gps_selfie'
                                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                : 'bg-sky-50 text-sky-700 border border-sky-200'
                            }`}>
                              {log.checkInMethod === 'qr' ? 'QR' : log.checkInMethod === 'gps_selfie' ? 'GPS + Selfie' : 'Client'}
                            </span>
                            {(log.checkInSelfieUrl || log.checkOutSelfieUrl) && (
                              <span className="inline-flex items-center gap-1.5">
                                {log.checkInSelfieUrl && (
                                  <a
                                    href={log.checkInSelfieUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold"
                                  >
                                    <img src={log.checkInSelfieUrl} alt="In Selfie" className="w-4 h-4 rounded object-cover" /> In
                                  </a>
                                )}
                                {log.checkOutSelfieUrl && (
                                  <a
                                    href={log.checkOutSelfieUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold"
                                  >
                                    <img src={log.checkOutSelfieUrl} alt="Out Selfie" className="w-4 h-4 rounded object-cover" /> Out
                                  </a>
                                )}
                              </span>
                            )}
                            <span className="text-slate-600 font-medium">
                              {log.checkInTime ? formatBreakTimeIst(log.checkInTime) : '--'} &rarr;{' '}
                              {log.checkOutTime ? formatBreakTimeIst(log.checkOutTime) : (log.rawStatus === 'On Duty' ? 'On Duty' : '--')}
                              {log.hoursWorked ? ` (${log.hoursWorked}h)` : ''}
                            </span>
                            {log.distanceMeters !== null && log.distanceMeters !== undefined && (
                              <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
                                <MapPin className="w-2.5 h-2.5" /> {log.distanceMeters}m
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            {brks.length > 0 ? (
                              <>
                                {brks.map((b, idx) => (
                                  <span
                                    key={idx}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                      !b.end
                                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                                        : 'bg-amber-50 text-amber-700 border-amber-200'
                                    }`}
                                  >
                                    <Coffee className="w-2.5 h-2.5" />
                                    {formatBreakTimeIst(b.start)} – {formatBreakTimeIst(b.end)}
                                  </span>
                                ))}
                                <span className="text-[10px] font-extrabold text-amber-700">
                                  ({log.totalBreakMinutes || 0}m total)
                                </span>
                              </>
                            ) : (
                              <span className="text-[10px] text-slate-400">No breaks</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="bg-white rounded-lg border border-slate-200 p-3 flex flex-wrap gap-4 text-sm">
            <div><span className="text-slate-500 text-xs">Days Worked</span><p className="font-bold text-slate-900">{effectiveDays} days</p></div>
            <div className="border-l border-slate-100 pl-4">
              <span className="text-slate-500 text-xs">Service Duration</span>
              <p className="font-bold text-slate-900">
                {isOpenEnded ? 'Active (Open-ended)' : `${allDays.length} days`}
              </p>
              {isOpenEnded && (
                <p className="text-[10px] text-slate-400 mt-0.5">{allDays.length} days elapsed to date</p>
              )}
            </div>
            <div className="border-l border-slate-100 pl-4">
              <span className="text-slate-500 text-xs">{isOpenEnded ? 'Attendance Status' : 'Completion'}</span>
              <p className="font-bold text-slate-900">
                {isOpenEnded ? (
                  markableAllDays.length === 0 ? (
                    <span className="text-amber-600 flex items-center gap-1 font-bold text-xs">
                      <Lock className="w-3.5 h-3.5" /> All days so far completed in prior shift
                    </span>
                  ) : days.filter(d => d.status !== null && !d.isBlocked).length >= markableAllDays.length ? (
                    <span className="text-emerald-600 flex items-center gap-1 font-bold">
                      <CheckCircle2 className="w-4 h-4" /> Up to Date
                    </span>
                  ) : (
                    <span className="text-amber-600 font-bold">
                      {markableAllDays.length - days.filter(d => d.status !== null && !d.isBlocked).length} days unlogged
                    </span>
                  )
                ) : (
                  `${Math.round((days.filter(d => d.status !== null && !d.isBlocked).length / Math.max(markableAllDays.length, 1)) * 100)}%`
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Completion Popup - strictly for bounded assignments with a scheduled end date */}
      {showCompletionPopup && !isOpenEnded && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-emerald-100">
            <div className="p-6 text-center">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">Duty 100% Completed! 🎉</h2>
              <p className="text-slate-500 mb-6">
                All {allDays.length} assigned days for <strong>{assignment.employees?.full_name}</strong> have been marked. Would you like to release the worker and generate invoices now?
              </p>
              <div className="flex gap-3">
                <button onClick={() => setShowCompletionPopup(false)} className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition-colors">
                  No, Later
                </button>
                <button
                  onClick={async () => { setShowCompletionPopup(false); await handleReleaseWorker(); }}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-200"
                >
                  Release & Generate Invoices
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
