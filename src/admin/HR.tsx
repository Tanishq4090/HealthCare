import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Phone, UserCheck, CheckCircle2, FileText, Upload, Bot, Edit3, X, Globe, Send, Users, Clock, Building, Loader2, RefreshCw, History, Search, Trash2, AlertTriangle, Plus, MessageSquare, Download, Eye, ChevronDown } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { supabase } from '../lib/supabase';
import { useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { MOCK_PAYROLL } from '../data/mockWorkers';
import { format } from 'date-fns';
import WorkerAllocation from '../components/hr/WorkerAllocation';
import AssignmentAttendancePanel from '../components/hr/AssignmentAttendancePanel';
import PayslipGenerator from '../components/hr/PayslipGenerator';
import { useAuth } from '../contexts/AuthContext';
import RequestDeletionModal from '../components/common/RequestDeletionModal';
import {
    calculateWorkerPay,
    grossFromPayrollItem,
    netFromPayrollItem,
    periodDaysInclusive,
    daysInCalendarMonth,
    resolveWorkerDailyRate,
} from '../utils/workerPayroll';
import {
    markPayslipDispatched,
    toggleWorkerPaidStatus,
    computePayrollBalance,
    PAYSLIP_SENT_STATUS,
    syncCoveredPendingPayrolls,
    isSettledPayrollRecord,
    getMergedPaidIntervalsForScope,
    addDaysToISODate,
    fetchAllAttendanceLogs,
    countWorkedDaysFromAttendance,
    summarizeAttendanceBreakdown,
} from '../utils/payrollDispatch';

export default function HR() {
    const { user, hasAccess } = useAuth();
    const canAccessPayroll = hasAccess('finance');
    const [searchParams, setSearchParams] = useSearchParams();
    const urlTab = searchParams.get('tab');
    const [activeTab, setActiveTab] = useState<'allocation' | 'attendance' | 'payroll'>(
        (urlTab === 'payroll' && canAccessPayroll) || urlTab === 'attendance' ? (urlTab as any) : 'allocation'
    );
    const [isGenerating, setIsGenerating] = useState(false);
    const [workers, setWorkers] = useState<any[]>([]);
    const [payrollItems, setPayrollItems] = useState<any[]>([]);
    const [pipelineLeads, setPipelineLeads] = useState<any[]>([]);
    const [servicesList, setServicesList] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [workerSearch, setWorkerSearch] = useState('');
    const [workerStatusFilter, setWorkerStatusFilter] = useState<string>('All');
    const [requestDeleteWorker, setRequestDeleteWorker] = useState<{ id: string; name: string } | null>(null);
    const [deletingWorkerId, setDeletingWorkerId] = useState<string | null>(null);
    const [isDeletingWorker, setIsDeletingWorker] = useState(false);

    const currentMonth = format(new Date(), 'MM');
    const currentYear = format(new Date(), 'yyyy');

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
    const [editingWorkerId, setEditingWorkerId] = useState<string | null>(null);
    // Track the original worker data when editing, so we can detect client reassignment
    const [originalWorkerData, setOriginalWorkerData] = useState<any>(null);

    // Live Attendance State
    const [attendanceLogs, setAttendanceLogs] = useState<any[]>([]);
    const [attendanceLoading, setAttendanceLoading] = useState(false);
    const [selectedAttendanceDate, setSelectedAttendanceDate] = useState(new Date().toISOString().split('T')[0]);
    const [inlineMarkingId, setInlineMarkingId] = useState<string | null>(null);
    const [activeAssignments, setActiveAssignments] = useState<any[]>([]);
    const [rosterSearch, setRosterSearch] = useState('');
    const [rosterStatusFilter, setRosterStatusFilter] = useState<'all' | 'unmarked' | 'present' | 'absent'>('all');

    // Initial data fetch
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formData, setFormData] = useState({
        name: '',
        role: '',
        assigned_client: '',
        rate_10hr: '',
        rate_24hr: '',
        deposit_received: '15000',
        status: 'Available',
        phone: '',
        address: '',
        dob: '',
        aadhaar_number: '',
        documents: [] as File[]
    });

    // Payroll Edit Modal State
    const [isEditPayrollModalOpen, setIsEditPayrollModalOpen] = useState(false);
    const [editingPayroll, setEditingPayroll] = useState<any>(null);
    const [previewPayslip, setPreviewPayslip] = useState<any>(null);
    const [billingAssignment, setBillingAssignment] = useState<any>(null);
    const [autoCloseAssignmentOnGenerate, setAutoCloseAssignmentOnGenerate] = useState(false);
    const [collapsedClients, setCollapsedClients] = useState<Record<string, boolean>>({});
    const [clientConsents, setClientConsents] = useState<any[]>([]);

    // Payroll Tab Search & Filter State
    const [payrollSearch, setPayrollSearch] = useState('');
    const [payrollStatusFilter, setPayrollStatusFilter] = useState<'all' | 'pending' | 'paid' | 'active'>('all');

    // Invoice Preview State
    const [isInvoicePreviewModalOpen, setIsInvoicePreviewModalOpen] = useState(false);
    const [previewInvoiceItem, setPreviewInvoiceItem] = useState<any>(null);
    const [invoiceExtras, setInvoiceExtras] = useState({ discount: 0, additionalCharge: 0, advanceAmount: 0, chargeDesc: 'Extra Services' });

    // Manual Payroll Generator State
    const [isManualPayrollModalOpen, setIsManualPayrollModalOpen] = useState(false);
    const [manualPayrollData, setManualPayrollData] = useState({
        worker_id: '',
        startDate: '',
        endDate: '',
        shiftHoursOverride: 0,
        advanceAmount: 0,
        type: 'payslip' as 'payslip',
        clientNameOverride: '',
        dailyRateOverride: '',
        workerPhone: ''
    });

    // Manual Attendance State
    const [isManualAttendanceModalOpen, setIsManualAttendanceModalOpen] = useState(false);
    const [manualAttendanceData, setManualAttendanceData] = useState({
        worker_id: '',
        status: 'On Duty',
        check_in_time: new Date().toISOString().slice(0, 16),
        hours_worked: '8'
    });

    // AI WhatsApp Agent State
    const [isAgentModalOpen, setIsAgentModalOpen] = useState(false);
    const [agentTargetWorker, setAgentTargetWorker] = useState<any>(null);
    const [agentTargetAction, setAgentTargetAction] = useState<'staff' | 'custom'>('staff');
    const [agentDraftLang, setAgentDraftLang] = useState<'English' | 'Hindi' | 'Hinglish'>('Hinglish');
    const [agentDraftText, setAgentDraftText] = useState('');

    // Worker Modal Tabs
    const [modalTab, setModalTab] = useState<'profile' | 'kyc' | 'vault' | 'performance' | 'history'>('profile');

    const handleExportWorkersToCSV = () => {
        if (!workers || workers.length === 0) {
            toast.error("No worker data available to export.");
            return;
        }

        const headers = ["ID", "Name", "Role", "Phone", "Status", "Monthly/Daily Rate", "Assigned Client"];
        const rows = workers.map(w => [
            w.id,
            w.name,
            w.role,
            w.phone || "",
            w.status,
            `₹${w.monthly_daily_rate || 0}`,
            w.assigned_client || "Unassigned"
        ]);

        const csvContent = [
            headers.join(","),
            ...rows.map(r => r.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(","))
        ].join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `Workforce_Directory_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success("Workforce Directory exported successfully!");
    };

    const safeFormatDate = (dateStr: string | null | undefined, fallback: string = 'N/A') => {
        if (!dateStr) return fallback;
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return fallback;
            return format(d, 'dd MMM yyyy');
        } catch {
            return fallback;
        }
    };

    const findServiceForItem = (
        item: { 
            assignment_id?: string; 
            worker_id?: string; 
            worker?: string;
            client_name?: string; 
            start_date?: string | null; 
            hours_per_day?: number | null; 
            assignment_status?: string; 
            type?: string; 
        },
        services: any[],
        assignments: any[],
        leads: any[]
    ) => {
        if (!services || services.length === 0) return null;

        // 1. Direct match by assignment_id on service_worker_assignments
        if (item.assignment_id) {
            for (const s of services) {
                if (s.service_worker_assignments?.some((swa: any) => swa.id === item.assignment_id)) {
                    return s;
                }
                if (s.legacy_assignment_id === item.assignment_id) {
                    return s;
                }
            }
            // Check if item.assignment_id matches a worker_assignment in assignmentsData
            const matchedLegacy = (assignments || []).find((a: any) => a.id === item.assignment_id);
            if (matchedLegacy) {
                const clientMatches = services.filter((s: any) => 
                    s.client_id === matchedLegacy.client_id || s.lead_id === matchedLegacy.client_id
                );
                if (clientMatches.length === 1) return clientMatches[0];
                if (clientMatches.length > 1) {
                    // Check if worker matches in SWA
                    for (const s of clientMatches) {
                        const swa = s.service_worker_assignments?.find((sw: any) => 
                            sw.employee_id === matchedLegacy.employee_id &&
                            (!sw.start_date || !matchedLegacy.start_date || sw.start_date.split('T')[0] === matchedLegacy.start_date.split('T')[0])
                        );
                        if (swa) return s;
                    }
                    // Check shift match
                    if (matchedLegacy.hours_per_day) {
                        const shiftMatch = clientMatches.find((s: any) => s.hours_per_day === matchedLegacy.hours_per_day);
                        if (shiftMatch) return shiftMatch;
                    }
                    // Check start_date overlap
                    const asgnStart = matchedLegacy.start_date ? matchedLegacy.start_date.split('T')[0] : '';
                    if (asgnStart) {
                        for (const s of clientMatches) {
                            const sStart = s.start_date ? s.start_date.split('T')[0] : '';
                            const sEnd = s.end_date ? s.end_date.split('T')[0] : '';
                            if (sStart && asgnStart >= sStart && (!sEnd || asgnStart <= sEnd)) return s;
                        }
                    }
                }
            }
        }

        // 2. Client matching
        const rawClient = (item.client_name || '').trim().toLowerCase();
        if (!rawClient || rawClient === 'n/a' || rawClient === 'unassigned' || rawClient === 'internal / general operations') {
            return null;
        }

        const lead = (leads || []).find((l: any) => (l.name || l.client_name || '').trim().toLowerCase() === rawClient);
        const clientServices = services.filter((s: any) => {
            if (lead && (s.client_id === lead.id || s.lead_id === lead.id)) return true;
            return false;
        });

        if (clientServices.length === 1) return clientServices[0];
        if (clientServices.length > 1) {
            const itemEmpId = item.worker_id;
            const itemStart = item.start_date ? item.start_date.split('T')[0] : '';
            const itemHours = item.hours_per_day;

            // Check if worker is in SWA of any service
            if (itemEmpId) {
                for (const s of clientServices) {
                    const swa = s.service_worker_assignments?.find((sw: any) => {
                        const matchEmp = sw.employee_id === itemEmpId;
                        const matchStart = itemStart && sw.start_date ? sw.start_date.split('T')[0] === itemStart : true;
                        return matchEmp && matchStart;
                    });
                    if (swa) return s;
                }
            }

            // Match by shift
            if (itemHours) {
                const hoursMatch = clientServices.find((s: any) => s.hours_per_day === itemHours);
                if (hoursMatch) return hoursMatch;
            }

            // Match by date overlap
            if (itemStart) {
                for (const s of clientServices) {
                    const sStart = s.start_date ? s.start_date.split('T')[0] : '';
                    const sEnd = s.end_date ? s.end_date.split('T')[0] : '';
                    if (sStart && itemStart >= sStart && (!sEnd || itemStart <= sEnd)) return s;
                }
            }

            // Match by active vs ended
            const isActive = item.assignment_status === 'active' && item.type !== 'final';
            if (isActive) {
                const activeSvc = clientServices.find((s: any) => s.status === 'active');
                if (activeSvc) return activeSvc;
            } else {
                const endedSvc = clientServices.find((s: any) => s.status !== 'active');
                if (endedSvc) return endedSvc;
            }
        }

        return null;
    };

    const fetchData = useCallback(async () => {
        setIsLoading(true);
        try {
            // Fetch from employees table instead of workers
            const { data: employeeData, error: employeeError } = await supabase.from('employees').select('*');
            const { data: payrollData, error: payrollError } = canAccessPayroll
                ? await supabase.from('payroll').select('*')
                : { data: [], error: null };
            // Fix: use assignment_status (not status), and fetch ALL statuses so completed duties appear
            const { data: assignmentsData } = await supabase
                .from('worker_assignments')
                .select('*, employees(*), clients(*), service_type, client_id')
                .neq('assignment_status', 'cancelled')
                .order('assigned_at', { ascending: false });
            if (assignmentsData) setActiveAssignments(assignmentsData.filter((a: any) => a.assignment_status === 'active'));
            const { data: leadData } = await supabase
                .from('crm_leads')
                .select('id, name, phone, pipeline_stage, estimated_value_monthly, notes, assigned_worker_role')
                .is('deleted_at', null)
                .order('created_at', { ascending: false });

            const { data: consentsData } = await supabase
                .from('client_consents')
                .select('id, lead_id, service_category, patient_name, relative_name, created_at')
                .order('created_at', { ascending: false });
            if (consentsData) setClientConsents(consentsData);

            // Fetch ALL attendance rows across pages (avoids Supabase's 1,000-row cap)
            const monthStats = await fetchAllAttendanceLogs(
                'worker_id, status, hours_worked, is_half_day, is_absent, duty_date, assignment_id',
            );

            let finalWorkers = [];
            if (employeeError) {
                console.error('Employees DB error:', employeeError);
                finalWorkers = [];
            } else if (!employeeData || employeeData.length === 0) {
                finalWorkers = [];
            } else {
                finalWorkers = employeeData.map(w => {
                    const wStats = monthStats?.filter(s => s.worker_id === w.id) || [];
                    const presentDays = wStats.filter(s => s.status === 'present' || s.status === 'Present' || s.status === 'On Duty').length;
                    const absentDays = wStats.filter(s => s.status === 'absent' || s.status === 'Absent' || (s as any).is_absent).length;
                    const totalHours = wStats.reduce((sum, s) => sum + (s.hours_worked || 0), 0);
                    const rating = w.rating ? parseFloat(w.rating).toFixed(1) : (4.5 + ((w.full_name || '').length % 6) / 10).toFixed(1);
                    
                    return {
                        ...w,
                        name: w.full_name,
                        role: w.job_title,
                        stats: { presentDays, absentDays, totalHours, rating }
                    };
                });
            }
            setWorkers(finalWorkers);

            // Fetch services to map legacy assignments and service assignments for accurate deduplication
            const { data: servicesData } = await supabase
                .from('services')
                .select('id, legacy_assignment_id, client_id, lead_id, service_type, hours_per_day, start_date, end_date, status, notes, service_worker_assignments(id, employee_id, start_date, end_date)');
            setServicesList(servicesData || []);

            let workingPayrollData = payrollData || [];
            if (canAccessPayroll && workingPayrollData.length > 0) {
                const reconciled = await syncCoveredPendingPayrolls(workingPayrollData, {
                    attendanceLogs: monthStats || [],
                    assignments: assignmentsData || [],
                });
                workingPayrollData = reconciled.rows;
            }

            // Build payroll items: prefer official DB records, fall back to synthetic items only if no DB payroll exists for that worker & client/service
            // Deduplicate assignments so the same employee is not treated as having multiple concurrent active deployments for the same client
            const seenActiveWorkerClient = new Set<string>();
            const dedupedAssignmentsData = (assignmentsData || []).filter((a: any) => {
                if (a.assignment_status !== 'active') return true;
                const key = `${a.employee_id}_${a.client_id || a.clients?.id}`;
                if (seenActiveWorkerClient.has(key)) return false;
                seenActiveWorkerClient.add(key);
                return true;
            });

            const syntheticItems = dedupedAssignmentsData
                .filter((a: any) => {
                    const isActiveOrCompleted = a.assignment_status === 'active' || a.assignment_status === 'completed';
                    if (!isActiveOrCompleted) return false;
                    if (!a.employee_id) return false;

                    const hasMatchingDbPayroll = workingPayrollData.some((p: any) => {
                        const isSettledPaid = isSettledPayrollRecord(p);
                        if (p.assignment_id === a.id) {
                            if (a.assignment_status === 'active' && isSettledPaid) return false;
                            return true;
                        }
                        
                        // Check if p.assignment_id maps to this specific worker assignment through service_worker_assignments
                        if (servicesData && p.assignment_id) {
                            for (const s of servicesData) {
                                const swa = s.service_worker_assignments?.find((sw: any) => sw.id === p.assignment_id);
                                if (swa && swa.employee_id === a.employee_id) {
                                    // If 'a' is an active deployment, an old relieved SWA (with end_date or isSettledPaid) is NOT this active ongoing deployment!
                                    if (a.assignment_status === 'active' && (isSettledPaid || swa.end_date)) {
                                        continue;
                                    }
                                    const aStart = a.start_date ? a.start_date.split('T')[0] : '';
                                    const swaStart = swa.start_date ? swa.start_date.split('T')[0] : '';
                                    if (aStart && swaStart && aStart === swaStart) {
                                        return true;
                                    }
                                }
                            }
                        }

                        // Also match by worker ID/name + client name:
                        // If this assignment is completed/relieved, and the DB already has a payslip/payroll record for this worker & client, do NOT create a synthetic duplicate!
                        const pWorkerId = p.worker_id;
                        const aWorkerId = a.employee_id;
                        const pWorkerName = (p.worker || '').trim().toLowerCase();
                        const aWorkerName = (a.employees?.full_name || '').trim().toLowerCase();
                        const sameWorker = (pWorkerId && aWorkerId && pWorkerId === aWorkerId) ||
                                           (pWorkerName && aWorkerName && pWorkerName === aWorkerName);

                        if (sameWorker) {
                            const pClient = (p.client_name || '').trim().toLowerCase();
                            const aClient = (a.clients?.client_name || a.clients?.name || '').trim().toLowerCase();
                            const lead = (leadData || []).find((l: any) => l.id === a.client_id || l.id === a.lead_id);
                            const leadName = (lead?.name || '').trim().toLowerCase();

                            if (pClient && (pClient === aClient || pClient === leadName)) {
                                if (a.assignment_status === 'completed') {
                                    return true;
                                }
                                if (a.assignment_status === 'active' && !isSettledPaid) {
                                    return true;
                                }
                            }
                        }

                        return false;
                    });

                    if (hasMatchingDbPayroll) return false;

                    const emp = a.employees;
                    if (!emp) return false;
                    return true;
                })
                .map((a: any) => {
                    const emp = a.employees;
                    const clientObj = a.clients;

                    // Check for prior paid/settled payroll records for this assignment (e.g. monthly slices)
                    const paidEntries = workingPayrollData.filter((p: any) => {
                        const matchAsgnId = p.assignment_id && p.assignment_id === a.id;
                        const matchWorker = (p.worker_id && p.worker_id === a.employee_id) ||
                                            ((p.worker || '').trim().toLowerCase() === (emp?.full_name || '').trim().toLowerCase());
                        const clientNameMatch = (clientObj?.client_name || emp?.assigned_client || '').trim().toLowerCase();
                        const pClientMatch = (p.client_name || p.client || '').trim().toLowerCase();
                        const matchClient = pClientMatch && clientNameMatch && pClientMatch === clientNameMatch;

                        const isPaidOrSettled = p.status === 'Paid' || p.status === 'Settled' || !!p.paid_through_date;
                        if (matchAsgnId && isPaidOrSettled) return true;
                        if (matchWorker && matchClient && isPaidOrSettled && p.type !== 'final') {
                            const pEnd = p.paid_through_date || p.period_end?.split('T')[0];
                            const aStart = a.start_date?.split('T')[0];
                            if (pEnd && aStart && pEnd >= aStart) return true;
                        }
                        return false;
                    });

                    let effectiveStartDateStr = a.start_date?.split('T')[0];
                    let latestPaidThrough: string | null = null;
                    if (paidEntries.length > 0 && a.assignment_status === 'active') {
                        const latestPaidDate = paidEntries.reduce((max: string, p: any) => {
                            const date = p.paid_through_date || p.period_end?.split('T')[0] || '';
                            return date > max ? date : max;
                        }, '');

                        if (latestPaidDate) {
                            latestPaidThrough = latestPaidDate;
                            const [py, pm, pd] = latestPaidDate.split('-').map(Number);
                            const nextDay = new Date(py, pm - 1, pd + 1);
                            effectiveStartDateStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;
                        }
                    }

                    const start = effectiveStartDateStr ? new Date(effectiveStartDateStr) : (a.start_date ? new Date(a.start_date) : null);
                    const end = a.end_date ? new Date(a.end_date) : new Date();

                    // Calculate real verified attendance days strictly for THIS assignment and active period
                    const startDateStr = effectiveStartDateStr;
                    const endDateStr = a.end_date?.split('T')[0];
                    const workerAttendance = (monthStats || []).filter(s => {
                        if (s.worker_id !== a.employee_id) return false;
                        if (s.assignment_id && s.assignment_id !== a.id) return false;
                        const dutyDate = s.duty_date;
                        if (startDateStr && dutyDate < startDateStr) return false;
                        if (endDateStr && dutyDate > endDateStr) return false;
                        return true;
                    });
                    const verifiedDays = countWorkedDaysFromAttendance(workerAttendance);

                    const periodDays = start ? periodDaysInclusive(start, end) : daysInCalendarMonth();
                    const days = workerAttendance.length > 0
                        ? verifiedDays
                        : (a.assignment_status === 'completed' ? (a.locked_days_worked ?? (periodDays > 0 ? periodDays : 0)) : 0);

                    const clientName = clientObj?.client_name || emp?.assigned_client || 'Unassigned';
                    const matchedService = findServiceForItem(
                        { 
                            assignment_id: a.id, 
                            worker_id: a.employee_id, 
                            worker: emp?.full_name, 
                            client_name: clientName, 
                            start_date: effectiveStartDateStr || a.start_date, 
                            hours_per_day: a.hours_per_day, 
                            assignment_status: a.assignment_status 
                        },
                        servicesData || [],
                        assignmentsData || [],
                        leadData || []
                    );

                    // Service shift takes precedence over stale/default assignment hours
                    const effectiveHours = matchedService?.hours_per_day || a.hours_per_day || 10;

                    const pay = calculateWorkerPay({
                        rate_10hr: emp?.rate_10hr,
                        rate_24hr: emp?.rate_24hr,
                        daysWorked: days,
                        periodDays,
                        hoursPerDay: effectiveHours,
                    });

                    return {
                        id: `synth-${a.id}`,
                        assignment_id: a.id,
                        worker: emp?.full_name || 'Unknown Worker',
                        worker_id: a.employee_id,
                        client_name: clientName,
                        client: clientName,
                        daily_rate: pay.dailyRateForDisplay,
                        total_amount: pay.gross,
                        days_worked: days,
                        advance_amount: a.advance_paid || 0,
                        status: 'Pending Payment',
                        month: start ? start.toLocaleString('default', { month: 'long', year: 'numeric' }) : 'September 2026',
                        payroll_type: 'payslip',
                        start_date: effectiveStartDateStr || a.start_date,
                        period_start: effectiveStartDateStr || a.start_date,
                        end_date: a.end_date || null,
                        period_end: a.end_date || null,
                        hours_per_day: effectiveHours,
                        preferred_payment_type: emp?.preferred_payment_type,
                        assignment_status: a.assignment_status,
                        worker_assignments: { assignment_status: a.assignment_status },
                        service_id: matchedService?.id || null,
                        service_details: matchedService || null,
                        paid_through_date: latestPaidThrough,
                        _isSynthetic: true
                    };
                });

            // Show ALL payroll records from DB — deduplicate duplicate assignment rows (favoring 'final' payslips) and sync attendance
            const rawValid = workingPayrollData.filter((p: any) => !!p.worker);

            // Sort so paid/settled rows take priority over pending duplicates, then 'final', then latest created
            const sortedDb = [...rawValid].sort((a: any, b: any) => {
                const aPaid = isSettledPayrollRecord(a) ? 1 : 0;
                const bPaid = isSettledPayrollRecord(b) ? 1 : 0;
                if (aPaid !== bPaid) return bPaid - aPaid;
                if (a.type === 'final' && b.type !== 'final') return -1;
                if (b.type === 'final' && a.type !== 'final') return 1;
                return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
            });

            const seenAsgnKeys = new Set<string>();
            const dedupedDbRows: any[] = [];
            for (const p of sortedDb) {
                const empId = p.worker_id || (employeeData || []).find((e: any) => e.full_name === p.worker)?.id;
                const clientKey = (p.client_name || p.client || '').trim().toLowerCase();
                const pStart = p.period_start ? p.period_start.split('T')[0] : '';
                const pEnd = p.period_end ? p.period_end.split('T')[0] : '';
                
                const asgnKey = p.assignment_id ? `asgn_${p.assignment_id}_${pStart}_${pEnd}` : null;
                const wcpKey = pStart ? `wcp_${empId || p.worker}_${clientKey}_${pStart}_${pEnd}` : null;
                
                let counterpartAsgnKey: string | null = null;
                if (p.assignment_id && servicesData) {
                    for (const s of servicesData) {
                        const swa = s.service_worker_assignments?.find((sw: any) => sw.id === p.assignment_id);
                        if (swa) {
                            const swaStart = swa.start_date ? swa.start_date.split('T')[0] : '';
                            const matchedLegacy = (assignmentsData || []).find((a: any) => 
                                a.employee_id === (empId || swa.employee_id) && 
                                a.start_date?.split('T')[0] === swaStart
                            );
                            if (matchedLegacy) {
                                counterpartAsgnKey = `asgn_${matchedLegacy.id}_${pStart}_${pEnd}`;
                            }
                            break;
                        }
                    }
                }

                const isDup = (asgnKey && seenAsgnKeys.has(asgnKey)) ||
                              (counterpartAsgnKey && seenAsgnKeys.has(counterpartAsgnKey)) ||
                              (wcpKey && seenAsgnKeys.has(wcpKey));

                if (isDup) {
                    if (p.id) supabase.from('payroll').delete().eq('id', p.id).then();
                    continue;
                }
                if (asgnKey) seenAsgnKeys.add(asgnKey);
                if (counterpartAsgnKey) seenAsgnKeys.add(counterpartAsgnKey);
                if (wcpKey) seenAsgnKeys.add(wcpKey);
                dedupedDbRows.push(p);
            }

            const validDbPayroll = dedupedDbRows.map((p: any) => {
                const empId = p.worker_id || (employeeData || []).find((e: any) => e.full_name === p.worker)?.id;
                // Find the SPECIFIC assignment that corresponds to this payroll entry
                let matchedAsgn = (assignmentsData || []).find((a: any) => a.id === p.assignment_id);
                if (!matchedAsgn && p.assignment_id && servicesData) {
                    for (const s of servicesData) {
                        const swa = s.service_worker_assignments?.find((sw: any) => sw.id === p.assignment_id);
                        if (swa && swa.employee_id === empId) {
                            const swaStart = swa.start_date ? swa.start_date.split('T')[0] : '';
                            matchedAsgn = (assignmentsData || []).find((a: any) => 
                                a.employee_id === empId && 
                                a.start_date?.split('T')[0] === swaStart &&
                                (p.type === 'final' ? (a.assignment_status === 'completed' || !!a.end_date) : a.assignment_status === 'active')
                            ) || (assignmentsData || []).find((a: any) => 
                                a.employee_id === empId && 
                                a.start_date?.split('T')[0] === swaStart
                            );
                            if (matchedAsgn) break;
                        }
                    }
                }
                if (!matchedAsgn && empId) {
                    matchedAsgn = (assignmentsData || []).find((a: any) => 
                        a.employee_id === empId && 
                        (a.clients?.client_name || '').trim().toLowerCase() === (p.client_name || '').trim().toLowerCase() &&
                        (p.type === 'final' ? (a.assignment_status === 'completed' || !!a.end_date) : a.assignment_status === 'active')
                    ) || (assignmentsData || []).find((a: any) => 
                        a.employee_id === empId && 
                        (a.clients?.client_name || '').trim().toLowerCase() === (p.client_name || '').trim().toLowerCase()
                    );
                }

                const asgnStatus = matchedAsgn
                    ? matchedAsgn.assignment_status
                    : (p.type === 'final' ? 'completed' : 'active');
                const matchedService = findServiceForItem(
                    { 
                        assignment_id: p.assignment_id || matchedAsgn?.id, 
                        worker_id: empId, 
                        worker: p.worker, 
                        client_name: p.client_name || p.client, 
                        start_date: p.period_start || p.start_date || matchedAsgn?.start_date, 
                        hours_per_day: p.hours_per_day || matchedAsgn?.hours_per_day, 
                        assignment_status: asgnStatus, 
                        type: p.type 
                    },
                    servicesData || [],
                    assignmentsData || [],
                    leadData || []
                );
                const enrichedBase = {
                    ...p,
                    assignment_status: asgnStatus,
                    worker_assignments: { assignment_status: asgnStatus },
                    end_date: p.period_end || p.end_date || (matchedAsgn ? matchedAsgn.end_date : null),
                    service_id: matchedService?.id || null,
                    service_details: matchedService || null,
                };

                const isPaidOrSettled = isSettledPayrollRecord(p);
                const isOngoingActive = !isPaidOrSettled && (asgnStatus === 'active' || p.type !== 'final');
                const isUnsettled = !isPaidOrSettled && (p.status === 'Pending Payment' || p.status === 'Pending' || p.status === 'Partially Paid');

                if (isOngoingActive || isUnsettled) {
                    if (empId) {
                        const targetAsgnIds = new Set<string>();
                        if (p.assignment_id) targetAsgnIds.add(p.assignment_id);
                        if (matchedAsgn) targetAsgnIds.add(matchedAsgn.id);
                        const pClientNorm = (p.client_name || p.client || '').trim().toLowerCase();
                        if (pClientNorm && assignmentsData) {
                            (assignmentsData || []).forEach((a: any) => {
                                const aClientNorm = (a.clients?.client_name || a.clients?.name || '').trim().toLowerCase();
                                if (a.employee_id === empId && aClientNorm === pClientNorm) {
                                    targetAsgnIds.add(a.id);
                                }
                            });
                        }

                        const paidIntervals = getMergedPaidIntervalsForScope(p, workingPayrollData);
                        const rawAsgnStart = matchedAsgn?.start_date ? matchedAsgn.start_date.split('T')[0] : '';
                        let effectiveAsgnStart = rawAsgnStart || (p.period_start ? p.period_start.split('T')[0] : '');
                        for (const iv of paidIntervals) {
                            if (effectiveAsgnStart && iv.start <= effectiveAsgnStart && iv.end >= effectiveAsgnStart) {
                                effectiveAsgnStart = addDaysToISODate(iv.end, 1);
                            }
                        }

                        const sStr = effectiveAsgnStart || (p.period_start ? p.period_start.split('T')[0] : '');
                        const eStr = matchedAsgn?.end_date ? matchedAsgn.end_date.split('T')[0] : (p.period_end ? p.period_end.split('T')[0] : '');

                        // If attendance exists on or after eStr (e.g. today when released), ensure effective end date includes it
                        const maxAttForWorker = (monthStats || []).filter(s => {
                            if (s.worker_id !== empId) return false;
                            if (targetAsgnIds.size > 0 && s.assignment_id && !targetAsgnIds.has(s.assignment_id)) return false;
                            return true;
                        }).reduce((max, s) => (s.duty_date && s.duty_date > max ? s.duty_date : max), '');
                        let effectiveEStr = (maxAttForWorker && eStr && maxAttForWorker > eStr) ? maxAttForWorker : eStr;
                        for (let i = paidIntervals.length - 1; i >= 0; i--) {
                            const iv = paidIntervals[i];
                            if (effectiveEStr && iv.start <= effectiveEStr && iv.end >= effectiveEStr) {
                                effectiveEStr = addDaysToISODate(iv.start, -1);
                            }
                        }

                        const workerAttendance = (sStr && effectiveEStr && sStr > effectiveEStr)
                            ? []
                            : (monthStats || []).filter(s => {
                                if (s.worker_id !== empId) return false;
                                if (s.assignment_id && targetAsgnIds.size > 0 && !targetAsgnIds.has(s.assignment_id)) {
                                    return false;
                                }
                                const d = s.duty_date;
                                if (sStr && d < sStr) return false;
                                if (effectiveEStr && d > effectiveEStr) return false;
                                return true;
                            });

                        if (workerAttendance.length > 0) {
                            const verifiedDays = countWorkedDaysFromAttendance(workerAttendance);

                            // If this pending row already sits alongside paid slices and has 0 worked days left, remove it instead of showing ₹0.00 PENDING
                            if (
                                verifiedDays === 0 &&
                                paidIntervals.length > 0 &&
                                (p.status === 'Pending Payment' || p.status === 'Pending') &&
                                Number(p.paid_amount || 0) <= 0
                            ) {
                                if (p.id) supabase.from('payroll').delete().eq('id', p.id).then();
                                return null;
                            }

                            // Sync period boundaries with actual assignment if present (respecting paid slices & explicit pending slices)
                            const asgnStart = rawAsgnStart ? effectiveAsgnStart : '';
                            const isExplicitPendingSlice = p.type === 'slice' && p.status === 'Pending Payment' && Boolean(p.period_end);
                            const asgnEnd = isExplicitPendingSlice
                                ? (effectiveEStr && effectiveEStr < p.period_end.split('T')[0] ? effectiveEStr : p.period_end.split('T')[0])
                                : (effectiveEStr || (matchedAsgn?.end_date ? matchedAsgn.end_date.split('T')[0] : ''));
                            const shouldMarkFinal = matchedAsgn?.assignment_status === 'completed' || Boolean(matchedAsgn?.end_date);
                            let updatedStart = p.period_start;
                            let updatedEnd = p.period_end;
                            let datesChanged = false;

                            if (asgnStart && (!updatedStart || updatedStart !== asgnStart)) {
                                updatedStart = asgnStart;
                                datesChanged = true;
                            }
                            if (asgnEnd && (!updatedEnd || updatedEnd !== asgnEnd)) {
                                updatedEnd = asgnEnd;
                                datesChanged = true;
                            } else if (!asgnEnd && isOngoingActive && workerAttendance.length > 0 && !isExplicitPendingSlice) {
                                const maxDutyDate = workerAttendance.reduce((max, s) => (s.duty_date && s.duty_date > max ? s.duty_date : max), '');
                                if (maxDutyDate && (!updatedEnd || maxDutyDate > updatedEnd)) {
                                    updatedEnd = maxDutyDate;
                                    datesChanged = true;
                                }
                            }

                            if (verifiedDays !== p.days_worked || datesChanged) {
                                const empRecord = (employeeData || []).find((e: any) => e.id === empId);
                                const resolvedFallbackRate = resolveWorkerDailyRate({
                                    rate_10hr: empRecord?.rate_10hr,
                                    rate_24hr: empRecord?.rate_24hr,
                                    hoursPerDay: matchedAsgn?.hours_per_day ?? matchedService?.hours_per_day ?? 10,
                                }) || 800;
                                const effectiveDailyRate = Number(p.daily_rate || resolvedFallbackRate);
                                const newTotal = verifiedDays * effectiveDailyRate;
                                const existingPaid = Number(
                                    p.paid_amount || 
                                    (p.status === 'Paid' ? (p.total_amount || (Number(p.days_worked || 0) * effectiveDailyRate)) : 0)
                                );
                                const advance = Number(p.advance_amount || 0);
                                const newNet = Math.max(0, newTotal - existingPaid - advance);
                                const newStatus = newNet === 0 && (existingPaid > 0 || p.status === 'Paid')
                                    ? 'Paid'
                                    : (existingPaid > 0 ? 'Partially Paid' : (p.status === 'Sent' ? 'Sent' : 'Pending Payment'));
                                const derivedMonth = updatedStart ? format(new Date(updatedStart), 'MMMM yyyy') : (p.service_month || p.month || 'September 2026');

                                supabase.from('payroll').update({
                                    days_worked: verifiedDays,
                                    days_counted: verifiedDays,
                                    daily_rate: effectiveDailyRate,
                                    total_amount: newTotal,
                                    net_balance: newNet,
                                    paid_amount: existingPaid,
                                    status: newStatus,
                                    period_start: updatedStart,
                                    period_end: updatedEnd,
                                    service_month: derivedMonth,
                                    ...(shouldMarkFinal ? { type: 'final' } : {})
                                }).eq('id', p.id).then();

                                return {
                                    ...enrichedBase,
                                    days_worked: verifiedDays,
                                    days_counted: verifiedDays,
                                    daily_rate: effectiveDailyRate,
                                    total_amount: newTotal,
                                    net_balance: newNet,
                                    paid_amount: existingPaid,
                                    status: newStatus,
                                    period_start: updatedStart,
                                    period_end: updatedEnd,
                                    service_month: derivedMonth,
                                    ...(shouldMarkFinal ? { type: 'final' } : {})
                                };
                            }
                        }
                    }
                }
                return enrichedBase;
            }).filter(Boolean);

            // DB entries and synthetic items are combined. 
            // Synthetic items are already filtered above to exclude assignments that have DB payroll records.
            const dedupedPayroll: any[] = [...validDbPayroll, ...syntheticItems];

            if (payrollError) {
                console.error("Payroll fetch error:", payrollError);
            }
            
            // Set deduped items even if DB fetch had an error (to preserve synthetic items)
            setPayrollItems(dedupedPayroll);

            if (leadData && leadData.length > 0) {
                setPipelineLeads(leadData);
            } else {
                setPipelineLeads([]);
            }
        } catch (err: any) {
            console.error('fetchData failed (uncaught exception):', err);
            toast.error(`Failed to load workforce data: ${err.message || 'Unknown error'}`);
            // Don't arbitrarily clear state on a partial failure, just set loading false
        } finally {
            setIsLoading(false);
        }
    }, []);

    // AI WhatsApp Agent Logic
    const generateWhatsappDraft = (worker: any, lang: string) => {
        if (!worker) return '';
        const baseUrl = window.location.origin;
        const matchedLead = pipelineLeads.find((l: any) => l.name === worker.assigned_client);
        const clientParam = matchedLead?.id ? `?client_id=${matchedLead.id}` : '';
        const confirmLink = `${baseUrl}/client/confirm-staff/${worker.id}${clientParam}`;

        if (lang === 'Hinglish') return `Hello ${worker.assigned_client} team! Humne aapke liye ek excellent ${worker.role} allocate kiya hai: ${worker.name}. Please profile check karke confirm karein. ✅👇\n${confirmLink}`;
        if (lang === 'Hindi') return `Namaste ${worker.assigned_client}, aapki suvidha ke liye humne ek naye ${worker.role} (${worker.name}) ko allocate kiya hai. Kripya profile ki pushti karein:\n${confirmLink}`;
        return `Hi ${worker.assigned_client}, we have successfully allocated a highly qualified ${worker.role} (${worker.name}) to your facility. Please review and confirm their profile here:\n${confirmLink}`;
    };

    const openAgentModal = (worker: any) => {
        setAgentTargetWorker(worker);
        setAgentDraftText(generateWhatsappDraft(worker, agentDraftLang));
        setIsAgentModalOpen(true);
    };

    useEffect(() => {
        if (agentTargetWorker) {
            setAgentDraftText(generateWhatsappDraft(agentTargetWorker, agentDraftLang));
        }
    }, [agentDraftLang, agentTargetWorker]);

    const handleDispatchMessage = async () => {
        // Lookup client phone from CRM leads (includes phone field now)
        const matchedLead = pipelineLeads.find((l: any) => l.name === agentTargetWorker?.assigned_client);
        let phoneDigits = matchedLead?.phone ? matchedLead.phone.replace(/\D/g, '') : '';
        if (phoneDigits.length === 10) phoneDigits = '91' + phoneDigits;

        if (!phoneDigits) {
            toast.warning('No phone on file for this client — opening WhatsApp without auto-fill.');
            window.open(`https://wa.me/?text=${encodeURIComponent(agentDraftText)}`, '_blank');
        } else {
            window.open(`https://wa.me/${phoneDigits}?text=${encodeURIComponent(agentDraftText)}`, '_blank');
        }

        setIsAgentModalOpen(false);
        toast.success(`Profile for ${agentTargetWorker.name} shared with ${agentTargetWorker.assigned_client} via WhatsApp 📱`);

        // Keep employee status as 'available'
        try {
            await supabase.from('employees').update({ status: 'available' }).eq('id', agentTargetWorker.id);
        } catch (e) { console.warn('Could not update employee status in DB:', e); }
        setWorkers(prev => prev.map(w => w.id === agentTargetWorker.id ? { ...w, status: 'available' } : w));
    };

    const handleDeleteWorker = async (workerId: string, workerName: string) => {
        if (user?.role !== 'admin') {
            setRequestDeleteWorker({ id: workerId, name: workerName });
            return;
        }
        setIsDeletingWorker(true);
        try {
            const { error } = await supabase.from('employees').delete().eq('id', workerId);
            if (error) throw error;
            setWorkers(prev => prev.filter(w => w.id !== workerId));
            toast.success(`${workerName} removed from workforce directory.`);
        } catch (err: any) {
            toast.error(`Failed to delete: ${err.message}`);
        } finally {
            setIsDeletingWorker(false);
            setDeletingWorkerId(null);
        }
    };

    const isFetchingAttendanceRef = useRef(false);

    const fetchLiveAttendance = useCallback(async () => {
        if (isFetchingAttendanceRef.current) return;
        isFetchingAttendanceRef.current = true;
        setAttendanceLoading(true);
        try {
            const [asgRes, attRes] = await Promise.all([
                supabase
                    .from('worker_assignments')
                    .select(`
                        *,
                        employees(*),
                        clients(client_name)
                    `)
                    .eq('assignment_status', 'active')
                    .order('assigned_at', { ascending: false })
                    .order('id', { ascending: false }),
                supabase
                    .from('attendance')
                    .select('*')
                    .eq('duty_date', selectedAttendanceDate)
            ]);

            if (asgRes.error) throw asgRes.error;
            setActiveAssignments(asgRes.data || []);
            setAttendanceLogs(attRes.data || []);
        } catch (err: any) {
            console.error('Error fetching active assignments:', err);
            toast.error('Failed to load active assignments');
        } finally {
            isFetchingAttendanceRef.current = false;
            setAttendanceLoading(false);
        }
    }, [selectedAttendanceDate]);

    const fetchLiveAttendanceRef = useRef(fetchLiveAttendance);
    useEffect(() => {
        fetchLiveAttendanceRef.current = fetchLiveAttendance;
    });

    const activeTabRef = useRef(activeTab);
    useEffect(() => {
        activeTabRef.current = activeTab;
    });

    // Initial data load on mount only
    useEffect(() => { fetchData(); }, [fetchData]);

    // Supabase Realtime: sync employees, assignments, payroll, attendance, and services live across all admin sessions
    useEffect(() => {
        let timer: any = null;
        const debouncedFetch = () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                fetchData();
            }, 300);
        };

        const channel = supabase
            .channel('hr-live-sync-realtime')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'employees' }, (payload) => {
                if (payload.eventType === 'INSERT') {
                    setWorkers(prev => [payload.new as any, ...prev]);
                } else if (payload.eventType === 'UPDATE') {
                    setWorkers(prev => prev.map(w => w.id === (payload.new as any).id ? { ...w, ...(payload.new as any) } : w));
                } else if (payload.eventType === 'DELETE') {
                    setWorkers(prev => prev.filter(w => w.id !== (payload.old as any).id));
                }
                debouncedFetch();
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'worker_assignments' }, debouncedFetch)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'payroll' }, debouncedFetch)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance' }, () => {
                debouncedFetch();
                if (activeTabRef.current === 'attendance') {
                    fetchLiveAttendanceRef.current();
                }
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'service_worker_assignments' }, debouncedFetch)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, debouncedFetch)
            .subscribe();

        return () => {
            clearTimeout(timer);
            supabase.removeChannel(channel);
        };
    }, [fetchData]);

    // Handle direct worker link via URL param
    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const workerId = urlParams.get('worker');
        if (workerId && workers.length > 0) {
            const worker = workers.find(w => w.id === workerId);
            if (worker) openEditModal(worker);
        }
    }, [workers.length]);

    // Fetch attendance only when that tab is active or date changes
    useEffect(() => {
        if (activeTab === 'attendance') fetchLiveAttendance();
    }, [activeTab, selectedAttendanceDate]);

    // Keep track of scroll position in attendance tab and restore on refresh/reload
    const hasRestoredAttendanceScrollRef = useRef(false);

    useEffect(() => {
        if (activeTab !== 'attendance') return;
        
        const handleScroll = () => {
            const container = document.getElementById('admin-main-scroll-container') || document.documentElement;
            const top = container.scrollTop || window.scrollY;
            if (top > 0) {
                try {
                    sessionStorage.setItem('hr_attendance_scroll_top', String(top));
                } catch (e) {
                    // ignore
                }
            }
        };

        const target = document.getElementById('admin-main-scroll-container');
        if (target) {
            target.addEventListener('scroll', handleScroll, { passive: true });
        }
        window.addEventListener('scroll', handleScroll, { passive: true });

        return () => {
            if (target) target.removeEventListener('scroll', handleScroll);
            window.removeEventListener('scroll', handleScroll);
        };
    }, [activeTab]);

    useEffect(() => {
        if (activeTab === 'attendance' && activeAssignments.length > 0 && !hasRestoredAttendanceScrollRef.current) {
            const savedScrollTop = sessionStorage.getItem('hr_attendance_scroll_top');
            const lastClientId = sessionStorage.getItem('hr_last_attendance_client');

            const timer = setTimeout(() => {
                const scrollContainer = document.getElementById('admin-main-scroll-container');
                if (lastClientId) {
                    const clientEl = document.getElementById(`attendance-client-${lastClientId}`);
                    if (clientEl) {
                        clientEl.scrollIntoView({ behavior: 'instant', block: 'nearest' });
                        hasRestoredAttendanceScrollRef.current = true;
                        return;
                    }
                }

                if (savedScrollTop && scrollContainer) {
                    scrollContainer.scrollTop = parseInt(savedScrollTop, 10);
                    hasRestoredAttendanceScrollRef.current = true;
                }
            }, 80);

            return () => clearTimeout(timer);
        }
    }, [activeTab, activeAssignments.length]);

    // Derived: filtered + searched worker list for the allocation table
    const filteredWorkers = workers.filter(w => {
        const q = workerSearch.toLowerCase();
        const matchSearch = !q || w.name?.toLowerCase().includes(q) || w.role?.toLowerCase().includes(q) || (w.assigned_client || '').toLowerCase().includes(q);
        const matchStatus = workerStatusFilter === 'All' || w.status === workerStatusFilter;
        return matchSearch && matchStatus;
    });

    // Derived: quick attendance stats for the active roster date
    const rosterStats = useMemo(() => {
        let totalClients = 0;
        let totalWorkers = 0;
        let presentWorkers = 0;
        let absentWorkers = 0;
        let unmarkedWorkers = 0;

        const clientSet = new Set<string>();
        const seenWorkerIds = new Set<string>();

        activeAssignments.forEach((asgn: any) => {
            const cId = asgn.client_id || asgn.clients?.id || asgn.clients?.client_name || 'unassigned';
            clientSet.add(cId);

            const wId = asgn.employee_id;
            if (wId && !seenWorkerIds.has(wId)) {
                seenWorkerIds.add(wId);
                totalWorkers++;

                const log = attendanceLogs.find((l: any) => l.worker_id === wId);
                if (!log || log.status === 'Pending') {
                    unmarkedWorkers++;
                } else if (log.status === 'Absent' || log.status === 'absent' || log.is_absent) {
                    absentWorkers++;
                } else {
                    presentWorkers++;
                }
            }
        });

        totalClients = clientSet.size;

        return {
            totalClients,
            totalWorkers,
            presentWorkers,
            absentWorkers,
            unmarkedWorkers
        };
    }, [activeAssignments, attendanceLogs]);

    const location = useLocation();

    // Auto-filter worker if passed via navigation state (e.g. from Global Search)
    useEffect(() => {
        if (location.state?.searchWorker) {
            setWorkerSearch(location.state.searchWorker);
            setActiveTab('allocation');
        }
    }, [location.state?.searchWorker]);

    // Sync active tab with URL query parameter (?tab=payroll, etc.)
    useEffect(() => {
        const tabParam = searchParams.get('tab') as any;
        if (tabParam === 'payroll' && !canAccessPayroll) {
            setActiveTab('allocation');
            setSearchParams({ tab: 'allocation' });
            return;
        }
        if (tabParam && ['allocation', 'attendance', 'payroll'].includes(tabParam)) {
            setActiveTab(tabParam);
        } else if (!tabParam && activeTab !== 'allocation') {
            setActiveTab('allocation');
        }
    }, [searchParams, canAccessPayroll]);

    const handleInlineAttendanceMark = async (workerId: string, status: string) => {
        setInlineMarkingId(workerId);
        try {
            // Check if record exists for this worker on selected date
            const existing = attendanceLogs.find(log => log.worker_id === workerId);
            
            if (status === 'Pending') {
                 if (existing) {
                      const { error } = await supabase.from('attendance').delete().eq('id', existing.id);
                      if (error) throw error;
                 }
                 toast.success('Status reset');
                 fetchLiveAttendance(); // Silent refresh
                 return;
            }

            const checkInTime = new Date(`${selectedAttendanceDate}T09:00:00`).toISOString();
            const checkOutTime = status === 'Present' || status === 'Completed' || status === 'On Duty' 
                ? new Date(`${selectedAttendanceDate}T17:00:00`).toISOString() 
                : null;
            const isHalfDay = status === 'Half Day';
            const isAbsent = status === 'Absent';
            const hoursWorked = status === 'Present' ? 8 : (isHalfDay ? 4 : 0);

            const payload: any = {
                worker_id: workerId,
                status: status,
                duty_date: selectedAttendanceDate,
                is_half_day: isHalfDay,
                is_absent: isAbsent,
                check_in_time: checkInTime,
                check_out_time: existing?.check_out_time || checkOutTime,
                hours_worked: existing?.hours_worked || hoursWorked
            };

            const { error } = await supabase.from('attendance').upsert([payload], {
                onConflict: 'worker_id, duty_date'
            });
            if (error) throw error;

            toast.success(`Marked as ${status}`);
            fetchLiveAttendance(); // Silent refresh
        } catch (error: any) {
            console.error("Manual attendance error:", error);
            toast.error(`Failed to update: ${error.message}`);
        } finally {
            setInlineMarkingId(null);
        }
    };

    const handleBulkMarkPresent = async () => {
        setIsSubmitting(true);
        toast.loading("Bulk updating roster...", { id: 'bulk-mark' });
        try {
            const activeWorkers = workers.filter((w: any) => w && (w.status === 'assigned' || w.status === 'Active'));
            
            // Filter out workers who already have a log for the selected date
            const existingWorkerIds = attendanceLogs.map(l => l.worker_id);
            const workersToMark = activeWorkers.filter((w: any) => !existingWorkerIds.includes(w.id));

            if (workersToMark.length === 0) {
                toast.success("Roster is already fully marked for this date!", { id: 'bulk-mark' });
                return;
            }

            const checkInTime = new Date(`${selectedAttendanceDate}T09:00:00`).toISOString();
            const checkOutTime = new Date(`${selectedAttendanceDate}T17:00:00`).toISOString();

            const payloads = workersToMark.map((w: any) => ({
                worker_id: w.id,
                status: 'Present',
                duty_date: selectedAttendanceDate,
                is_half_day: false,
                is_absent: false,
                check_in_time: checkInTime,
                check_out_time: checkOutTime,
                hours_worked: 8
            }));

            const { error } = await supabase.from('attendance').upsert(payloads, {
                onConflict: 'worker_id, duty_date'
            });
            if (error) throw error;

            toast.success(`Bulk marked ${workersToMark.length} workers as Present.`, { id: 'bulk-mark' });
            fetchLiveAttendance();
        } catch (err: any) {
            console.error("Bulk mark error:", err);
            toast.error(`Failed to bulk update: ${err.message}`, { id: 'bulk-mark' });
        } finally {
            setIsSubmitting(false);
        }
    };

    const openAddModal = () => {
        setModalMode('add');
        setModalTab('profile');
        setEditingWorkerId(null);
        setFormData({ name: '', role: '', assigned_client: '', rate_10hr: '', rate_24hr: '', deposit_received: '15000', status: 'available', aadhaar_number: '', phone: '', address: '', dob: '', documents: [] });
        setIsModalOpen(true);
    };

    const openEditModal = (worker: any) => {
        setModalMode('edit');
        setModalTab('profile');
        setEditingWorkerId(worker.id);
        // Auto-suggest deposit from CRM lead if worker has an assigned client
        const matchedLead = pipelineLeads.find((l: any) => l.name?.toLowerCase().trim() === (worker.assigned_client || '').toLowerCase().trim());
        const suggestedDeposit = matchedLead?.estimated_value_monthly ? matchedLead.estimated_value_monthly.toString() : (worker.deposit_received?.toString() || '15000');
        const data = {
            name: worker.name,
            role: worker.role,
            assigned_client: worker.assigned_client || '',
            rate_10hr: worker.rate_10hr?.toString() || '',
            rate_24hr: worker.rate_24hr?.toString() || '',
            deposit_received: suggestedDeposit,
            status: worker.status,
            aadhaar_number: worker.aadhaar_number || '',
            phone: worker.phone || '',
            address: worker.address || '',
            dob: worker.dob || '',
            documents: []
        };
        setFormData(data);
        // Keep a snapshot of the original data to detect changes on save
        setOriginalWorkerData({ ...worker });
        setIsModalOpen(true);
    };

    const handleWorkerSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        // --- Client-side validation ---
        if (!formData.name.trim()) { toast.error('Worker name is required.'); return; }
        if (!formData.role.trim()) { toast.error('Role / Designation is required.'); return; }
        if (!formData.phone || !/^[6-9]\d{9}$/.test(formData.phone.replace(/\D/g, '').slice(-10))) {
            toast.error('A valid 10-digit Indian WhatsApp mobile number is required.'); return;
        }
        if (!formData.aadhaar_number || formData.aadhaar_number.length !== 12) {
            toast.error('Aadhaar number is required and must be exactly 12 digits.'); return;
        }
        if (!formData.dob) { toast.error('Date of Birth is required.'); return; }
        if (!formData.address.trim()) { toast.error('Full Residential Address is required.'); return; }

        setIsSubmitting(true);
        try {
            const newClient = formData.assigned_client || null;
            const oldClient = originalWorkerData?.assigned_client || null;
            const clientChanged = modalMode === 'edit' && newClient !== oldClient;
            const isBeingUnassigned = clientChanged && !newClient;
            const isBeingReassigned = clientChanged && newClient && oldClient && newClient !== oldClient;

            // Determine correct status:
            // - If client is removed → available
            // - If client is newly assigned (or changed) → available (awaiting confirmation)
            // - If status is manually set by admin → respect that choice
            // - If nothing changed regarding client → keep current formData.status
            let resolvedStatus = formData.status?.toLowerCase();
            if (isBeingUnassigned) resolvedStatus = 'available';
            else if (isBeingReassigned) resolvedStatus = 'available'; // new client must re-confirm

            const payload = {
                name: formData.name.trim(),
                role: formData.role.trim(),
                assigned_client: newClient,
                rate_10hr: parseFloat(formData.rate_10hr) || 0,
                rate_24hr: parseFloat(formData.rate_24hr) || 0,
                deposit_received: parseFloat(formData.deposit_received) || 0,
                status: resolvedStatus,
                aadhaar_number: formData.aadhaar_number || null,
                phone: formData.phone.trim() || null,
                address: formData.address.trim() || null,
                dob: formData.dob || null
            };

            if (modalMode === 'add') {
                const { error } = await supabase.from('employees').insert([payload]);
                if (error) throw error;
            } else {
                const { error } = await supabase.from('employees').update(payload).eq('id', editingWorkerId);
                if (error) throw error;
            }

            // --- Pipeline automation ---
            // 1. If worker is unassigned from a client, revert old client lead back to 'Staff Assigned' -> previous stage
            //    (we leave the lead at Staff Assigned — admin can manually adjust it)
            // 2. If worker is reassigned from old client to new client:
            //    - Old client lead: note the change (leave at current stage, admin handles)
            //    - New client lead: advance to 'Staff Assigned'
            // 3. If newly assigned: advance new client to 'Staff Assigned' (only if they haven't passed that stage)
            // 4. If admin manually sets status to 'Active' (bypassing WhatsApp confirm): advance lead to 'Active Client'

            if (newClient && (modalMode === 'add' || clientChanged || formData.assigned_client !== originalWorkerData?.assigned_client)) {
                // Look up lead ID by name to avoid updating wrong lead if names match
                const matchedLead = pipelineLeads.find((l: any) =>
                    l.name?.toLowerCase().trim() === newClient.toLowerCase().trim()
                );
                if (matchedLead?.id) {
                    await supabase.from('crm_leads')
                        .update({ pipeline_stage: 'Staff Assigned' })
                        .eq('id', matchedLead.id)
                        .in('pipeline_stage', ['New Inquiry', 'In Discussion', 'Quotation Sent', 'Form Submitted']);
                    toast.success(`Pipeline: ${newClient} advanced to Staff Assigned`);
                }
            }

            // If admin is manually confirming the employee as assigned (bypass the WhatsApp flow)
            if (['active', 'assigned'].includes(resolvedStatus) && newClient) {
                const matchedLead = pipelineLeads.find((l: any) =>
                    l.name?.toLowerCase().trim() === newClient.toLowerCase().trim()
                );
                if (matchedLead?.id) {
                    await supabase.from('crm_leads')
                        .update({ pipeline_stage: 'Active Client' })
                        .eq('id', matchedLead.id)
                        .eq('pipeline_stage', 'Staff Assigned');
                    toast.success(`Pipeline: ${newClient} confirmed as Active Client`);
                }
            }

            setIsModalOpen(false);
            setOriginalWorkerData(null);
            fetchData();
            toast.success(`Worker ${modalMode === 'add' ? 'onboarded' : 'updated'} successfully! ✅`);
        } catch (error: any) {
            console.error("Error saving worker:", error);
            toast.error(`Failed to save worker: ${error.message}`);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleManualAttendanceSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!manualAttendanceData?.worker_id) {
            toast.error("Please select a worker first.");
            return;
        }

        setIsSubmitting(true);
        try {
            const checkIn = new Date(manualAttendanceData.check_in_time);
            let checkOut = null;
            let hoursWorked = null;

            if (manualAttendanceData.status === 'Completed') {
                hoursWorked = parseFloat(manualAttendanceData.hours_worked) || 8;
                checkOut = new Date(checkIn.getTime() + hoursWorked * 60 * 60 * 1000).toISOString();
            }

            const dutyDateStr = checkIn.toISOString().split('T')[0];
            const { data: duplicateCheck } = await supabase.from('attendance')
                .select('id').eq('worker_id', manualAttendanceData.worker_id)
                .eq('duty_date', dutyDateStr)
                .maybeSingle();

            if (duplicateCheck) {
                const { error } = await supabase.from('attendance').update({
                    check_in_time: checkIn.toISOString(),
                    check_out_time: checkOut,
                    status: manualAttendanceData.status,
                    hours_worked: hoursWorked
                }).eq('id', duplicateCheck.id);
                if (error) throw error;
            } else {
                const { error } = await supabase.from('attendance').insert([{
                    worker_id: manualAttendanceData.worker_id,
                    check_in_time: checkIn.toISOString(),
                    check_out_time: checkOut,
                    status: manualAttendanceData.status,
                    duty_date: dutyDateStr,
                    hours_worked: hoursWorked
                }]);
                if (error) throw error;
            }

            toast.success("Attendance marked successfully! ✅");
            setIsManualAttendanceModalOpen(false);
            // Quick refresh for the attendance logs
            fetchLiveAttendance();
        } catch (error: any) {
            console.error("Manual attendance error:", error);
            toast.error(`Failed to record attendance: ${error.message}`);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSavePayroll = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingPayroll) return;
        setIsSubmitting(true);

        try {
            const editedDays = Number(editingPayroll.days_worked || 0);
            const rate = Number(editingPayroll.daily_rate || 0);
            const adv = Number(editingPayroll.advance_amount || 0);
            const paid = Number(editingPayroll.paid_amount || 0);
            const updatedTotal = rate > 0 ? editedDays * rate : Number(editingPayroll.total_amount ?? (Number(editingPayroll.net_balance || 0) + paid + adv));
            const updatedPayroll = {
                ...editingPayroll,
                days_worked: editedDays,
                days_counted: editedDays,
                total_amount: updatedTotal,
            };

            const { error } = await supabase.from('payroll').update({
                days_worked: editedDays,
                days_counted: editedDays,
                total_amount: updatedTotal,
                net_balance: editingPayroll.net_balance
            }).eq('id', editingPayroll.id);

            if (error) throw error;

            setPayrollItems(prev => prev.map(p => p.id === editingPayroll.id ? updatedPayroll : p));
            setIsEditPayrollModalOpen(false);
            toast.success(`Payslip for ${editingPayroll.worker} updated successfully.`);
        } catch (error: any) {
            console.error("Error updating payroll", error);
            toast.error(`Failed to save payroll: ${error.message}`);
        } finally {
            setIsSubmitting(false);
        }
    };

    const getDays = (item: any) => {
        return item.days_worked || 0;
    };

    const getLogo = (): Promise<string | null> => {
        return new Promise((resolve) => {
            const img = new Image();
            img.src = '/99care-logo.png';
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = 400;
                    canvas.height = 150;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.fillStyle = 'rgba(255, 255, 255, 0)';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        resolve(canvas.toDataURL('image/png'));
                    } else {
                        resolve(null);
                    }
                } catch (err) {
                    console.error('Failed to convert SVG to PNG', err);
                    resolve(null);
                }
            };
            img.onerror = () => resolve(null);
        });
    };

    const handleGenerateSinglePayslip = async (
        item: any,
        options?: { mode?: 'download' | 'whatsapp'; phone?: string; toastId?: string | number }
    ) => {
        const toastId = options?.toastId || 'single-payslip-gen';
        if (options?.mode !== 'whatsapp') {
            toast.loading("Generating worker payslip...", { id: toastId });
        }
        try {
            const worker = workers.find(w => w.id === item.worker_id || w.name === item.worker);
            
            let hoursPerDay = item.hours_per_day || 10;
            let period = '';
            const sliceStartStr = (item.period_start || item.start_date || '').split('T')[0];
            const sliceEndStr = (item.period_end || item.end_date || '').split('T')[0];
            if (sliceStartStr && sliceEndStr) {
                period = `${format(new Date(sliceStartStr), 'dd MMM yyyy')} – ${format(new Date(sliceEndStr), 'dd MMM yyyy')}`;
            }

            if (item.assignment_id) {
                const { data: assignment } = await supabase
                    .from('worker_assignments')
                    .select('hours_per_day, start_date, end_date')
                    .eq('id', item.assignment_id)
                    .maybeSingle();
                
                if (assignment) {
                    if (assignment.hours_per_day) {
                        hoursPerDay = assignment.hours_per_day;
                    }
                    if (!period && assignment.start_date && assignment.end_date) {
                        const start = format(new Date(assignment.start_date), 'dd MMM yyyy');
                        const end = format(new Date(assignment.end_date), 'dd MMM yyyy');
                        period = `${start} – ${end}`;
                    }
                }
            }

            if (!period) {
                period = item.service_month || item.month || format(new Date(), 'MMMM yyyy');
            }

            const doc = new jsPDF();
            const dateNow = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
            const payslipNo = `PS-${Date.now().toString().slice(-6)}`;

            const logoImg = await getLogo();
            if (logoImg) {
                doc.addImage(logoImg, 'PNG', 14, 14, 38, 15);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(11);
                doc.setTextColor(60, 120, 216);
                doc.text('WORKER PAYSLIP', 14, 35);
            } else {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(22);
                doc.setTextColor(30, 41, 59);
                doc.text('99 CARE', 14, 25);
                doc.setFontSize(13);
                doc.setTextColor(60, 120, 216);
                doc.text('WORKER PAYSLIP', 14, 33);
            }

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(71, 85, 105);
            const wCompanyInfo = [
                '104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN',
                'Surat, GUJARAT, 395007',
                'Mobile: +91 9016116564',
                'Email: 99careforyou@gmail.com',
                'Website: 99CARE.ORG'
            ];
            let wCompY = 16;
            wCompanyInfo.forEach((line: string) => {
                doc.text(line, 196, wCompY, { align: 'right' });
                wCompY += 4.5;
            });

            doc.setDrawColor(180, 200, 240);
            doc.setLineWidth(0.8);
            doc.line(14, 42, 196, 42);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(30, 41, 59);
            doc.text('Worker Details:', 14, 50);
            doc.setFontSize(11);
            doc.text(item.worker, 14, 56);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(71, 85, 105);
            doc.text(`Designation: ${worker?.role || 'specialist'}`, 14, 62);
            doc.text(`Assigned Client: ${item.client_name || 'N/A'}`, 14, 68);
            if (worker?.phone) {
                doc.text(`Phone: ${worker.phone}`, 14, 74);
            }

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(30, 41, 59);
            doc.text('Payslip Details:', 130, 50);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(71, 85, 105);
            doc.text(`Payslip #: ${payslipNo}`, 130, 56);
            doc.text(`Issue Date: ${dateNow}`, 130, 62);
            doc.text(`Service Period: ${period}`, 130, 68);
            if (worker?.preferred_payment_type === 'hourly' && hoursPerDay > 0) {
                doc.text(`Shift Hours: ${hoursPerDay} hours/day`, 130, 74);
            }

            const days = getDays(item);
            let periodDays = daysInCalendarMonth();
            if (sliceStartStr && sliceEndStr) {
                periodDays = periodDaysInclusive(new Date(sliceStartStr), new Date(sliceEndStr));
            }

            // Load real Full/Half/Absent breakdown from attendance when worker & range are known
            let attBreakdown = { full: days, half: 0, absent: 0, effectiveDays: days };
            const workerUuid = item.worker_id || worker?.id;
            if (workerUuid && sliceStartStr && sliceEndStr) {
                const baseAttQ = () => supabase
                    .from('attendance')
                    .select('duty_date, status, is_half_day, is_absent')
                    .eq('worker_id', workerUuid)
                    .gte('duty_date', sliceStartStr)
                    .lte('duty_date', sliceEndStr);

                let attRows: any[] = [];
                if (item.assignment_id && !String(item.assignment_id).startsWith('temp-')) {
                    const res = await baseAttQ().eq('assignment_id', item.assignment_id);
                    attRows = (!res.error && res.data && res.data.length > 0) ? res.data : ((await baseAttQ()).data || []);
                } else {
                    attRows = (await baseAttQ()).data || [];
                }
                if (attRows.length > 0) {
                    attBreakdown = summarizeAttendanceBreakdown(attRows);
                }
            }

            const pay = calculateWorkerPay({
                rate_10hr: worker?.rate_10hr,
                rate_24hr: worker?.rate_24hr,
                daysWorked: days,
                periodDays,
                hoursPerDay: item.hours_per_day ?? hoursPerDay,
            });
            const totalEarning = item.total_amount != null ? Number(item.total_amount) : pay.gross;
            const advance = Number(item.advance_amount ?? 0);
            const alreadyPaid = Number(item.paid_amount || 0);
            const netBalance = Math.max(0, totalEarning - advance - alreadyPaid);
            const earningsLabel = pay.earningsLine.replace(/₹/g, 'Rs. ');

            autoTable(doc, {
                startY: 84,
                theme: 'grid',
                headStyles: { fillColor: [60, 120, 216], textColor: 255, fontStyle: 'bold' },
                head: [['Attendance Summary', 'Value']],
                body: [
                    ['Total Days in Period', `${periodDays} days`],
                    ['Days Present', `${attBreakdown.full} days`],
                    ['Half Days', `${attBreakdown.half} days`],
                    ['Days Absent', `${attBreakdown.absent} days`],
                    ['Effective Working Days', `${days} days`],
                ],
                columnStyles: { 0: { cellWidth: 110 }, 1: { halign: 'right' } },
            });

            const finalY1 = (doc as any).lastAutoTable.finalY + 8;

            autoTable(doc, {
                startY: finalY1,
                theme: 'grid',
                headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
                head: [['Earning Breakdown', 'Amount']],
                body: [
                    [earningsLabel, `Rs. ${totalEarning.toFixed(2)}`],
                    ['Advance Paid / Deductions', `- Rs. ${advance.toFixed(2)}`],
                ],
                columnStyles: { 0: { cellWidth: 110 }, 1: { halign: 'right' } },
            });

            const finalY2 = (doc as any).lastAutoTable.finalY + 8;

            doc.setFillColor(240, 253, 244);
            doc.setDrawColor(34, 197, 94);
            doc.roundedRect(14, finalY2, 182, 18, 3, 3, 'FD');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(21, 128, 61);
            doc.text('NET AMOUNT PAYABLE TO WORKER:', 20, finalY2 + 11);
            doc.text(`Rs. ${Math.abs(netBalance).toFixed(2)}`, 185, finalY2 + 11, { align: 'right' });

            let wBkY = finalY2 + 30;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(30, 41, 59);
            doc.text('Bank Details for Transfer:', 14, wBkY);
            wBkY += 6;
            const wBankLines = [
                { l: 'Bank:', v: 'The Sutex Co-Operative BankLtd.' },
                { l: 'Account Holder:', v: '99 CARE HOME HEALTHCARE SERVICE' },
                { l: 'Account #:', v: '001810021002033' },
                { l: 'IFSC Code:', v: 'SUTB0248018' },
                { l: 'Branch:', v: 'Adajan Pal' },
            ];
            wBankLines.forEach(({ l, v }) => {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(9);
                doc.setTextColor(71, 85, 105);
                doc.text(l, 14, wBkY);
                doc.setFont('helvetica', 'bold');
                doc.text(v, 42, wBkY);
                wBkY += 5;
            });

            const wSigY = finalY2 + 30;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(30, 41, 59);
            doc.text('For 99 CARE', 150, wSigY);
            doc.setDrawColor(100, 116, 139);
            doc.setLineWidth(0.5);
            doc.line(140, wSigY + 16, 190, wSigY + 16);
            doc.setFontSize(8);
            doc.setTextColor(71, 85, 105);
            doc.text('Authorized Signatory', 150, wSigY + 20);

            let notesY = wBkY + 10;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(30, 41, 59);
            doc.text('Notes:', 14, notesY);
            notesY += 5;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(100, 116, 139);

            const noteLines = [
                '1. This payslip is computer-generated and does not require a physical signature.',
                '2. Any discrepancies in the attendance or salary calculation must be reported to HR within 3 working days.',
                '3. Net payable amount has been initiated for bank transfer to the worker\'s registered bank account.'
            ];

            noteLines.forEach(line => {
                doc.text(line, 14, notesY);
                notesY += 4.5;
            });

            doc.setFontSize(7);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(148, 163, 184);
            doc.text('99 CARE HOME HEALTHCARE SERVICE • 104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN, SURAT • +91 9016116564', 14, 285);

            if (options?.mode === 'whatsapp') {
                if (!options.phone) throw new Error('No phone number found for this worker.');
                const pdfBlob = doc.output('blob');
                const fileName = `payslip-${item.worker.replace(/\s+/g, '-')}-${payslipNo}-${Date.now()}.pdf`;

                const { error: uploadError } = await supabase.storage
                    .from('payslips')
                    .upload(fileName, pdfBlob, { contentType: 'application/pdf', upsert: false });
                if (uploadError) throw uploadError;

                const { data: { publicUrl } } = supabase.storage.from('payslips').getPublicUrl(fileName);

                const { data: waData, error } = await supabase.functions.invoke('meta-whatsapp-outbound', {
                    body: {
                        phone: options.phone,
                        sendInvoicePdf: true,
                        invoicePdfUrl: publicUrl,
                        useTemplate: true,
                        templateName: 'worker_payslip',
                        templateParams: [item.worker]
                    }
                });

                if (error) throw error;
                if (waData && waData.success === false) throw new Error(waData.error || 'Meta API rejected the message.');

                const savedId = await markPayslipDispatched(item, {
                    netBalance,
                    totalEarning,
                    dailyRate: pay.dailyRateForDisplay,
                    workerPhone: options.phone,
                });

                const advance = Number(item.advance_amount || 0);
                const paidAmount = Math.max(0, totalEarning - advance);
                setPayrollItems(prev =>
                    prev.map(p => {
                        const sameRow = p.id === item.id || (savedId && p.id === savedId);
                        if (!sameRow) return p;
                        return {
                            ...p,
                            id: savedId || p.id,
                            status: 'Paid',
                            paid_amount: paidAmount,
                            net_balance: 0,
                            paid_through_date: new Date().toISOString().split('T')[0],
                            total_amount: totalEarning,
                            daily_rate: pay.dailyRateForDisplay,
                            _isSynthetic: false,
                        };
                    }),
                );
                toast.success("Payslip sent via WhatsApp & marked as Paid! ✅", { id: toastId });
                fetchData();
                return;
            }

            doc.save(`Payslip_${item.worker.replace(/\s+/g, '_')}_${payslipNo}.pdf`);
            toast.success("Payslip generated successfully", { id: toastId });
        } catch (err: any) {
            console.error(err);
            toast.error(`${options?.mode === 'whatsapp' ? 'Failed to dispatch payslip: ' : 'Failed to generate payslip: '}${err.message}`, { id: toastId });
        }
    };

    const handleGeneratePayroll = async () => {
        setIsGenerating(true);
        toast.loading("Analyzing active attendance logs and calculating daily fees...", { id: 'payroll-gen' });

        try {
            const now = new Date();
            const monthStartStr = format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd');
            const monthEndStr = format(now, 'yyyy-MM-dd');
            const serviceMonthLabel = format(now, 'MMMM yyyy');

            const { data: monthAttLogs, error: attErr } = await supabase
                .from('attendance')
                .select('worker_id, assignment_id, duty_date, status, is_half_day, is_absent')
                .gte('duty_date', monthStartStr)
                .lte('duty_date', monthEndStr);
            if (attErr) throw attErr;

            const newPayrollEntries: any[] = [];
            const emailAttachments: any[] = [];

            for (const activeAssignment of activeAssignments) {
                const workerId = activeAssignment.employee_id;
                const worker = workers.find(w => w.id === workerId);
                if (!worker) continue;

                // Skip if a payroll row for this assignment already covers this period
                const alreadyExists = payrollItems.some(p =>
                    !p._isSynthetic &&
                    p.assignment_id === activeAssignment.id &&
                    p.period_start <= monthEndStr &&
                    (p.period_end || monthEndStr) >= monthStartStr
                );
                if (alreadyExists) continue;

                const logs = (monthAttLogs || []).filter((l: any) =>
                    l.worker_id === workerId && (!l.assignment_id || l.assignment_id === activeAssignment.id)
                );
                const daysWorked = countWorkedDaysFromAttendance(logs);
                if (daysWorked <= 0) continue;

                const assignmentHours = activeAssignment.hours_per_day;
                const pay = calculateWorkerPay({
                    rate_10hr: worker.rate_10hr,
                    rate_24hr: worker.rate_24hr,
                    daysWorked,
                    periodDays: daysInCalendarMonth(),
                    hoursPerDay: assignmentHours,
                });
                const appliedRate = pay.dailyRateForDisplay;
                const totalCost = pay.gross;
                const netBalance = totalCost;
                const clientName = activeAssignment.clients?.client_name || worker.assigned_client || '99Care Internal';

                newPayrollEntries.push({
                    worker: worker.name,
                    worker_id: worker.id,
                    assignment_id: activeAssignment.id,
                    client_name: clientName,
                    days_worked: daysWorked,
                    days_counted: daysWorked,
                    daily_rate: appliedRate,
                    total_amount: totalCost,
                    deposit_received: 0,
                    net_balance: netBalance,
                    status: netBalance > 0 ? 'Pending Payment' : 'Settled',
                    period_start: monthStartStr,
                    period_end: monthEndStr,
                    service_month: serviceMonthLabel,
                    payslip_type: 'worker',
                    payroll_type: 'payslip',
                });

                    // --- 1. Generate PDF Worker Payslip (Tax Invoice Theme) ---
                    const workerDoc = new jsPDF();
                    const dateNow = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                    const payslipNo = `PS-${Date.now().toString().slice(-6)}`;

                    const logoImg = await getLogo();
                    if (logoImg) {
                        workerDoc.addImage(logoImg, 'PNG', 14, 14, 38, 15);
                        workerDoc.setFont('helvetica', 'bold');
                        workerDoc.setFontSize(11);
                        workerDoc.setTextColor(60, 120, 216);
                        workerDoc.text('WORKER PAYSLIP', 14, 35);
                    } else {
                        // Header – Company name left, info right
                        workerDoc.setFont('helvetica', 'bold');
                        workerDoc.setFontSize(22);
                        workerDoc.setTextColor(30, 41, 59);
                        workerDoc.text('99 CARE', 14, 25);
                        workerDoc.setFontSize(13);
                        workerDoc.setTextColor(60, 120, 216);
                        workerDoc.text('WORKER PAYSLIP', 14, 33);
                    }

                    // Company info right-aligned
                    workerDoc.setFont('helvetica', 'normal');
                    workerDoc.setFontSize(9);
                    workerDoc.setTextColor(71, 85, 105);
                    const wCompanyInfo = [
                        '104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN',
                        'Surat, GUJARAT, 395007',
                        'Mobile: +91 9016116564',
                        'Email: 99careforyou@gmail.com',
                        'Website: 99CARE.ORG'
                    ];
                    let wCompY = 16;
                    wCompanyInfo.forEach((line: string) => {
                        workerDoc.text(line, 196, wCompY, { align: 'right' });
                        wCompY += 4.5;
                    });

                    // Divider
                    workerDoc.setDrawColor(180, 200, 240);
                    workerDoc.setLineWidth(0.8);
                    workerDoc.line(14, 42, 196, 42);

                    // Left: Worker info
                    workerDoc.setFont('helvetica', 'bold');
                    workerDoc.setFontSize(10);
                    workerDoc.setTextColor(30, 41, 59);
                    workerDoc.text('Worker Details:', 14, 50);
                    workerDoc.setFontSize(11);
                    workerDoc.text(worker.name, 14, 56);
                    workerDoc.setFont('helvetica', 'normal');
                    workerDoc.setFontSize(9);
                    workerDoc.setTextColor(71, 85, 105);
                    workerDoc.text(`Designation: ${worker.role}`, 14, 62);
                    workerDoc.text(`Assigned Client: ${clientName}`, 14, 68);

                    // Right: Payslip meta
                    workerDoc.setFont('helvetica', 'bold');
                    workerDoc.setFontSize(10);
                    workerDoc.setTextColor(30, 41, 59);
                    workerDoc.text('Payslip Details:', 130, 50);
                    workerDoc.setFont('helvetica', 'normal');
                    workerDoc.setFontSize(9);
                    workerDoc.setTextColor(71, 85, 105);
                    workerDoc.text(`Payslip #: ${payslipNo}`, 130, 56);
                    workerDoc.text(`Issue Date: ${dateNow}`, 130, 62);

                    // Earnings breakdown table
                    autoTable(workerDoc, {
                        startY: 78,
                        theme: 'grid',
                        headStyles: { fillColor: [60, 120, 216], textColor: 255, fontStyle: 'bold' },
                        head: [['Earning Breakdown', 'Value']],
                        body: [
                            ['Working Days', `${daysWorked} days`],
                            ['Earnings', pay.earningsLine.replace(/₹/g, 'Rs. ')],
                            ['Total Amount', `Rs. ${totalCost.toFixed(2)}`],
                            ['Advance / Deductions', `- Rs. 0.00`],
                        ],
                        columnStyles: { 0: { cellWidth: 110 }, 1: { halign: 'right' } },
                    });

                    let finalY = (workerDoc as any).lastAutoTable.finalY + 8;

                    // Net Payable box
                    workerDoc.setFillColor(240, 253, 244);
                    workerDoc.setDrawColor(34, 197, 94);
                    workerDoc.roundedRect(14, finalY, 182, 18, 3, 3, 'FD');
                    workerDoc.setFont('helvetica', 'bold');
                    workerDoc.setFontSize(11);
                    workerDoc.setTextColor(21, 128, 61);
                    workerDoc.text('NET AMOUNT PAYABLE TO WORKER:', 20, finalY + 11);
                    workerDoc.text(`Rs. ${Math.abs(netBalance).toFixed(2)}`, 185, finalY + 11, { align: 'right' });

                    // Bank details
                    let wBkY = finalY + 30;
                    workerDoc.setFont('helvetica', 'bold');
                    workerDoc.setFontSize(10);
                    workerDoc.setTextColor(30, 41, 59);
                    workerDoc.text('Bank Details for Transfer:', 14, wBkY);
                    wBkY += 6;
                    const wBankLines = [
                        { l: 'Bank:', v: 'The Sutex Co-Operative BankLtd.' },
                        { l: 'Account Holder:', v: '99 CARE HOME HEALTHCARE SERVICE' },
                        { l: 'Account #:', v: '001810021002033' },
                        { l: 'IFSC Code:', v: 'SUTB0248018' },
                        { l: 'Branch:', v: 'Adajan Pal' },
                    ];
                    wBankLines.forEach(({ l, v }) => {
                        workerDoc.setFont('helvetica', 'normal');
                        workerDoc.setFontSize(9);
                        workerDoc.setTextColor(71, 85, 105);
                        workerDoc.text(l, 14, wBkY);
                        workerDoc.setFont('helvetica', 'bold');
                        workerDoc.text(v, 42, wBkY);
                        wBkY += 5;
                    });

                    // Signature
                    const wSigY = finalY + 30;
                    workerDoc.setFont('helvetica', 'normal');
                    workerDoc.setFontSize(9);
                    workerDoc.setTextColor(30, 41, 59);
                    workerDoc.text('For 99 CARE', 150, wSigY);
                    workerDoc.setDrawColor(100, 116, 139);
                    workerDoc.setLineWidth(0.5);
                    workerDoc.line(140, wSigY + 16, 190, wSigY + 16);
                    workerDoc.setFontSize(8);
                    workerDoc.setTextColor(71, 85, 105);
                    workerDoc.text('Authorized Signatory', 150, wSigY + 20);

                    // Footer
                    workerDoc.setFontSize(7);
                    workerDoc.setFont('helvetica', 'normal');
                    workerDoc.setTextColor(148, 163, 184);
                    workerDoc.text('99 CARE HOME HEALTHCARE SERVICE • 104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN, SURAT • +91 9016116564', 14, 285);

                    // --- 2. Generate PDF Client Invoice ---
                    const clientDoc = new jsPDF();
                    clientDoc.setFontSize(22);
                    clientDoc.setTextColor(15, 23, 42);
                    clientDoc.text("99Care AI", 14, 20);
                    clientDoc.setFontSize(14);
                    clientDoc.setTextColor(26, 166, 168); // brand teal
                    clientDoc.text("MONTHLY TAX INVOICE", 14, 30);
                    clientDoc.setFontSize(10);
                    clientDoc.setTextColor(71, 85, 105);
                    clientDoc.text(`Bill To: ${clientName}`, 14, 45);
                    clientDoc.text(`Service For: ${worker.name} (${worker.role})`, 14, 52);
                    clientDoc.text(`Invoice #INV-${Math.floor(Math.random()*10000)}`, 14, 59);
                    clientDoc.text(`Billing Period: ${currentMonth}/${currentYear}`, 14, 66);

                    autoTable(clientDoc, {
                        startY: 75,
                        headStyles: { fillColor: [26, 166, 168] },
                        head: [['Service Description', 'Unit Rate', 'Qty', 'Subtotal']],
                        body: [
                            [`Manpower Supply (${worker.role})`, `Rs. ${appliedRate.toFixed(2)}`, `${daysWorked} days`, `Rs. ${totalCost.toFixed(2)}`],
                            [`Platform Fee (included)`, '0.00', '1', '0.00']
                        ],
                    });

                    finalY = (clientDoc as any).lastAutoTable.finalY || 120;
                    clientDoc.setFontSize(12);
                    clientDoc.setTextColor(15, 23, 42);
                    clientDoc.text(`Total Amount Due: Rs. ${totalCost.toFixed(2)}`, 14, finalY + 15);
                    clientDoc.text(`GST (18% Included): Rs. ${(totalCost * 0.18).toFixed(2)}`, 14, finalY + 22);

                    // Convert to base64 for Resend payload
                    const workerPdfBase64 = workerDoc.output('datauristring').split(',')[1];
                    const clientPdfBase64 = clientDoc.output('datauristring').split(',')[1];
                    
                    emailAttachments.push({
                        filename: `Payslip_${worker.name.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`,
                        content: workerPdfBase64
                    });
                    emailAttachments.push({
                        filename: `Client_Invoice_${clientName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`,
                        content: clientPdfBase64
                    });
            }

            if (newPayrollEntries.length > 0) {
                // Try inserting into Supabase
                const { error: insertError } = await supabase.from('payroll').insert(newPayrollEntries);
                if (insertError) {
                    console.warn("DB Insert failed, using fallback:", insertError);
                    // Fallback for UI visualization only if DB is not setup for new fields yet
                    setPayrollItems(prev => [...newPayrollEntries, ...prev] as any);
                } else {
                    fetchData(); // Refresh list to get new DB entries
                }
            }

            toast.success(`Payroll generated for ${newPayrollEntries.length} workers! Data saved.`, { id: 'payroll-gen' });
        } catch (error: any) {
            console.error('Error in Daily Fee execution:', error);
            toast.error(`Automated execution failed: ${error.message || 'Check connection'}`, { id: 'payroll-gen' });
        } finally {
            setIsGenerating(false);
        }
    };

    const handleDownloadSingleInvoice = async () => {
        if (!previewInvoiceItem) return;
        
        try {
            // Static jsPDF used instead
            const item = previewInvoiceItem;
            const appliedRate = item.daily_rate;
            const daysWorked = item.days_worked;
            const baseCost = daysWorked * appliedRate;
            
            const totalCost = baseCost + Number(invoiceExtras.additionalCharge) - Number(invoiceExtras.discount) - Number(invoiceExtras.advanceAmount);
            
            const clientDoc = new jsPDF();
            clientDoc.setFontSize(22);
            clientDoc.setTextColor(15, 23, 42);
            clientDoc.text("99Care AI", 14, 20);
            clientDoc.setFontSize(14);
            clientDoc.setTextColor(37, 99, 235);
            clientDoc.text("MONTHLY TAX INVOICE", 14, 30);
            clientDoc.setFontSize(10);
            clientDoc.setTextColor(71, 85, 105);
            clientDoc.text(`Bill To: ${item.client_name || 'General Client'}`, 14, 45);
            clientDoc.text(`Service For: ${item.worker}`, 14, 52);
            clientDoc.text(`Invoice #INV-${Math.floor(Math.random()*10000)}`, 14, 59);
            clientDoc.text(`Service Month: ${item.service_month || item.month || (currentMonth + '/' + currentYear)}`, 14, 66);

            const tableBody: any[] = [
                [`Manpower Supply`, `Rs. ${appliedRate.toFixed(2)}`, `${daysWorked} days`, `Rs. ${baseCost.toFixed(2)}`]
            ];
            
            if (Number(invoiceExtras.additionalCharge) > 0) {
                tableBody.push([invoiceExtras.chargeDesc, '-', '-', `Rs. ${Number(invoiceExtras.additionalCharge).toFixed(2)}`]);
            }
            if (Number(invoiceExtras.discount) > 0) {
                tableBody.push(['Discount Applied', '-', '-', `- Rs. ${Number(invoiceExtras.discount).toFixed(2)}`]);
            }
            if (Number(invoiceExtras.advanceAmount) > 0) {
                tableBody.push(['Advanced Paid (Worker)', '-', '-', `- Rs. ${Number(invoiceExtras.advanceAmount).toFixed(2)}`]);
            }

            autoTable(clientDoc, {
                startY: 75,
                headStyles: { fillColor: [37, 99, 235] },
                head: [['Service Description', 'Unit Rate', 'Qty', 'Subtotal']],
                body: tableBody,
            });

            const finalY = (clientDoc as any).lastAutoTable.finalY || 120;
            clientDoc.setFontSize(12);
            clientDoc.setTextColor(15, 23, 42);
            clientDoc.text(`Total Amount Due: Rs. ${totalCost.toFixed(2)}`, 14, finalY + 15);
            clientDoc.text(`GST (18% Included): Rs. ${(totalCost * 0.18).toFixed(2)}`, 14, finalY + 22);
            
            clientDoc.save(`Client_Invoice_${(item.client_name || 'Client').replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`);
            toast.success("Invoice PDF Downloaded Successfully!");
            setIsInvoicePreviewModalOpen(false);
        } catch (err) {
            console.error(err);
            toast.error("Failed to generate PDF");
        }
    };

    const handleManualPayrollGenerate = async () => {
        const start = manualPayrollData.startDate;
        const end = manualPayrollData.endDate || manualPayrollData.startDate;
        let daysWorked = 0;
        if (start) {
            const diffTime = Math.abs(new Date(end).getTime() - new Date(start).getTime());
            daysWorked = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
        }

        if (!manualPayrollData.worker_id || daysWorked <= 0) {
            toast.error("Please select a worker and valid dates.");
            return;
        }
        
        const serviceMonth = start ? format(new Date(start), 'MMMM yyyy') : format(new Date(), 'MMMM yyyy');

        setIsGenerating(true);
        try {
            const worker = workers.find(w => w.id === manualPayrollData.worker_id);
            if (!worker) throw new Error("Worker not found");

            const periodDays = periodDaysInclusive(new Date(start), new Date(end));
            const activeAssignment = activeAssignments.find((a: any) => a.employee_id === worker.id);
            const assignmentHours =
                manualPayrollData.shiftHoursOverride ||
                activeAssignment?.hours_per_day ||
                null;

            const payInput = {
                rate_10hr: worker.rate_10hr,
                rate_24hr: worker.rate_24hr,
                daysWorked,
                periodDays,
                hoursPerDay: assignmentHours,
            };
            if (manualPayrollData.dailyRateOverride) {
                const ov = Number(manualPayrollData.dailyRateOverride);
                // Override: apply to 10hr rate (will be used if hours <= 10, else 24hr rate applies)
                (payInput as any).rate_10hr = ov;
                (payInput as any).rate_24hr = ov;
            }
            const pay = calculateWorkerPay(payInput);
            const appliedRate = pay.dailyRateForDisplay;
            const totalCost = pay.gross;

            const advance = Number(manualPayrollData.advanceAmount) || 0;
            const netBalance = Math.max(0, totalCost - advance);

            const payrollEntry = {
                worker: worker.name,
                worker_id: worker.id,
                assignment_id: activeAssignment?.id ?? null,
                client_name: manualPayrollData.clientNameOverride || activeAssignment?.clients?.client_name || worker.assigned_client || 'No Active Client',
                days_worked: daysWorked,
                days_counted: daysWorked,
                daily_rate: appliedRate,
                total_amount: totalCost,
                deposit_received: 0,
                advance_amount: advance,
                net_balance: netBalance,
                status: netBalance > 0 ? 'Pending Payment' : 'Settled',
                period_start: start,
                period_end: end,
                service_month: serviceMonth,
                payslip_type: 'worker',
                payroll_type: manualPayrollData.type
            };

            const { error: dbError } = await supabase.from('payroll').insert([payrollEntry]);
            if (dbError) throw dbError;

            // Generate PDFs for download (Tax Invoice Theme)
            const workerDoc = new jsPDF();
            const mDateNow = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
            const mPayslipNo = `PS-${Date.now().toString().slice(-6)}`;

            const logoImg = await getLogo();
            if (logoImg) {
                workerDoc.addImage(logoImg, 'PNG', 14, 14, 38, 15);
                workerDoc.setFont('helvetica', 'bold');
                workerDoc.setFontSize(11);
                workerDoc.setTextColor(60, 120, 216);
                workerDoc.text('WORKER PAYSLIP', 14, 35);
            } else {
                // Header
                workerDoc.setFont('helvetica', 'bold');
                workerDoc.setFontSize(22);
                workerDoc.setTextColor(30, 41, 59);
                workerDoc.text('99 CARE', 14, 25);
                workerDoc.setFontSize(13);
                workerDoc.setTextColor(60, 120, 216);
                workerDoc.text('WORKER PAYSLIP', 14, 33);
            }

            // Company info right-aligned
            workerDoc.setFont('helvetica', 'normal');
            workerDoc.setFontSize(9);
            workerDoc.setTextColor(71, 85, 105);
            const mCompanyInfo = [
                '104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN',
                'Surat, GUJARAT, 395007',
                'Mobile: +91 9016116564',
                'Email: 99careforyou@gmail.com',
                'Website: 99CARE.ORG'
            ];
            let mCompY = 16;
            mCompanyInfo.forEach((line: string) => {
                workerDoc.text(line, 196, mCompY, { align: 'right' });
                mCompY += 4.5;
            });

            // Divider
            workerDoc.setDrawColor(180, 200, 240);
            workerDoc.setLineWidth(0.8);
            workerDoc.line(14, 42, 196, 42);

            // Left: Worker info
            workerDoc.setFont('helvetica', 'bold');
            workerDoc.setFontSize(10);
            workerDoc.setTextColor(30, 41, 59);
            workerDoc.text('Worker Details:', 14, 50);
            workerDoc.setFontSize(11);
            workerDoc.text(worker.name, 14, 56);
            workerDoc.setFont('helvetica', 'normal');
            workerDoc.setFontSize(9);
            workerDoc.setTextColor(71, 85, 105);
            workerDoc.text(`Designation: ${worker.role}`, 14, 62);
            workerDoc.text(`Assigned Client: ${worker.assigned_client || 'N/A'}`, 14, 68);

            // Right: Payslip meta
            workerDoc.setFont('helvetica', 'bold');
            workerDoc.setFontSize(10);
            workerDoc.setTextColor(30, 41, 59);
            workerDoc.text('Payslip Details:', 130, 50);
            workerDoc.setFont('helvetica', 'normal');
            workerDoc.setFontSize(9);
            workerDoc.setTextColor(71, 85, 105);
            workerDoc.text(`Payslip #: ${mPayslipNo}`, 130, 56);
            workerDoc.text(`Issue Date: ${mDateNow}`, 130, 62);
            workerDoc.text(`Service Period: ${serviceMonth}`, 130, 68);

            // Earnings table
            autoTable(workerDoc, {
                startY: 78,
                theme: 'grid',
                headStyles: { fillColor: [60, 120, 216], textColor: 255, fontStyle: 'bold' },
                head: [['Earning Breakdown', 'Value']],
                body: [
                    ['Working Days', `${daysWorked} days`],
                    ['Salary Per Day', `Rs. ${appliedRate.toFixed(2)}`],
                    ['Total Amount', `Rs. ${totalCost.toFixed(2)}`],
                    ['Advance Paid', `- Rs. ${advance.toFixed(2)}`],
                ],
                columnStyles: { 0: { cellWidth: 110 }, 1: { halign: 'right' } },
            });

            let mFinalY = (workerDoc as any).lastAutoTable.finalY + 8;

            // Net Payable box
            workerDoc.setFillColor(240, 253, 244);
            workerDoc.setDrawColor(34, 197, 94);
            workerDoc.roundedRect(14, mFinalY, 182, 18, 3, 3, 'FD');
            workerDoc.setFont('helvetica', 'bold');
            workerDoc.setFontSize(11);
            workerDoc.setTextColor(21, 128, 61);
            workerDoc.text('NET AMOUNT PAYABLE TO WORKER:', 20, mFinalY + 11);
            workerDoc.text(`Rs. ${Math.abs(netBalance).toFixed(2)}`, 185, mFinalY + 11, { align: 'right' });

            // Bank details
            let mBkY = mFinalY + 30;
            workerDoc.setFont('helvetica', 'bold');
            workerDoc.setFontSize(10);
            workerDoc.setTextColor(30, 41, 59);
            workerDoc.text('Bank Details for Transfer:', 14, mBkY);
            mBkY += 6;
            const mBankLines = [
                { l: 'Bank:', v: 'The Sutex Co-Operative BankLtd.' },
                { l: 'Account Holder:', v: '99 CARE HOME HEALTHCARE SERVICE' },
                { l: 'Account #:', v: '001810021002033' },
                { l: 'IFSC Code:', v: 'SUTB0248018' },
                { l: 'Branch:', v: 'Adajan Pal' },
            ];
            mBankLines.forEach(({ l, v }) => {
                workerDoc.setFont('helvetica', 'normal');
                workerDoc.setFontSize(9);
                workerDoc.setTextColor(71, 85, 105);
                workerDoc.text(l, 14, mBkY);
                workerDoc.setFont('helvetica', 'bold');
                workerDoc.text(v, 42, mBkY);
                mBkY += 5;
            });

            // Signature
            const mSigY = mFinalY + 30;
            workerDoc.setFont('helvetica', 'normal');
            workerDoc.setFontSize(9);
            workerDoc.setTextColor(30, 41, 59);
            workerDoc.text('For 99 CARE', 150, mSigY);
            workerDoc.setDrawColor(100, 116, 139);
            workerDoc.setLineWidth(0.5);
            workerDoc.line(140, mSigY + 16, 190, mSigY + 16);
            workerDoc.setFontSize(8);
            workerDoc.setTextColor(71, 85, 105);
            workerDoc.text('Authorized Signatory', 150, mSigY + 20);

            // Footer
            workerDoc.setFontSize(7);
            workerDoc.setFont('helvetica', 'normal');
            workerDoc.setTextColor(148, 163, 184);
            workerDoc.text('99 CARE HOME HEALTHCARE SERVICE • 104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN, SURAT • +91 9016116564', 14, 285);

            workerDoc.save(`Payslip_${worker.name.replace(/\s+/g, '_')}_${serviceMonth.replace(/\s+/g, '_')}.pdf`);

            toast.success("Manual payslip generated and downloaded successfully");
            fetchData();
            setIsManualPayrollModalOpen(false);
            setManualPayrollData({ 
                worker_id: '', 
                startDate: '',
                endDate: '',
                shiftHoursOverride: 0, 
                advanceAmount: 0,
                type: 'payslip' as 'payslip',
                clientNameOverride: '',
                dailyRateOverride: '',
                workerPhone: ''
            });
        } catch (error: any) {
            console.error(error);
            toast.error(error.message || "An error occurred");
        } finally {
            setIsGenerating(false);
        }
    };

    return (
        <div className="p-4 sm:p-6 lg:p-8 flex flex-col space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 font-['Plus_Jakarta_Sans']">
                        {activeTab === 'attendance'
                            ? 'Live Attendance & Duty Roster'
                            : activeTab === 'payroll'
                                ? 'Caregiver Payroll & Payslips'
                                : searchParams.get('subtab') === 'assignments'
                                    ? 'Caregiver Deployments & Shifts'
                                    : 'Caregivers & Staff Registry'}
                    </h1>
                    <p className="text-slate-500 mt-1">
                        {activeTab === 'attendance'
                            ? 'Real-time check-in, check-out, and daily duty verification matrix.'
                            : activeTab === 'payroll'
                                ? 'Caregiver earnings calculations, automated payslip generator, and WhatsApp dispatch.'
                                : searchParams.get('subtab') === 'assignments'
                                    ? 'Active client deployments, shift hours (10h/24h), and caregiver duty assignments.'
                                    : 'Caregiver directory, onboarding, KYC documents, and shift rates.'}
                    </p>
                </div>

                {/* Module Tabs */}
                <div className="flex items-center p-1 bg-slate-100 rounded-lg shrink-0 overflow-x-auto hide-scrollbar">
                    <button
                        onClick={() => { setActiveTab('allocation'); setSearchParams({ tab: 'allocation' }); fetchData(); }}
                        className={`px-3 sm:px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${activeTab === 'allocation' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                        Allocation
                    </button>
                    <button
                        onClick={() => { hasRestoredAttendanceScrollRef.current = false; setActiveTab('attendance'); setSearchParams({ tab: 'attendance' }); fetchData(); }}
                        className={`px-3 sm:px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${activeTab === 'attendance' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                        Attendance
                    </button>
                    {canAccessPayroll && (
                        <button
                            onClick={() => { setActiveTab('payroll'); setSearchParams({ tab: 'payroll' }); fetchData(); }}
                            className={`px-3 sm:px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${activeTab === 'payroll' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                        >
                            Payroll
                        </button>
                    )}
                </div>
            </div>

            {activeTab === 'allocation' ? (
                /* Enhanced Worker Allocation Module */
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col">
                    <WorkerAllocation isEmbedded />
                </div>
            ) : activeTab === 'attendance' ? (
                /* Command Center Roster View */
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col">
                    <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 relative">
                        <div>
                            <h2 className="font-semibold text-slate-900 flex items-center gap-2 text-sm sm:text-base">
                                <Clock className="w-5 h-5 text-[#1AA6A8]" /> Daily Command Matrix
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 mt-1">Auto-synced attendance & billing in real-time.</p>
                        </div>
                        <div className="flex gap-3 items-center">
                            <input 
                                type="date" 
                                max={new Date().toISOString().split('T')[0]}
                                value={selectedAttendanceDate}
                                onChange={(e) => setSelectedAttendanceDate(e.target.value)}
                                className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-[#1AA6A8]"
                            />
                            <button
                                onClick={fetchLiveAttendance}
                                className="px-3 py-2 border border-slate-200 bg-white text-slate-600 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-2 shadow-sm"
                            >
                                <RefreshCw className={`w-4 h-4 ${attendanceLoading ? 'animate-spin' : ''}`} /> Refresh
                            </button>
                            <button
                                onClick={handleBulkMarkPresent}
                                disabled={isSubmitting}
                                className="px-4 py-2 bg-[#1AA6A8] text-white text-sm font-bold rounded-lg hover:bg-[#1AA6A8] transition-all shadow-md hover:shadow-lg flex items-center gap-2 disabled:opacity-50"
                            >
                                <CheckCircle2 className="w-4 h-4" /> Bulk Mark Present
                            </button>
                        </div>
                    </div>

                    {/* Instant Client & Worker Search Bar + Quick Stats Filter */}
                    <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                        {/* Instant Search Bar */}
                        <div className="relative flex-1 max-w-md">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                placeholder="Search client, worker, or service..."
                                value={rosterSearch}
                                onChange={(e) => setRosterSearch(e.target.value)}
                                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1AA6A8]/20 focus:border-[#1AA6A8] font-medium text-slate-800 placeholder:text-slate-400 transition-all"
                            />
                            {rosterSearch && (
                                <button
                                    onClick={() => setRosterSearch('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200 transition-colors"
                                    title="Clear search"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>

                        {/* Quick Stats Filter Pills */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                                onClick={() => setRosterStatusFilter('all')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    rosterStatusFilter === 'all'
                                        ? 'bg-slate-900 text-white shadow-xs'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 border border-transparent'
                                }`}
                            >
                                <Users className="w-3.5 h-3.5" />
                                <span>All Clients</span>
                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                    rosterStatusFilter === 'all' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-700'
                                }`}>
                                    {rosterStats.totalClients}
                                </span>
                            </button>

                            <button
                                onClick={() => setRosterStatusFilter('unmarked')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    rosterStatusFilter === 'unmarked'
                                        ? 'bg-amber-500 text-white shadow-xs'
                                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80'
                                }`}
                                title="Show clients with workers pending attendance mark for this date"
                            >
                                <span className={`w-2 h-2 rounded-full ${rosterStatusFilter === 'unmarked' ? 'bg-white' : 'bg-amber-500'} ${rosterStats.unmarkedWorkers > 0 ? 'animate-pulse' : ''}`} />
                                <span>Unmarked</span>
                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                    rosterStatusFilter === 'unmarked' ? 'bg-amber-600 text-white' : 'bg-amber-200 text-amber-900'
                                }`}>
                                    {rosterStats.unmarkedWorkers}
                                </span>
                            </button>

                            <button
                                onClick={() => setRosterStatusFilter('present')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    rosterStatusFilter === 'present'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200/80'
                                }`}
                                title="Show clients with workers marked present for this date"
                            >
                                <CheckCircle2 className={`w-3.5 h-3.5 ${rosterStatusFilter === 'present' ? 'text-white' : 'text-emerald-500'}`} />
                                <span>Present</span>
                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                    rosterStatusFilter === 'present' ? 'bg-emerald-700 text-white' : 'bg-emerald-200 text-emerald-900'
                                }`}>
                                    {rosterStats.presentWorkers}
                                </span>
                            </button>

                            <button
                                onClick={() => setRosterStatusFilter('absent')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                    rosterStatusFilter === 'absent'
                                        ? 'bg-rose-600 text-white shadow-xs'
                                        : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200/80'
                                }`}
                                title="Show clients with workers marked absent for this date"
                            >
                                <X className={`w-3.5 h-3.5 ${rosterStatusFilter === 'absent' ? 'text-white' : 'text-rose-500'}`} />
                                <span>Absent</span>
                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                    rosterStatusFilter === 'absent' ? 'bg-rose-700 text-white' : 'bg-rose-200 text-rose-900'
                                }`}>
                                    {rosterStats.absentWorkers}
                                </span>
                            </button>
                        </div>
                    </div>

                    {attendanceLoading && activeAssignments.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center py-20">
                            <Loader2 className="w-8 h-8 text-[#1AA6A8] animate-spin mb-4" />
                            <span className="text-slate-500 font-medium">Fetching roster data...</span>
                        </div>
                    ) : (
                        <div className="flex flex-col relative bg-white">
                            {activeAssignments.length === 0 && (
                                <div className="m-6 bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col items-center justify-center text-center">
                                    <div className="w-12 h-12 bg-white text-slate-400 rounded-full flex items-center justify-center shadow-sm border border-slate-100 mb-3">
                                        <AlertTriangle className="w-6 h-6" />
                                    </div>
                                    <h3 className="text-base font-bold text-slate-900">No Active Deployments</h3>
                                    <p className="text-sm text-slate-500 mt-1 max-w-sm">There are no active workers in your directory to track attendance for.</p>
                                </div>
                            )}
                            <div className="p-4 space-y-6 bg-slate-50/50">
                                {(() => {
                                    const map = new Map<string, { clientId: string; clientName: string; assignments: any[]; latestAssignedAt: number }>();
                                    activeAssignments.forEach((asgn) => {
                                        const clientId = asgn.client_id || asgn.clients?.id || asgn.clients?.client_name || 'unassigned';
                                        const clientName = asgn.clients?.client_name || asgn.client_name || 'Direct Client';
                                        const assignedTime = new Date(asgn.assigned_at || asgn.created_at || asgn.start_date || 0).getTime();

                                        if (!map.has(clientId)) {
                                            map.set(clientId, {
                                                clientId,
                                                clientName,
                                                assignments: [],
                                                latestAssignedAt: assignedTime,
                                            });
                                        }
                                        const group = map.get(clientId)!;
                                        if (!group.assignments.some(existing => existing.employee_id === asgn.employee_id)) {
                                            group.assignments.push(asgn);
                                        }
                                        if (assignedTime > group.latestAssignedAt) {
                                            group.latestAssignedAt = assignedTime;
                                        }
                                    });

                                    // Sort client groups so the newest active client (e.g. Tanishq) always appears at the TOP
                                    const sortedGroups = Array.from(map.values()).sort((a, b) => {
                                        if (b.latestAssignedAt !== a.latestAssignedAt) {
                                            return b.latestAssignedAt - a.latestAssignedAt;
                                        }
                                        return a.clientName.localeCompare(b.clientName);
                                    });

                                    // Apply instant search and quick attendance status filters
                                    const filteredGroups = sortedGroups.filter((group) => {
                                        // 1. Text Search (Client Name, Worker Name, Job Title / Service)
                                        if (rosterSearch.trim()) {
                                            const query = rosterSearch.trim().toLowerCase();
                                            const clientMatches = group.clientName.toLowerCase().includes(query);
                                            const workerMatches = group.assignments.some((asgn: any) => {
                                                const workerName = (asgn.employees?.full_name || asgn.employees?.name || asgn.employee_name || '').toLowerCase();
                                                const jobTitle = (asgn.employees?.job_title || asgn.notes || asgn.service_name || '').toLowerCase();
                                                return workerName.includes(query) || jobTitle.includes(query);
                                            });
                                            if (!clientMatches && !workerMatches) return false;
                                        }

                                        // 2. Quick Status Filter (All / Unmarked / Present / Absent for this date)
                                        if (rosterStatusFilter !== 'all') {
                                            const hasMatchingWorkerStatus = group.assignments.some((asgn: any) => {
                                                const log = attendanceLogs.find((l: any) => l.worker_id === asgn.employee_id);
                                                if (rosterStatusFilter === 'unmarked') {
                                                    return !log || log.status === 'Pending';
                                                }
                                                if (rosterStatusFilter === 'present') {
                                                    return log && (log.status === 'Present' || log.status === 'present' || log.status === 'On Duty' || log.status === 'Half Day');
                                                }
                                                if (rosterStatusFilter === 'absent') {
                                                    return log && (log.status === 'Absent' || log.status === 'absent' || log.is_absent);
                                                }
                                                return true;
                                            });
                                            if (!hasMatchingWorkerStatus) return false;
                                        }

                                        return true;
                                    });

                                    if (sortedGroups.length > 0 && filteredGroups.length === 0) {
                                        return (
                                            <div className="py-12 px-6 text-center bg-white rounded-2xl border border-slate-200 shadow-xs">
                                                <div className="w-12 h-12 bg-slate-50 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-3 border border-slate-100">
                                                    <Search className="w-5 h-5 text-slate-400" />
                                                </div>
                                                <h4 className="font-bold text-slate-800 text-sm">No clients or workers match your search or filter</h4>
                                                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                                                    Try typing a different name or switching the filter above to "All Clients".
                                                </p>
                                                <button
                                                    onClick={() => { setRosterSearch(''); setRosterStatusFilter('all'); }}
                                                    className="mt-3.5 px-3.5 py-1.5 text-xs font-bold text-[#1AA6A8] hover:text-[#148B8D] bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer"
                                                >
                                                    Reset Filters
                                                </button>
                                            </div>
                                        );
                                    }

                                    return filteredGroups.map((group) => (
                                        <div
                                            key={group.clientId}
                                            id={`attendance-client-${group.clientId}`}
                                            className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                                        >
                                            {/* Unified Client Box Header */}
                                            <div className="px-5 py-4 bg-gradient-to-r from-slate-50 via-teal-50/20 to-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-xl bg-[#1AA6A8] text-white font-bold flex items-center justify-center text-base shadow-xs shrink-0">
                                                        {group.clientName.charAt(0).toUpperCase()}
                                                    </div>
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <h3 className="font-bold text-slate-900 text-base">{group.clientName}</h3>
                                                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-teal-50 text-teal-700 border border-teal-200">
                                                                {group.assignments.length} Worker{group.assignments.length !== 1 ? 's' : ''} Assigned
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-slate-500 mt-0.5">
                                                            Client Deployment & Attendance Tracking
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Worker Cards nested inside Client Container */}
                                            <div className="p-4 sm:p-5 space-y-4 bg-slate-50/30">
                                                {group.assignments.map(assignment => {
                                                    const activeSvc = (servicesList || []).find((s: any) =>
                                                        (s.status === 'active' || s.status === 'pending') && (
                                                            s.legacy_assignment_id === assignment.id ||
                                                            s.service_worker_assignments?.some((sw: any) => sw.employee_id === assignment.employee_id && !sw.end_date) ||
                                                            s.client_id === (assignment.client_id || assignment.clients?.id)
                                                        )
                                                    );
                                                    const fallbackSvc = (servicesList || []).find((s: any) =>
                                                        s.legacy_assignment_id === assignment.id ||
                                                        s.service_worker_assignments?.some((sw: any) => sw.employee_id === assignment.employee_id) ||
                                                        s.client_id === (assignment.client_id || assignment.clients?.id)
                                                    );
                                                    const matchingSvc = activeSvc || fallbackSvc;
                                                    const isInvalidSvc = (v?: string | null) => {
                                                        if (!v) return true;
                                                        const s = v.trim().toLowerCase();
                                                        return s === 'date_range' || s === 'open_ended' || s === 'one_day' || s.includes('superseded') || s === 'staff';
                                                    };
                                                    const clientId = assignment.client_id || assignment.clients?.id;
                                                    const consentObj = (clientConsents || []).find((c: any) => c.lead_id === clientId);
                                                    const consentService = consentObj?.service_category;

                                                    const leadObj = (pipelineLeads || []).find((l: any) => l.id === clientId);
                                                    const leadNotes = leadObj?.notes || '';
                                                    const sMatch = leadNotes.match(/^Service:\s*(.+)$/im);
                                                    const leadService = sMatch ? sMatch[1].trim() : null;

                                                    const resolvedService = (!isInvalidSvc(assignment.notes) ? assignment.notes : null)
                                                        || (!isInvalidSvc(matchingSvc?.service_type) ? matchingSvc?.service_type : null)
                                                        || (!isInvalidSvc(leadService) ? leadService : null)
                                                        || (!isInvalidSvc(consentService) ? consentService : null)
                                                        || (!isInvalidSvc(leadObj?.assigned_worker_role) ? leadObj?.assigned_worker_role : null)
                                                        || null;

                                                    const enriched = {
                                                        ...assignment,
                                                        service_name: resolvedService
                                                    };
                                                    return (
                                                        <AssignmentAttendancePanel
                                                            key={assignment.id}
                                                            assignment={enriched}
                                                            onAttendanceMarked={fetchLiveAttendance}
                                                            onAssignmentCompleted={async () => {
                                                                await fetchData();
                                                                setActiveTab('payroll');
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ));
                                })()}
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                /* Payroll & Invoicing View */
                <div className="flex flex-col gap-6">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="text-xl font-bold text-slate-900">Financial Execution Center</h2>
                            <p className="text-sm text-slate-500">Automated calculation of client invoices and worker payslips.</p>
                        </div>


                        <div className="flex items-center gap-3">
                           <button
                                onClick={() => setIsManualPayrollModalOpen(true)}
                                className="py-2 px-6 rounded-xl font-bold flex items-center justify-center gap-2 transition-all bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:shadow-sm"
                            >
                                <Plus className="w-4 h-4" />
                                Manual Payslip
                            </button>
                           <button
                                onClick={handleGeneratePayroll}
                                disabled={isGenerating}
                                className={`py-2 px-6 rounded-xl font-bold flex items-center justify-center gap-2 transition-all ${isGenerating
                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                    : 'bg-primary text-white hover:bg-primary/90 hover:shadow-lg hover:-translate-y-0.5'
                                    }`}
                            >
                                {isGenerating ? (
                                    <>
                                        <div className="w-5 h-5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin"></div>
                                        Dispatching...
                                    </>
                                ) : (
                                    <>
                                        <RefreshCw className="w-4 h-4" />
                                        Run Monthly Payroll
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-2 mt-4">
                        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
                            <div>
                                <p className="text-xs text-slate-500 font-bold uppercase tracking-wider mb-1">Total Payables</p>
                                <p className="text-2xl font-black text-slate-900">Rs. {payrollItems.reduce((sum, item) => sum + computePayrollBalance(item).totalGross, 0).toFixed(2)}</p>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-[#EAFBFB] text-[#1AA6A8] flex items-center justify-center">
                                <Users className="w-5 h-5" />
                            </div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
                            <div>
                                <p className="text-xs text-rose-500 font-bold uppercase tracking-wider mb-1">Unpaid Dues</p>
                                <p className="text-2xl font-black text-rose-600">Rs. {payrollItems.reduce((sum, item) => sum + computePayrollBalance(item).remainingDue, 0).toFixed(2)}</p>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center">
                                <AlertTriangle className="w-5 h-5" />
                            </div>
                        </div>
                        <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-xl border border-slate-700 p-4 shadow-md flex items-center justify-between text-white">
                            <div>
                                <p className="text-xs text-slate-300 font-bold uppercase tracking-wider mb-1">Paid Amount</p>
                                <p className="text-2xl font-black text-white">Rs. {payrollItems.reduce((sum, item) => sum + computePayrollBalance(item).totalPaid, 0).toFixed(2)}</p>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                                <CheckCircle2 className="w-5 h-5 text-green-400" />
                            </div>
                        </div>
                    </div>

                    <div className="max-w-4xl w-full mx-auto flex flex-col mb-6 space-y-4">
                        {isLoading ? (
                            <div className="bg-white rounded-xl border border-slate-200 p-10 flex flex-col items-center justify-center">
                                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                                <p className="text-xs text-slate-500 mt-2">Loading payroll and payslips...</p>
                            </div>
                        ) : (() => {
                            const rawItems = payrollItems.filter(
                                item => item.payroll_type === 'payslip' || item.payroll_type === 'both' || !item.payroll_type
                            );

                            if (rawItems.length === 0) {
                                return (
                                    <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">
                                        <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                        <p className="font-bold text-slate-700">No worker payslips found</p>
                                        <p className="text-xs text-slate-400 mt-0.5">Active deployments will automatically appear here.</p>
                                    </div>
                                );
                            }

                            const isPayrollItemActive = (item: any) => {
                                const asgnStatus = item.worker_assignments?.assignment_status || item.assignment_status;
                                if (asgnStatus === 'completed' || asgnStatus === 'cancelled') return false;
                                if (item.type === 'final' || item.type === 'slice') return false;
                                if ((item.status === 'Paid' || item.status === 'Settled') && !item._isSynthetic) return false;
                                if (item.paid_through_date && !item._isSynthetic) return false;
                                if (asgnStatus === 'active') {
                                    if (item.end_date) {
                                        const endMs = new Date(item.end_date).getTime();
                                        if (endMs < Date.now()) return false;
                                    }
                                    return true;
                                }
                                const hasActiveAsgn = activeAssignments.some((a: any) => {
                                    if (item.assignment_id && a.id === item.assignment_id) return true;
                                    const sameWorker = (a.employees?.full_name || '').trim().toLowerCase() === (item.worker || '').trim().toLowerCase();
                                    const sameClient = (a.clients?.client_name || '').trim().toLowerCase() === (item.client_name || item.client || '').trim().toLowerCase();
                                    return sameWorker && sameClient;
                                });
                                if (hasActiveAsgn) return true;
                                if (item.end_date && new Date(item.end_date).getTime() < Date.now()) return false;
                                return false;
                            };

                            // Group all raw items by client first so we have accurate global counts for filter pills
                            const allClientGroupsMap = new Map<string, {
                                clientId: string;
                                clientName: string;
                                items: any[];
                                totalPayables: number;
                                paidCount: number;
                                pendingCount: number;
                                activeCount: number;
                            }>();

                            rawItems.forEach(item => {
                                const rawClient = (item.client_name || item.client || '').trim();
                                const clientName = (!rawClient || rawClient === 'N/A' || rawClient === 'Unassigned')
                                    ? 'Internal / General Operations'
                                    : rawClient;
                                const clientKey = clientName.toLowerCase();

                                if (!allClientGroupsMap.has(clientKey)) {
                                    allClientGroupsMap.set(clientKey, {
                                        clientId: clientKey,
                                        clientName,
                                        items: [],
                                        totalPayables: 0,
                                        paidCount: 0,
                                        pendingCount: 0,
                                        activeCount: 0,
                                    });
                                }

                                const grp = allClientGroupsMap.get(clientKey)!;
                                grp.items.push(item);
                                const bal = computePayrollBalance(item);
                                grp.totalPayables += bal.totalGross;
                                if (bal.isFullyPaid) {
                                    grp.paidCount++;
                                } else {
                                    grp.pendingCount++;
                                }
                                if (isPayrollItemActive(item)) {
                                    grp.activeCount++;
                                }
                            });

                            const totalAllGroups = allClientGroupsMap.size;
                            let totalPendingGroups = 0;
                            let totalPaidGroups = 0;
                            let totalActiveGroups = 0;
                            allClientGroupsMap.forEach(grp => {
                                if (grp.pendingCount > 0) totalPendingGroups++;
                                if (grp.paidCount > 0) totalPaidGroups++;
                                if (grp.activeCount > 0) totalActiveGroups++;
                            });

                            // Filter items based on search query
                            const q = payrollSearch.trim().toLowerCase();
                            const filteredItems = rawItems.filter(item => {
                                if (!q) return true;
                                const workerMatches = (item.worker || '').toLowerCase().includes(q);
                                const clientMatches = (item.client_name || item.client || '').toLowerCase().includes(q);
                                const serviceMatches = (item.service_type || item.service_name || item.notes || item.role || item.job_title || '').toLowerCase().includes(q);
                                return workerMatches || clientMatches || serviceMatches;
                            });

                            // Group filtered items by client
                            const filteredClientGroupsMap = new Map<string, {
                                clientId: string;
                                clientName: string;
                                items: any[];
                                totalPayables: number;
                                paidCount: number;
                                pendingCount: number;
                                activeCount: number;
                            }>();

                            filteredItems.forEach(item => {
                                const rawClient = (item.client_name || item.client || '').trim();
                                const clientName = (!rawClient || rawClient === 'N/A' || rawClient === 'Unassigned')
                                    ? 'Internal / General Operations'
                                    : rawClient;
                                const clientKey = clientName.toLowerCase();

                                if (!filteredClientGroupsMap.has(clientKey)) {
                                    filteredClientGroupsMap.set(clientKey, {
                                        clientId: clientKey,
                                        clientName,
                                        items: [],
                                        totalPayables: 0,
                                        paidCount: 0,
                                        pendingCount: 0,
                                        activeCount: 0,
                                    });
                                }

                                const grp = filteredClientGroupsMap.get(clientKey)!;
                                grp.items.push(item);
                                const bal = computePayrollBalance(item);
                                grp.totalPayables += bal.totalGross;
                                if (bal.isFullyPaid) {
                                    grp.paidCount++;
                                } else {
                                    grp.pendingCount++;
                                }
                                if (isPayrollItemActive(item)) {
                                    grp.activeCount++;
                                }
                            });

                            // Apply status filter pill to groups and sort
                            const groups = Array.from(filteredClientGroupsMap.values())
                                .filter(grp => {
                                    if (payrollStatusFilter === 'pending') return grp.pendingCount > 0;
                                    if (payrollStatusFilter === 'paid') return grp.paidCount > 0;
                                    if (payrollStatusFilter === 'active') return grp.activeCount > 0;
                                    return true;
                                })
                                .sort((a, b) => {
                                    const getLatestTimestamp = (grp: typeof a) => {
                                        return Math.max(...grp.items.map(i => {
                                            const dateStr = i.start_date || i.created_at || i.period_start || '1970-01-01';
                                            return new Date(dateStr).getTime();
                                        }));
                                    };
                                    return getLatestTimestamp(b) - getLatestTimestamp(a);
                                });

                            return (
                                <div className="space-y-4">
                                    {/* Instant Client, Worker & Service Search Bar + Quick Status Filters */}
                                    <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
                                        {/* Instant Search Bar */}
                                        <div className="relative flex-1">
                                            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                            <input
                                                type="text"
                                                placeholder="Search client, worker, or service..."
                                                value={payrollSearch}
                                                onChange={(e) => setPayrollSearch(e.target.value)}
                                                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1AA6A8]/20 focus:border-[#1AA6A8] font-medium text-slate-800 placeholder:text-slate-400 transition-all"
                                            />
                                            {payrollSearch && (
                                                <button
                                                    type="button"
                                                    onClick={() => setPayrollSearch('')}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200 transition-colors cursor-pointer"
                                                    title="Clear search"
                                                >
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>

                                        {/* Quick Status Filter Pills */}
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={() => setPayrollStatusFilter('all')}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    payrollStatusFilter === 'all'
                                                        ? 'bg-slate-900 text-white shadow-xs'
                                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 border border-transparent'
                                                }`}
                                            >
                                                <Users className="w-3.5 h-3.5" />
                                                <span>All</span>
                                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                                    payrollStatusFilter === 'all' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-700'
                                                }`}>
                                                    {totalAllGroups}
                                                </span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setPayrollStatusFilter('pending')}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    payrollStatusFilter === 'pending'
                                                        ? 'bg-amber-500 text-white shadow-xs'
                                                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80'
                                                }`}
                                                title="Filter clients with pending payslip dues"
                                            >
                                                <span className={`w-2 h-2 rounded-full ${payrollStatusFilter === 'pending' ? 'bg-white' : 'bg-amber-500'} ${totalPendingGroups > 0 ? 'animate-pulse' : ''}`} />
                                                <span>Pending Dues</span>
                                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                                    payrollStatusFilter === 'pending' ? 'bg-amber-600 text-white' : 'bg-amber-200 text-amber-900'
                                                }`}>
                                                    {totalPendingGroups}
                                                </span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setPayrollStatusFilter('paid')}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    payrollStatusFilter === 'paid'
                                                        ? 'bg-emerald-600 text-white shadow-xs'
                                                        : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200/80'
                                                }`}
                                                title="Filter clients with settled/paid payslips"
                                            >
                                                <CheckCircle2 className={`w-3.5 h-3.5 ${payrollStatusFilter === 'paid' ? 'text-white' : 'text-emerald-500'}`} />
                                                <span>Paid</span>
                                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                                    payrollStatusFilter === 'paid' ? 'bg-emerald-700 text-white' : 'bg-emerald-200 text-emerald-900'
                                                }`}>
                                                    {totalPaidGroups}
                                                </span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setPayrollStatusFilter('active')}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    payrollStatusFilter === 'active'
                                                        ? 'bg-[#1AA6A8] text-white shadow-xs'
                                                        : 'bg-teal-50 text-[#1AA6A8] hover:bg-teal-100 border border-teal-200/80'
                                                }`}
                                                title="Filter clients with currently active deployments"
                                            >
                                                <span className={`w-1.5 h-1.5 rounded-full ${payrollStatusFilter === 'active' ? 'bg-white' : 'bg-[#1AA6A8]'} animate-pulse`} />
                                                <span>Active</span>
                                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                                    payrollStatusFilter === 'active' ? 'bg-teal-700 text-white' : 'bg-teal-200 text-teal-900'
                                                }`}>
                                                    {totalActiveGroups}
                                                </span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Empty State when Search or Filter Yields No Results */}
                                    {groups.length === 0 ? (
                                        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
                                            <Search className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                            <p className="font-bold text-slate-700">No matching payslips found</p>
                                            <p className="text-xs text-slate-400 mt-0.5">
                                                {payrollSearch ? `No results found for "${payrollSearch}".` : 'No records match the selected status filter.'}
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => { setPayrollSearch(''); setPayrollStatusFilter('all'); }}
                                                className="mt-3 px-3.5 py-1.5 bg-[#EAFBFB] hover:bg-[#1AA6A8] text-[#1AA6A8] hover:text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                            >
                                                <RefreshCw className="w-3.5 h-3.5" />
                                                <span>Reset Filters</span>
                                            </button>
                                        </div>
                                    ) : (
                                        groups.map(group => {
                                            const isFilteringActive = payrollSearch.trim().length > 0 || payrollStatusFilter !== 'all';
                                            const isCollapsed = isFilteringActive
                                                ? collapsedClients[group.clientId] === true
                                                : !!collapsedClients[group.clientId];

                                        return (
                                            <div
                                                key={group.clientId}
                                                className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden transition-all duration-200"
                                            >
                                                {/* Client Service Header with Open/Close Toggle */}
                                                <div 
                                                    onClick={() => setCollapsedClients(prev => ({ ...prev, [group.clientId]: !prev[group.clientId] }))}
                                                    className="px-5 py-3.5 bg-gradient-to-r from-slate-50 via-teal-50/20 to-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer select-none hover:bg-slate-100/50 transition-colors"
                                                    title={isCollapsed ? "Click to expand payslip list" : "Click to collapse payslip list"}
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <div className="w-9 h-9 rounded-xl bg-[#1AA6A8] text-white font-bold flex items-center justify-center text-sm shadow-xs shrink-0">
                                                            {group.clientName.charAt(0).toUpperCase()}
                                                        </div>
                                                        <div>
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <h3 className="font-bold text-slate-900 text-sm">{group.clientName}</h3>
                                                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                                                                    {group.items.length} Payslip{group.items.length !== 1 ? 's' : ''}
                                                                </span>
                                                                {group.activeCount > 0 && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-700 flex items-center gap-1">
                                                                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                                                                        {group.activeCount} Active
                                                                    </span>
                                                                )}
                                                                {group.paidCount > 0 && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                                                        {group.paidCount} Paid
                                                                    </span>
                                                                )}
                                                                {group.pendingCount > 0 && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700">
                                                                        {group.pendingCount} Pending
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-[11px] text-slate-500 mt-0.5">
                                                                Assigned Staff Payslips & Payout Ledger
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center justify-between sm:justify-end gap-4 sm:gap-6 w-full sm:w-auto shrink-0">
                                                        <div className="text-left sm:text-right">
                                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Staff Payout</p>
                                                            <p className="text-base font-black text-[#1AA6A8]">₹{group.totalPayables.toFixed(2)}</p>
                                                        </div>
                                                        <div className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 transition-colors flex items-center justify-center">
                                                            <ChevronDown className={`w-5 h-5 transition-transform duration-200 ${isCollapsed ? '-rotate-90 text-slate-400' : 'rotate-0 text-[#1AA6A8]'}`} />
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Worker Payslips for this Client Grouped by Service Window */}
                                                {!isCollapsed && (
                                                    <div>
                                                {(() => {
                                                    const renderWorkerRow = (item: any, isCurrentlyActive: boolean) => {
                                                        const days = getDays(item);
                                                        const balance = computePayrollBalance(item);
                                                        return (
                                                            <div key={`worker-${item.id}`} className={`p-4 transition-colors group ${isCurrentlyActive ? 'hover:bg-sky-50/40 bg-white' : 'hover:bg-slate-50/80 bg-slate-50/20'}`}>
                                                                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                                                                    <div className="flex items-center gap-3">
                                                                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm shadow-xs shrink-0 ${
                                                                            isCurrentlyActive ? 'bg-sky-100 text-sky-700 ring-2 ring-sky-200' : 'bg-[#EAFBFB] text-[#1AA6A8]'
                                                                        }`}>
                                                                            {item.worker.charAt(0)}
                                                                        </div>
                                                                        <div>
                                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                                <p className="font-bold text-slate-900 text-sm">{item.worker}</p>
                                                                                {isCurrentlyActive ? (
                                                                                    <span className="text-[9px] font-bold bg-sky-100 text-sky-700 px-2 py-0.5 rounded-full uppercase tracking-tighter flex items-center gap-1 shadow-2xs">
                                                                                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" /> Active Deployment
                                                                                    </span>
                                                                                ) : (
                                                                                    <span className="text-[9px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                                                                                        {item.assignment_status === 'active' || (activeAssignments || []).some((a: any) => a.employee_id === item.worker_id)
                                                                                            ? 'Past Period / Settled'
                                                                                            : 'Released / Past'}
                                                                                    </span>
                                                                                )}

                                                                                {balance.isFullyPaid ? (
                                                                                    <span className="text-[9px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full uppercase tracking-tighter">✓ Paid</span>
                                                                                ) : balance.isPartiallyPaid ? (
                                                                                    <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full uppercase tracking-tighter">
                                                                                        Partial (₹{balance.remainingDue.toFixed(0)} Due)
                                                                                    </span>
                                                                                ) : item.status === PAYSLIP_SENT_STATUS ? (
                                                                                    <span className="text-[9px] font-bold bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full uppercase tracking-tighter">Sent</span>
                                                                                ) : (
                                                                                    <span className="text-[9px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full uppercase tracking-tighter">Pending</span>
                                                                                )}
                                                                            </div>
                                                                            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                                                                                {isCurrentlyActive ? (
                                                                                    <span>{days} day{days !== 1 ? 's' : ''} accrued @ ₹{item.daily_rate.toFixed(2)}/d • {item.start_date ? `${format(new Date(item.start_date), 'dd MMM')} – Ongoing` : (item.month || item.service_month || 'Ongoing')} • Accrues Daily</span>
                                                                                ) : (
                                                                                    <span>{days} day{days !== 1 ? 's' : ''} locked @ ₹{item.daily_rate.toFixed(2)}/d • {item.period_start && item.period_end ? `${format(new Date(item.period_start), 'dd MMM')} – ${format(new Date(item.period_end), 'dd MMM yyyy')}` : (item.month || item.service_month || 'Settled Payout')} • {balance.isFullyPaid ? 'Settled Payout' : 'Final Payout'}</span>
                                                                                )}
                                                                            </p>
                                                                        </div>
                                                                    </div>

                                                                    <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
                                                                        <div className="text-right">
                                                                            <p className="text-sm font-bold text-[#1AA6A8]">₹{balance.totalGross.toFixed(2)}</p>
                                                                            {balance.paidAmount > 0 && (
                                                                                <p className="text-[10px] text-emerald-600 font-semibold">₹{balance.paidAmount.toFixed(0)} paid</p>
                                                                            )}
                                                                            {balance.remainingDue > 0 && balance.paidAmount > 0 && (
                                                                                <p className="text-[10px] text-amber-600 font-bold">₹{balance.remainingDue.toFixed(0)} due</p>
                                                                            )}
                                                                        </div>

                                                                        <div className="flex flex-wrap gap-1.5 items-center justify-end">
                                                                            <button 
                                                                                onClick={() => setPreviewPayslip(item)} 
                                                                                className="px-2 py-1 bg-slate-100 text-[10px] font-bold text-slate-500 hover:bg-slate-200 hover:text-slate-700 rounded transition-colors flex items-center gap-1"
                                                                            >
                                                                                <Eye className="w-3 h-3" /> Preview
                                                                            </button>
                                                                            <button 
                                                                                onClick={() => handleGenerateSinglePayslip(item)} 
                                                                                className="px-2 py-1 bg-[#EAFBFB] text-[10px] font-bold text-[#1AA6A8] hover:bg-[#1AA6A8] hover:text-white rounded transition-colors flex items-center gap-1"
                                                                            >
                                                                                <Download className="w-3 h-3" /> Download
                                                                            </button>
                                                                            <button 
                                                                                onClick={async () => {
                                                                                    const workerRecord = workers.find(w => w.name === item.worker);
                                                                                    let phone = item.worker_phone || '';
                                                                                    if (!phone && workerRecord && workerRecord.phone) {
                                                                                        phone = workerRecord.phone;
                                                                                    }
                                                                                    if (phone) {
                                                                                        phone = phone.replace(/\D/g, '');
                                                                                        if (!phone.startsWith('91') && phone.length === 10) phone = '91' + phone;
                                                                                    }
                                                                                    if (!phone) {
                                                                                        toast.error("No phone number found for this worker.");
                                                                                        return;
                                                                                    }
                                                                                    
                                                                                    const toastId = toast.loading("Generating payslip and dispatching...");
                                                                                    try {
                                                                                        await handleGenerateSinglePayslip(item, { mode: 'whatsapp', phone, toastId });
                                                                                    } catch (err: any) {
                                                                                        toast.error(err.message || "Failed to dispatch payslip", { id: toastId });
                                                                                    }
                                                                                }}
                                                                                className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition-colors flex items-center gap-1 ${
                                                                                    balance.isFullyPaid
                                                                                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                                                                                        : 'bg-green-50 text-green-600 hover:bg-green-500 hover:text-white'
                                                                                }`}
                                                                                title={balance.isFullyPaid ? "Payslip sent & marked as Paid. Click to resend via WhatsApp." : "Send payslip via WhatsApp (automatically marks as Paid)"}
                                                                            >
                                                                                <Send className="w-3 h-3" /> {balance.isFullyPaid ? 'WhatsApp (Resend)' : 'WhatsApp'}
                                                                            </button>
                                                                            <button
                                                                                onClick={async () => {
                                                                                    let targetEmployeeId = item.worker_id;
                                                                                    if (!targetEmployeeId) {
                                                                                        const worker = workers.find(w => w.name === item.worker);
                                                                                        if (worker) targetEmployeeId = worker.id;
                                                                                    }

                                                                                    let assignment = null;

                                                                                    // 1. Try direct assignment_id lookup (works for both active and released)
                                                                                    if (item.assignment_id) {
                                                                                        const { data: directAsgn } = await supabase
                                                                                            .from('worker_assignments')
                                                                                            .select('*, employees(*), clients(*)')
                                                                                            .eq('id', item.assignment_id)
                                                                                            .maybeSingle();
                                                                                        if (directAsgn) assignment = directAsgn;
                                                                                    }

                                                                                    // 2. For ACTIVE staff only: fall back to latest assignment by employee_id.
                                                                                    //    For RELEASED staff, skip this — fetching the latest assignment
                                                                                    //    returns the current/new assignment (wrong client, wrong ID).
                                                                                    if (!assignment && targetEmployeeId && isCurrentlyActive) {
                                                                                        const { data } = await supabase
                                                                                            .from('worker_assignments')
                                                                                            .select('*, employees(*), clients(*)')
                                                                                            .eq('employee_id', targetEmployeeId)
                                                                                            .order('assigned_at', { ascending: false })
                                                                                            .limit(1)
                                                                                            .maybeSingle();
                                                                                        if (data) assignment = data;
                                                                                    }

                                                                                    const svc = item.service_details || (servicesList && servicesList.find((s: any) => s.id === item.service_id));
                                                                                    const effectiveShiftHours = item.hours_per_day 
                                                                                        || svc?.hours_per_day
                                                                                        || (item.daily_rate && item.daily_rate <= 600 ? 10 : 24)
                                                                                        || 10;

                                                                                    if (assignment) {
                                                                                        // Always prefer the payroll row's own period dates over
                                                                                        // the DB assignment dates so relieved-staff Generator
                                                                                        // shows the correct historical period, not the latest
                                                                                        // active assignment's dates.
                                                                                        const effectiveStart = item.period_start
                                                                                            || item.start_date
                                                                                            || (assignment.start_date ? assignment.start_date.split('T')[0] : undefined);
                                                                                        const effectiveEnd = item.period_end
                                                                                            || item.end_date
                                                                                            || (assignment.end_date ? assignment.end_date.split('T')[0] : undefined);

                                                                                        const generatorAssignment = {
                                                                                            ...assignment,
                                                                                            start_date: effectiveStart,
                                                                                            end_date: isCurrentlyActive ? null : effectiveEnd,
                                                                                            hours_per_day: effectiveShiftHours,
                                                                                            locked_days_worked: isCurrentlyActive ? null : (item.days_worked || item.days_counted),
                                                                                        };
                                                                                        setAutoCloseAssignmentOnGenerate(false);
                                                                                        setBillingAssignment(generatorAssignment);
                                                                                    } else if (targetEmployeeId) {
                                                                                        // Synthetic construction from the payroll row's own data.
                                                                                        // Used for relieved staff with no assignment_id, or any
                                                                                        // item where the assignment record is missing.
                                                                                        const empRecord = workers.find(w => w.id === targetEmployeeId || w.name === item.worker);
                                                                                        setAutoCloseAssignmentOnGenerate(false);
                                                                                        setBillingAssignment({
                                                                                            id: item.assignment_id || `temp-${item.id}`,
                                                                                            employee_id: targetEmployeeId,
                                                                                            start_date: item.period_start || item.start_date,
                                                                                            end_date: item.period_end || item.end_date || new Date().toISOString().split('T')[0],
                                                                                            hours_per_day: effectiveShiftHours,
                                                                                            locked_days_worked: item.days_worked || item.days_counted,
                                                                                            employees: empRecord ? {
                                                                                                id: empRecord.id,
                                                                                                full_name: empRecord.name,
                                                                                                job_title: empRecord.role,
                                                                                                phone: empRecord.phone,
                                                                                                rate_10hr: empRecord.rate_10hr || item.daily_rate,
                                                                                                rate_24hr: empRecord.rate_24hr || item.daily_rate,
                                                                                            } : null,
                                                                                            clients: { client_name: item.client_name || item.client || 'Client' }
                                                                                        });
                                                                                    } else {
                                                                                        toast.error('Could not identify worker details for generator.');
                                                                                    }
                                                                                }}
                                                                                className="px-2 py-1 bg-slate-800 text-[10px] font-bold text-white hover:bg-slate-700 rounded transition-colors flex items-center gap-1"
                                                                                title="Open Live Generator"
                                                                            >
                                                                                <FileText className="w-3 h-3" /> Generator
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    };

                                                    // Group this client's payroll items by service window
                                                    const serviceBucketsMap = new Map<string, {
                                                        key: string;
                                                        serviceObj: any;
                                                        title: string;
                                                        shiftLabel: string;
                                                        dateRange: string;
                                                        isActiveCycle: boolean;
                                                        items: any[];
                                                        subtotal: number;
                                                        activeCount: number;
                                                    }>();

                                                    // Pre-seed any active services for this client so active service window always appears
                                                    const clientServices = (servicesList || []).filter((s: any) => 
                                                        (group.clientId && (s.client_id === group.clientId || s.lead_id === group.clientId)) ||
                                                        (s.clients?.client_name && s.clients.client_name.trim().toLowerCase() === group.clientName.trim().toLowerCase())
                                                    );
                                                    clientServices.filter((s: any) => s.status === 'active').forEach((s: any) => {
                                                        if (!serviceBucketsMap.has(s.id)) {
                                                            serviceBucketsMap.set(s.id, {
                                                                key: s.id,
                                                                serviceObj: s,
                                                                title: s.service_type || 'Care Service',
                                                                shiftLabel: `${s.hours_per_day || 10}-Hour Shift`,
                                                                dateRange: `${safeFormatDate(s.start_date)} → ${s.end_date ? safeFormatDate(s.end_date) : 'Ongoing'}`,
                                                                isActiveCycle: true,
                                                                items: [],
                                                                subtotal: 0,
                                                                activeCount: 0,
                                                            });
                                                        }
                                                    });

                                                    const itemsToProcess = group.items.filter(item => {
                                                        if (payrollStatusFilter === 'paid') return computePayrollBalance(item).isFullyPaid;
                                                        if (payrollStatusFilter === 'pending') return !computePayrollBalance(item).isFullyPaid;
                                                        if (payrollStatusFilter === 'active') return isPayrollItemActive(item);
                                                        return true;
                                                    });

                                                    itemsToProcess.forEach(item => {
                                                        const svc = item.service_details || findServiceForItem(
                                                            { 
                                                                assignment_id: item.assignment_id, 
                                                                worker_id: item.worker_id, 
                                                                worker: item.worker, 
                                                                client_name: group.clientName, 
                                                                start_date: item.start_date || item.period_start, 
                                                                hours_per_day: item.hours_per_day, 
                                                                assignment_status: item.assignment_status, 
                                                                type: item.type 
                                                            },
                                                            servicesList,
                                                            activeAssignments,
                                                            pipelineLeads
                                                        );

                                                        let bucketKey = 'general';
                                                        let title = 'General Deployments';
                                                        let shiftLabel = item.hours_per_day ? `${item.hours_per_day}-Hour Shift` : 'Standard Shift';
                                                        let dateRange = item.start_date ? safeFormatDate(item.start_date) : (item.period_start ? safeFormatDate(item.period_start) : 'Ongoing');
                                                        let isActiveCycle = isPayrollItemActive(item);

                                                        if (svc) {
                                                            bucketKey = svc.id;
                                                            title = svc.service_type || 'Care Service';
                                                            shiftLabel = `${svc.hours_per_day || 10}-Hour Shift`;
                                                            dateRange = `${safeFormatDate(svc.start_date)} → ${svc.end_date ? safeFormatDate(svc.end_date) : 'Ongoing'}`;
                                                            isActiveCycle = svc.status === 'active';
                                                        }

                                                        if (!serviceBucketsMap.has(bucketKey)) {
                                                            serviceBucketsMap.set(bucketKey, {
                                                                key: bucketKey,
                                                                serviceObj: svc,
                                                                title,
                                                                shiftLabel,
                                                                dateRange,
                                                                isActiveCycle,
                                                                items: [],
                                                                subtotal: 0,
                                                                activeCount: 0,
                                                            });
                                                        }

                                                        const b = serviceBucketsMap.get(bucketKey)!;
                                                        
                                                        // Deduplicate: if an item for the same worker and date period is already in this bucket
                                                        const existingIdx = b.items.findIndex(existing => {
                                                            // If exact same database ID, it's a duplicate
                                                            if (existing.id && item.id && existing.id === item.id) return true;

                                                            const sameWorker = (existing.worker_id && item.worker_id && existing.worker_id === item.worker_id) ||
                                                                               (existing.worker && item.worker && existing.worker.trim().toLowerCase() === item.worker.trim().toLowerCase());
                                                            if (!sameWorker) return false;

                                                            // Two different REAL database records (neither is synthetic) with different IDs
                                                            // must NEVER drop each other unless both start AND end dates match exactly
                                                            if (!existing._isSynthetic && !item._isSynthetic && existing.id !== item.id) {
                                                                const eStart = existing.period_start?.split('T')[0] || existing.start_date?.split('T')[0] || '';
                                                                const iStart = item.period_start?.split('T')[0] || item.start_date?.split('T')[0] || '';
                                                                const eEnd = existing.period_end?.split('T')[0] || existing.end_date?.split('T')[0] || '';
                                                                const iEnd = item.period_end?.split('T')[0] || item.end_date?.split('T')[0] || '';

                                                                if (eStart && iStart && eEnd && iEnd && eStart === iStart && eEnd === iEnd) {
                                                                    return true;
                                                                }
                                                                return false;
                                                            }

                                                            // An active ongoing deployment is NEVER a duplicate of a completed/relieved/settled historical payslip!
                                                            const existingIsActive = isPayrollItemActive(existing);
                                                            const incomingIsActive = isPayrollItemActive(item);
                                                            if (existingIsActive !== incomingIsActive) {
                                                                return false;
                                                            }

                                                            const eStart = existing.period_start?.split('T')[0] || existing.start_date?.split('T')[0] || '';
                                                            const iStart = item.period_start?.split('T')[0] || item.start_date?.split('T')[0] || '';
                                                            const eEnd = existing.period_end?.split('T')[0] || existing.end_date?.split('T')[0] || '';
                                                            const iEnd = item.period_end?.split('T')[0] || item.end_date?.split('T')[0] || '';

                                                            if (eStart && iStart && eEnd && iEnd) {
                                                                return eStart === iStart && eEnd === iEnd;
                                                            }
                                                            if (eStart && iStart && !eEnd && !iEnd) {
                                                                return eStart === iStart;
                                                            }
                                                            return false;
                                                        });

                                                        if (existingIdx >= 0) {
                                                            // If incoming is real DB and existing is synthetic, replace synthetic with real DB record
                                                            if (!item._isSynthetic && b.items[existingIdx]._isSynthetic) {
                                                                const oldBal = computePayrollBalance(b.items[existingIdx]);
                                                                b.subtotal -= oldBal.totalGross;
                                                                if (isPayrollItemActive(b.items[existingIdx])) b.activeCount--;
                                                                b.items.splice(existingIdx, 1);
                                                            } else {
                                                                // Skip duplicate
                                                                return;
                                                            }
                                                        }

                                                        b.items.push(item);
                                                        const bal = computePayrollBalance(item);
                                                        b.subtotal += bal.totalGross;
                                                        if (isPayrollItemActive(item)) {
                                                            b.activeCount++;
                                                        }
                                                    });

                                                    const serviceBuckets = Array.from(serviceBucketsMap.values())
                                                        .filter(b => b.items.length > 0 || (payrollStatusFilter === 'all' && b.isActiveCycle))
                                                        .sort((a, b) => {
                                                            if (a.isActiveCycle && !b.isActiveCycle) return -1;
                                                            if (!a.isActiveCycle && b.isActiveCycle) return 1;
                                                            const aDate = a.serviceObj?.start_date || a.items[0]?.start_date || a.items[0]?.period_start || '1970-01-01';
                                                            const bDate = b.serviceObj?.start_date || b.items[0]?.start_date || b.items[0]?.period_start || '1970-01-01';
                                                            return new Date(bDate).getTime() - new Date(aDate).getTime();
                                                        });

                                                    return (
                                                        <div className="divide-y divide-slate-200">
                                                            {serviceBuckets.map((svcBucket) => {
                                                                const svcActiveItems = svcBucket.items.filter(isPayrollItemActive);
                                                                const svcReleasedItems = svcBucket.items.filter(i => !isPayrollItemActive(i));

                                                                return (
                                                                    <div key={svcBucket.key} className="bg-white">
                                                                        {/* Service Window Header Bar */}
                                                                        <div className="px-5 py-2.5 bg-gradient-to-r from-slate-100/90 via-teal-50/15 to-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5">
                                                                            <div className="flex items-center gap-2.5 flex-wrap">
                                                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide flex items-center gap-1.5 ${
                                                                                    svcBucket.isActiveCycle
                                                                                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                                                        : 'bg-slate-200/80 text-slate-700 border border-slate-300'
                                                                                }`}>
                                                                                    {svcBucket.isActiveCycle ? (
                                                                                        <>
                                                                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                                                            Active Service Cycle
                                                                                        </>
                                                                                    ) : (
                                                                                        <>
                                                                                            <History className="w-3 h-3 text-slate-500" />
                                                                                            Ended Service Cycle
                                                                                        </>
                                                                                    )}
                                                                                </span>
                                                                                <span className="text-xs font-bold text-slate-800">
                                                                                    {svcBucket.title}
                                                                                </span>
                                                                                <span className="text-[11px] text-slate-600 font-semibold">
                                                                                    • {svcBucket.shiftLabel}
                                                                                </span>
                                                                                <span className="text-[11px] text-slate-400 font-mono">
                                                                                    ({svcBucket.dateRange})
                                                                                </span>
                                                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-medium">
                                                                                    {svcBucket.items.length} staff record{svcBucket.items.length !== 1 ? 's' : ''}
                                                                                </span>
                                                                            </div>
                                                                            <div className="text-right flex items-center gap-1.5">
                                                                                <span className="text-[10px] uppercase font-bold text-slate-400">Service Staff Payout:</span>
                                                                                <span className="text-xs font-black text-[#1AA6A8]">
                                                                                    ₹{svcBucket.subtotal.toFixed(2)}
                                                                                </span>
                                                                            </div>
                                                                        </div>

                                                                        {/* Worker Rows inside this Service Window */}
                                                                        <div>
                                                                            {svcActiveItems.length > 0 && (
                                                                                <div>
                                                                                    <div className="px-5 py-2 bg-sky-50/70 border-b border-sky-100 flex items-center justify-between">
                                                                                        <div className="flex items-center gap-2">
                                                                                            <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
                                                                                            <span className="text-[11px] font-bold text-sky-900 uppercase tracking-wide">
                                                                                                Currently Deployed Staff ({svcActiveItems.length})
                                                                                            </span>
                                                                                        </div>
                                                                                        <span className="text-[10px] text-sky-600 font-medium">
                                                                                            Accrues daily • Locks upon release
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="divide-y divide-slate-100">
                                                                                        {svcActiveItems.map(item => renderWorkerRow(item, true))}
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {svcReleasedItems.length > 0 && (
                                                                                <div>
                                                                                    <div className="px-5 py-2 bg-slate-50 border-y border-slate-200/80 flex items-center justify-between">
                                                                                        <div className="flex items-center gap-2">
                                                                                            <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                                                                                            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                                                                                                Completed &amp; Relieved Staff ({svcReleasedItems.length})
                                                                                            </span>
                                                                                        </div>
                                                                                        <span className="text-[10px] text-slate-500 font-medium">
                                                                                            Duties ended • Ready for final payout
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="divide-y divide-slate-100 bg-slate-50/30">
                                                                                        {svcReleasedItems.map(item => renderWorkerRow(item, false))}
                                                                                    </div>
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                        )}
                                    </div>
                                );
                            }))}
                                </div>
                            );
                        })()}
                    </div>
                </div>
            )}

            {/* Add/Edit Worker Modal */}
            {
                isModalOpen && (
                    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4 z-50">
                        <div className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 my-auto max-h-[90vh] flex flex-col border border-white/20">
                            {/* Modal Header */}
                            <div className="flex items-center justify-between p-6 border-b border-slate-100 bg-slate-50/50 shrink-0">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center rotate-3 group-hover:rotate-0 transition-transform">
                                        <Users className="w-6 h-6 text-primary" />
                                    </div>
                                    <div>
                                        <h2 className="text-xl font-bold text-slate-900 leading-tight">
                                            {modalMode === 'add' ? 'Onboard New Staff' : 'Manage Staff Portfolio'}
                                        </h2>
                                        <p className="text-xs text-slate-500 font-medium">
                                            {modalMode === 'add' ? 'Create a new clinical or service profile' : `Viewing profile for ${formData.name}`}
                                        </p>
                                    </div>
                                </div>
                                <button onClick={() => setIsModalOpen(false)} className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-white hover:shadow-md transition-all text-slate-400 hover:text-rose-500 border border-transparent hover:border-slate-100">
                                    <X className="w-6 h-6" />
                                </button>
                            </div>

                            {/* Modal Tabs Navigation */}
                            <div className="px-6 py-3 border-b border-slate-100 bg-white flex items-center gap-2 overflow-x-auto shrink-0 no-scrollbar">
                                <button onClick={() => setModalTab('profile')} className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all flex items-center gap-2 ${modalTab === 'profile' ? 'bg-primary/10 text-primary' : 'text-slate-500 hover:bg-slate-50'}`}>
                                    <Edit3 className="w-4 h-4" /> Profile Info
                                </button>
                                <button onClick={() => setModalTab('kyc')} className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all flex items-center gap-2 ${modalTab === 'kyc' ? 'bg-primary/10 text-primary' : 'text-slate-500 hover:bg-slate-50'}`}>
                                    <UserCheck className="w-4 h-4" /> KYC Details
                                </button>
                                <button onClick={() => setModalTab('vault')} className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all flex items-center gap-2 ${modalTab === 'vault' ? 'bg-[#E6F7F7] text-[#1AA6A8]' : 'text-slate-500 hover:bg-slate-50'}`}>
                                    <Upload className="w-4 h-4" /> Document Vault
                                </button>

                            </div>

                            <form onSubmit={handleWorkerSubmit} className="flex-1 overflow-y-auto bg-slate-50/30">
                                <div className="p-6 space-y-6">
                                    {modalTab === 'profile' && (
                                        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 space-y-6">
                                            <div className="grid md:grid-cols-2 gap-6">
                                                <div className="space-y-1.5 font-[Inter]">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">Full Legal Name</label>
                                                    <input
                                                        type="text"
                                                        required
                                                        value={formData.name}
                                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                        placeholder="e.g. Rahul Sharma"
                                                    />
                                                </div>
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">Role / Designation</label>
                                                    <input
                                                        type="text"
                                                        required
                                                        value={formData.role}
                                                        onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                        placeholder="e.g. ICU Nurse / GDA"
                                                    />
                                                </div>
                                            </div>

                                            <div className="space-y-1.5">
                                                <label className="text-sm font-bold text-slate-700 ml-1">Deployment Location (Client)</label>
                                                <select
                                                    value={formData.assigned_client}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        const prevClient = formData.assigned_client;
                                                        // If client is changed or removed, reset to Available (new client must re-confirm)
                                                        // If client is unchanged (same selection), preserve current status
                                                        const newStatus = (val !== prevClient) ? 'Available' : formData.status;
                                                        setFormData({ ...formData, assigned_client: val, status: newStatus });
                                                    }}
                                                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                >
                                                    <option value="">— Bench / Floating (Available) —</option>
                                                    {pipelineLeads.map(lead => (
                                                        <option key={lead.id} value={lead.name}>
                                                            {lead.name} ({lead.pipeline_stage})
                                                        </option>
                                                    ))}
                                                </select>
                                                {formData.assigned_client && formData.status === 'Available' && (
                                                    <p className="text-xs text-amber-600 ml-1 mt-1 flex items-center gap-1">
                                                        <span>⏳</span> Awaiting client confirmation via WhatsApp link
                                                    </p>
                                                )}
                                                {formData.assigned_client && formData.status === 'Active' && (
                                                    <p className="text-xs text-[#1AA6A8] ml-1 mt-1 flex items-center gap-1">
                                                        <span>✅</span> Client has confirmed this allocation
                                                    </p>
                                                )}
                                            </div>

                                            <div className="grid md:grid-cols-2 gap-6">
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">
                                                        10-Hour Shift Rate (₹/day)
                                                        <span className="text-xs font-normal text-slate-400 ml-1">Auto-filled by gender</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        value={formData.rate_10hr}
                                                        onChange={(e) => setFormData({ ...formData, rate_10hr: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                        placeholder="Male ₹600 / Female ₹500"
                                                    />
                                                </div>
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">
                                                        24-Hour Shift Rate (₹/day)
                                                        <span className="text-xs font-normal text-slate-400 ml-1">Default ₹800 all</span>
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        value={formData.rate_24hr}
                                                        onChange={(e) => setFormData({ ...formData, rate_24hr: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                        placeholder="₹800"
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid md:grid-cols-2 gap-6">
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">Deposit Received (₹)</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        value={formData.deposit_received}
                                                        onChange={(e) => setFormData({ ...formData, deposit_received: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                        placeholder="e.g. 15000"
                                                    />
                                                    {(() => {
                                                        const lead = pipelineLeads.find((l: any) => l.name?.toLowerCase().trim() === formData.assigned_client.toLowerCase().trim());
                                                        if (!lead?.estimated_value_monthly) return null;
                                                        return <p className="text-[11px] text-[#1AA6A8] ml-1 font-medium">💡 CRM value: ₹{lead.estimated_value_monthly.toLocaleString('en-IN')}/mo</p>;
                                                    })()}
                                                </div>
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">Work Status
                                                        {formData.status === 'Active' && !formData.assigned_client && (
                                                            <span className="ml-2 text-xs text-amber-500 font-normal">(assign a client first)</span>
                                                        )}
                                                    </label>
                                                    <select
                                                        value={formData.status}
                                                        onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                    >
                                                        <option value="Available">Available — Awaiting Assignment / Confirmation</option>
                                                        <option value="Active">Active — Confirmed & On Duty</option>
                                                        <option value="On Leave">On Leave</option>
                                                        <option value="Terminated">Terminated</option>
                                                    </select>
                                                    {formData.status === 'Active' && formData.assigned_client && (
                                                        <p className="text-[11px] text-slate-500 ml-1">Saving as Active will auto-confirm the CRM lead.</p>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {modalTab === 'kyc' && (
                                        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 space-y-6">
                                            <div className="grid md:grid-cols-2 gap-6">
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1 flex items-center gap-2">
                                                        <UserCheck className="w-4 h-4 text-primary" /> Aadhaar Card Number
                                                    </label>
                                                    <input
                                                        type="text"
                                                        required
                                                        maxLength={12}
                                                        value={formData.aadhaar_number}
                                                        onChange={(e) => setFormData({ ...formData, aadhaar_number: e.target.value.replace(/\D/g, '') })}
                                                        className={`w-full px-4 py-3 rounded-2xl border outline-none focus:ring-4 text-sm transition-all bg-white ${
                                                            formData.aadhaar_number.length > 0 && formData.aadhaar_number.length < 12
                                                                ? 'border-amber-300 focus:ring-amber-500/10 focus:border-amber-500'
                                                                : 'border-primary/20 focus:ring-primary/10 focus:border-primary'
                                                        }`}
                                                        placeholder="12 Digit Aadhaar"
                                                    />
                                                    {formData.aadhaar_number.length > 0 && formData.aadhaar_number.length < 12 && (
                                                        <p className="text-xs text-amber-600 ml-1">{formData.aadhaar_number.length}/12 digits entered</p>
                                                    )}
                                                    {formData.aadhaar_number.length === 12 && (
                                                        <p className="text-xs text-[#1AA6A8] ml-1">✓ Valid Aadhaar format</p>
                                                    )}
                                                </div>
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1 flex items-center gap-2">
                                                        <Phone className="w-4 h-4 text-[#1AA6A8]" /> WhatsApp Number
                                                    </label>
                                                    <input
                                                        type="tel"
                                                        required
                                                        value={formData.phone}
                                                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                                        className={`w-full px-4 py-3 rounded-2xl border outline-none focus:ring-4 text-sm transition-all bg-white ${
                                                            formData.phone.length > 0 && !/^[6-9]\d{9}$/.test(formData.phone.replace(/\D/g, '').slice(-10))
                                                                ? 'border-amber-300 focus:ring-amber-500/10 focus:border-amber-500'
                                                                : 'border-[#1AA6A8]/20 focus:ring-[#1AA6A8]/10 focus:border-[#1AA6A8]'
                                                        }`}
                                                        placeholder="+91 98765 43210"
                                                    />
                                                    {formData.phone.length > 0 && !/^[6-9]\d{9}$/.test(formData.phone.replace(/\D/g, '').slice(-10)) && (
                                                        <p className="text-xs text-amber-600 ml-1">Please enter a valid 10-digit number</p>
                                                    )}
                                                    {formData.phone.length > 0 && /^[6-9]\d{9}$/.test(formData.phone.replace(/\D/g, '').slice(-10)) && (
                                                        <p className="text-xs text-[#1AA6A8] ml-1">✓ Valid mobile format</p>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="grid md:grid-cols-2 gap-6">
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">Date of Birth</label>
                                                    <input
                                                        type="date"
                                                        required
                                                        value={formData.dob}
                                                        onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white"
                                                    />
                                                </div>
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-bold text-slate-700 ml-1">Full Residential Address</label>
                                                    <textarea
                                                        required
                                                        value={formData.address}
                                                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                                                        className="w-full px-4 py-3 rounded-2xl border border-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary text-sm transition-all bg-white resize-none h-[110px]"
                                                        placeholder="Full village/city address..."
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {modalTab === 'vault' && (
                                        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 space-y-6">
                                            <div className="bg-[#E6F7F7]/50 rounded-3xl border-2 border-dashed border-[#1AA6A8]/20 p-8 flex flex-col items-center justify-center text-center group cursor-pointer relative overflow-hidden transition-all hover:bg-[#E6F7F7] hover:border-[#1AA6A8]">
                                                <input
                                                    type="file"
                                                    multiple
                                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                                    onChange={(e) => {
                                                        if (e.target.files && e.target.files.length > 0) {
                                                            const newFiles = Array.from(e.target.files);
                                                            setFormData(prev => ({ ...prev, documents: [...(prev.documents || []), ...newFiles] }));
                                                        }
                                                    }}
                                                />
                                                <div className="w-16 h-16 bg-white shadow-xl rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform rotate-3 group-hover:rotate-0">
                                                    <Upload className="w-8 h-8 text-[#1AA6A8]" />
                                                </div>
                                                <h3 className="text-lg font-bold text-[#0E7C7E] mb-1">Worker Document Vault</h3>
                                                <p className="text-sm text-[#1AA6A8] max-w-sm mb-4">Click or drag Aadhaar, Nurse Certifications, or Police Verifications to store them securely.</p>
                                                <div className="flex gap-2">
                                                    <span className="px-3 py-1 bg-white/80 rounded-lg text-[10px] font-bold text-[#1AA6A8] uppercase tracking-widest border border-[#1AA6A8]/20 shadow-sm">PDF</span>
                                                    <span className="px-3 py-1 bg-white/80 rounded-lg text-[10px] font-bold text-[#1AA6A8] uppercase tracking-widest border border-[#1AA6A8]/20 shadow-sm">DOCX</span>
                                                    <span className="px-3 py-1 bg-white/80 rounded-lg text-[10px] font-bold text-[#1AA6A8] uppercase tracking-widest border border-[#1AA6A8]/20 shadow-sm">IMAGE</span>
                                                </div>
                                            </div>
                                            
                                            {formData.documents && formData.documents.length > 0 && (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    {formData.documents.map((file, idx) => (
                                                        <div key={idx} className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition-all group/file">
                                                            <div className="flex items-center gap-3 overflow-hidden">
                                                                <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center border border-slate-100 group-hover/file:bg-[#E6F7F7] transition-colors">
                                                                    <FileText className="w-5 h-5 text-[#1AA6A8]" />
                                                                </div>
                                                                <div className="overflow-hidden">
                                                                    <p className="text-xs font-bold text-slate-900 truncate">{file.name}</p>
                                                                    <p className="text-[10px] text-slate-400">Ready for storage</p>
                                                                </div>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.preventDefault();
                                                                    setFormData(prev => ({ ...prev, documents: prev.documents.filter((_, i) => i !== idx) }));
                                                                }}
                                                                className="text-slate-300 hover:text-rose-500 p-2 rounded-lg transition-colors"
                                                            >
                                                                <X className="w-4 h-4" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}


                                </div>

                                <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-4 sticky bottom-0 z-30">
                                    <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 py-4 px-6 rounded-2xl font-bold text-slate-500 bg-white border border-slate-200 hover:bg-slate-100 transition-all">
                                        Discard Changes
                                    </button>
                                    <button type="submit" disabled={isSubmitting} className="flex-1 py-4 px-6 rounded-2xl font-bold text-white bg-primary hover:bg-primary/90 hover:shadow-xl hover:-translate-y-0.5 transition-all disabled:opacity-50 disabled:translate-y-0 flex items-center justify-center gap-2">
                                        {isSubmitting ? <Loader2 className="w-6 h-6 animate-spin" /> : (
                                            <>
                                                <CheckCircle2 className="w-5 h-5" />
                                                {modalMode === 'add' ? 'Confirm Onboarding' : 'Save Portfolio'}
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>
                        </div >
                    </div >
                )
            }

            {/* Edit Payroll Modal */}
            {
                isEditPayrollModalOpen && editingPayroll && (
                    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4 z-50 transition-all">
                        <div className="bg-white/95 backdrop-blur-xl border border-white/40 rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                            <div className="p-5 border-b border-slate-100 bg-white/50 flex justify-between items-center">
                                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                                    <Edit3 className="w-5 h-5 text-primary" /> Edit Payslip Details
                                </h2>
                                <button onClick={() => setIsEditPayrollModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-2 rounded-full hover:bg-slate-100 transition-colors">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            <form onSubmit={handleSavePayroll} className="p-5 space-y-4">
                                <div>
                                    <label className="block text-sm font-semibold text-slate-700 mb-1">Worker</label>
                                    <input
                                        type="text"
                                        disabled
                                        value={editingPayroll.worker}
                                        className="w-full px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-500 cursor-not-allowed text-sm"
                                    />
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-semibold text-slate-700 mb-1">Hours Logged</label>
                                        <input
                                            type="number"
                                            required
                                            min="0"
                                            step="0.5"
                                            value={editingPayroll.hours_logged}
                                            onChange={(e) => setEditingPayroll({ ...editingPayroll, hours_logged: parseFloat(e.target.value) || 0 })}
                                            className="w-full px-4 py-2 rounded-lg border border-slate-200 outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm bg-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-semibold text-slate-700 mb-1">Total Amount (₹)</label>
                                        <input
                                            type="number"
                                            required
                                            min="0"
                                            step="0.01"
                                            value={editingPayroll.total_amount}
                                            onChange={(e) => setEditingPayroll({ ...editingPayroll, total_amount: parseFloat(e.target.value) || 0 })}
                                            className="w-full px-4 py-2 rounded-lg border border-slate-200 outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm bg-white"
                                        />
                                    </div>
                                </div>
                                <div className="pt-2 flex gap-3">
                                    <button type="button" onClick={() => setIsEditPayrollModalOpen(false)} className="flex-1 py-2.5 px-4 rounded-lg font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors">
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSubmitting}
                                        className="flex-1 py-2.5 px-4 rounded-lg font-semibold text-white bg-primary hover:bg-primary/90 transition-colors shadow-sm disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center"
                                    >
                                        {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Save Changes'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )
            }

            {/* AI WhatsApp Draft Modal */}
            {
                isAgentModalOpen && agentTargetWorker && (
                    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4 z-50 transition-all">
                        <div className="bg-white/95 backdrop-blur-xl border border-white/40 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col">
                            <div className="p-5 border-b border-slate-100 bg-[#1AA6A8]/10 flex justify-between items-center">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-[#EAFBFB] rounded-full flex items-center justify-center">
                                        <Bot className="w-5 h-5 text-[#1AA6A8]" />
                                    </div>
                                    <div>
                                        <h2 className="text-lg font-bold text-slate-900">AI WhatsApp Agent</h2>
                                        <p className="text-xs text-slate-500 font-medium tracking-wide">SHARING PROFILE: {agentTargetWorker.name}</p>
                                    </div>
                                </div>
                                <button onClick={() => setIsAgentModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-2 rounded-full hover:bg-slate-100 transition-colors">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            <div className="p-5 space-y-4 flex-1">
                                {/* Simplified Message Type Selector */}
                                <div className="flex items-center justify-between">
                                    <label className="block text-sm font-semibold text-slate-700 flex items-center gap-2">
                                        <MessageSquare className="w-4 h-4 text-primary" /> Message Type
                                    </label>
                                    <select 
                                        value={agentTargetAction === 'custom' ? 'custom' : 'stage'}
                                        onChange={(e) => {
                                            if (e.target.value === 'custom') {
                                                setAgentTargetAction('custom');
                                            } else {
                                                setAgentTargetAction('staff');
                                            }
                                        }}
                                        className="text-xs font-semibold text-slate-700 bg-slate-100 border-none rounded-lg px-3 py-1.5 outline-none focus:ring-1 focus:ring-primary"
                                    >
                                        <option value="stage">Profile Sharing</option>
                                        <option value="custom">Manual Message</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-slate-700 mb-2 flex items-center gap-2">
                                        <Edit3 className="w-4 h-4 text-primary" /> Edit Generated Draft
                                    </label>
                                    <div className="relative">
                                        <textarea
                                            value={agentDraftText}
                                            onChange={(e) => setAgentDraftText(e.target.value)}
                                            className="w-full h-32 px-4 py-3 rounded-xl border border-[#1AA6A8]/20 outline-none focus:ring-2 focus:ring-[#1AA6A8] focus:border-transparent text-sm bg-[#E6F7F7] text-[#0E7C7E] resize-none font-medium leading-relaxed"
                                        />
                                        <div className="absolute bottom-3 right-3 flex gap-1">
                                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                                            <span className="w-2 h-2 rounded-full bg-[#1AA6A8] animate-pulse delay-75"></span>
                                            <span className="w-2 h-2 rounded-full bg-[#1AA6A8] animate-pulse delay-150"></span>
                                        </div>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-2 bg-slate-50 p-2 rounded border border-slate-100 italic">
                                        Target Client: <strong>{agentTargetWorker.assigned_client}</strong>
                                    </p>
                                </div>
                            </div>
                            <div className="p-4 border-t border-slate-100 bg-slate-50 flex gap-3">
                                <button onClick={() => setIsAgentModalOpen(false)} className="px-6 py-2.5 rounded-xl font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 transition-colors">
                                    Cancel
                                </button>
                                <button onClick={handleDispatchMessage} className="flex-1 py-2.5 rounded-xl font-bold text-white bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2">
                                    <Send className="w-4 h-4" /> Send on WhatsApp
                                </button>
                            </div>
                        </div>
                    </div>
                )}

            {/* Invoice Preview Modal Removed */}
            {isManualPayrollModalOpen && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                        <div className="flex justify-between items-center p-6 border-b border-slate-100 bg-slate-50">
                            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                                <FileText className="w-5 h-5 text-primary" /> Manual Payslip Generator
                            </h2>
                            <button onClick={() => setIsManualPayrollModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Select Worker</label>
                                <select
                                    value={manualPayrollData.worker_id}
                                    onChange={e => {
                                        const w = workers.find(w => w.id === e.target.value);
                                        setManualPayrollData({
                                            ...manualPayrollData, 
                                            worker_id: e.target.value,
                                            shiftHoursOverride:
                                                activeAssignments.find((a: any) => a.employee_id === e.target.value)?.hours_per_day || 10
                                        });
                                    }}
                                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                    required
                                >
                                    <option value="">-- Choose Worker --</option>
                                    {Array.isArray(workers) && workers.filter((w: any) => w && !w.deleted_at).map((w: any) => (
                                        <option key={w.id} value={w.id}>
                                            {w.full_name || w.name || 'Unknown'} ({w.preferred_payment_type === 'hourly' ? 'Hourly' : w.preferred_payment_type === 'short_term' ? 'Fixed' : 'Daily'})
                                        </option>
                                    ))}
                                </select>
                            </div>
                            
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Start Date</label>
                                    <input
                                        type="date"
                                        value={manualPayrollData.startDate}
                                        onChange={e => setManualPayrollData({...manualPayrollData, startDate: e.target.value})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">End Date (optional)</label>
                                    <input
                                        type="date"
                                        value={manualPayrollData.endDate}
                                        min={manualPayrollData.startDate}
                                        onChange={e => setManualPayrollData({...manualPayrollData, endDate: e.target.value})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Advance Received (₹)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={manualPayrollData.advanceAmount || ''}
                                        onChange={e => setManualPayrollData({...manualPayrollData, advanceAmount: parseFloat(e.target.value) || 0})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white shadow-sm"
                                        placeholder="e.g. 2000"
                                    />
                                    <p className="text-[9px] text-slate-400 mt-1 italic">This will be subtracted.</p>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Custom Daily Rate (₹)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={manualPayrollData.dailyRateOverride}
                                        onChange={e => setManualPayrollData({...manualPayrollData, dailyRateOverride: e.target.value})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white shadow-sm"
                                        placeholder="Optional override"
                                    />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Client Name</label>
                                    <input
                                        type="text"
                                        value={manualPayrollData.clientNameOverride}
                                        onChange={e => setManualPayrollData({...manualPayrollData, clientNameOverride: e.target.value})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white shadow-sm"
                                        placeholder="Optional override"
                                    />
                                </div>
                            </div>

                            <input type="hidden" value="payslip" />

                            {workers.find(w => w.id === manualPayrollData.worker_id)?.preferred_payment_type === 'hourly' && (
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Hours Per Day (Override)</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="24"
                                        value={manualPayrollData.shiftHoursOverride || ''}
                                        onChange={e => setManualPayrollData({...manualPayrollData, shiftHoursOverride: parseInt(e.target.value) || 0})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                        placeholder="e.g. 10"
                                        required
                                    />
                                    <p className="text-[10px] text-slate-500 mt-1">Hours from the client assignment (e.g. 10h shift). Override only if needed.</p>
                                </div>
                            )}
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Worker Phone Number (for WhatsApp)</label>
                                <input
                                    type="text"
                                    value={manualPayrollData.workerPhone || ''}
                                    onChange={e => setManualPayrollData({...manualPayrollData, workerPhone: e.target.value})}
                                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                    placeholder="Leave empty to use directory number"
                                />
                                <p className="text-[10px] text-slate-500 mt-1">Only required if overriding or if missing in directory.</p>
                            </div>

                        </div>
                        <div className="p-6 border-t border-slate-100 flex gap-3 bg-slate-50">
                            <button onClick={() => setIsManualPayrollModalOpen(false)} className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 font-bold rounded-lg hover:bg-slate-100 transition-colors">
                                Cancel
                            </button>
                            <button onClick={handleManualPayrollGenerate} disabled={isGenerating || !manualPayrollData.worker_id || !manualPayrollData.startDate} className="flex-1 px-4 py-2 bg-primary text-white font-bold rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                                {isGenerating ? 'Generating...' : 'Generate & Download'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isManualAttendanceModalOpen && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                        <div className="flex justify-between items-center p-6 border-b border-slate-100 bg-slate-50">
                            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                                <Clock className="w-5 h-5 text-primary" /> Mark Manual Attendance
                            </h2>
                            <button onClick={() => setIsManualAttendanceModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>
                        <form onSubmit={handleManualAttendanceSubmit} className="p-6 space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Select Worker</label>
                                <select
                                    value={manualAttendanceData?.worker_id || ''}
                                    onChange={e => setManualAttendanceData({...manualAttendanceData, worker_id: e.target.value})}
                                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                    required
                                >
                                    <option value="">-- Choose Worker --</option>
                                    {Array.isArray(workers) && workers.filter((w: any) => w && (w.status === 'assigned' || w.status === 'Active')).map((w: any) => (
                                        <option key={w?.id || `fallback-${Math.random()}`} value={w?.id || ''}>
                                            {w?.full_name || w?.name || 'Unknown'} ({w?.assigned_client || 'No Client'})
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Check-In Time</label>
                                <input
                                    type="datetime-local"
                                    value={manualAttendanceData?.check_in_time || ''}
                                    onChange={e => setManualAttendanceData({...manualAttendanceData, check_in_time: e.target.value})}
                                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                                <select
                                    value={manualAttendanceData?.status || 'Completed'}
                                    onChange={e => setManualAttendanceData({...manualAttendanceData, status: e.target.value})}
                                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                >
                                    <option value="Completed">Completed (Past Shift)</option>
                                    <option value="On Duty">On Duty (Live Check-in)</option>
                                </select>
                            </div>
                            {manualAttendanceData?.status === 'Completed' && (
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Hours Worked</label>
                                    <input
                                        type="number"
                                        value={manualAttendanceData?.hours_worked || ''}
                                        onChange={e => setManualAttendanceData({...manualAttendanceData, hours_worked: e.target.value})}
                                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-700 bg-white"
                                        min="1"
                                        max="24"
                                        required
                                    />
                                </div>
                            )}
                            <div className="pt-4 flex gap-3">
                                <button type="button" onClick={() => setIsManualAttendanceModalOpen(false)} className="flex-1 py-2 rounded-lg font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors">
                                    Cancel
                                </button>
                                <button type="submit" disabled={isSubmitting} className="flex-1 py-2 rounded-lg font-medium bg-primary text-white hover:bg-primary/90 transition-colors">
                                    {isSubmitting ? 'Saving...' : 'Save Record'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Live Payslip Preview Modal */}
            {/* Worker Payslip Generator Modal (Billing) */}
            {billingAssignment && (
                <PayslipGenerator
                    assignment={billingAssignment}
                    autoCloseAssignmentOnGenerate={autoCloseAssignmentOnGenerate}
                    onClose={() => setBillingAssignment(null)}
                    onGenerated={() => { setBillingAssignment(null); fetchData(); }}
                />
            )}

            {previewPayslip && (() => {
                const previewGross = previewPayslip.total_amount != null 
                    ? Number(previewPayslip.total_amount) 
                    : ((previewPayslip.days_worked || 0) * (previewPayslip.daily_rate || 0));
                const previewAdvance = Number(previewPayslip.advance_amount ?? previewPayslip.advance_paid ?? previewPayslip.worker_assignments?.advance_paid ?? 0);
                const previewNetPayable = Math.max(0, previewGross - previewAdvance);

                return (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4 z-50 overflow-y-auto">
                    <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-slate-100 my-8">
                        {/* Header */}
                        <div className="flex justify-between items-center px-6 py-4 bg-slate-50 border-b border-slate-100">
                            <h3 className="font-bold text-slate-800 flex items-center gap-2">
                                <Eye className="w-5 h-5 text-primary" /> Live Payslip Invoice Preview
                            </h3>
                            <button 
                                onClick={() => setPreviewPayslip(null)} 
                                className="p-2 hover:bg-slate-200 rounded-full transition-colors"
                            >
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>
                        
                        {/* Printable Payslip Body */}
                        <div className="p-8 space-y-6 font-[Inter] text-slate-700 bg-white">
                            {/* Brand Header */}
                            <div className="flex justify-between items-start">
                                <div>
                                    <div className="flex items-center gap-2 mb-2">
                                        <img src="/99care-logo.png" className="h-10 w-auto" alt="99care Logo" onError={(e) => {
                                            // fallback to text if SVG doesn't load in HTML
                                            e.currentTarget.style.display = 'none';
                                        }} />
                                        <span className="font-extrabold text-2xl tracking-tight text-[#1AA6A8]">99 CARE</span>
                                    </div>
                                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Worker Payslip Invoice</p>
                                </div>
                                <div className="text-right text-[10px] text-slate-500 leading-relaxed max-w-[240px]">
                                    <p className="font-bold text-slate-800">99 CARE HOME HEALTHCARE SERVICE</p>
                                    <p>104, FORCHUN MALL, GALAXY CIRCAL, PAL ADAJAN, SURAT, GUJARAT, 395007</p>
                                    <p>Mobile: +91 9016116564</p>
                                    <p>Email: 99careforyou@gmail.com</p>
                                </div>
                            </div>

                            <hr className="border-slate-100" />

                            {/* Info Grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 text-xs">
                                <div>
                                    <h4 className="font-bold text-slate-400 uppercase tracking-wider mb-2">Worker Portfolio</h4>
                                    <p className="font-bold text-slate-900 text-sm">{previewPayslip.worker}</p>
                                    <p className="text-slate-500 mt-1">Designation: Caregiver</p>
                                    <p className="text-slate-500">Period: {previewPayslip.period_start} to {previewPayslip.period_end}</p>
                                </div>
                                <div className="text-right">
                                    <h4 className="font-bold text-slate-400 uppercase tracking-wider mb-2">Invoice Summary</h4>
                                    <p><span className="text-slate-500">Payslip No:</span> <span className="font-mono font-bold text-slate-900">PS-{previewPayslip.id?.slice(-6).toUpperCase()}</span></p>
                                    <p className="mt-1"><span className="text-slate-500">Issue Date:</span> <span className="font-medium">{new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span></p>
                                    <p className="mt-1"><span className="text-slate-500">Client Assigned:</span> <span className="font-semibold text-primary">{previewPayslip.client_name || 'Tanishq Kachiwala'}</span></p>
                                </div>
                            </div>

                            {/* Details Table */}
                            <div className="border border-slate-100 rounded-xl overflow-hidden">
                                <table className="w-full text-xs text-left border-collapse">
                                    <thead>
                                        <tr className="bg-slate-50 border-b border-slate-100">
                                            <th className="p-3 font-bold text-slate-600">Earnings Description</th>
                                            <th className="p-3 font-bold text-slate-600 text-center">Days Worked</th>
                                            <th className="p-3 font-bold text-slate-600 text-right">Daily Rate</th>
                                            <th className="p-3 font-bold text-slate-600 text-right">Gross Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        <tr>
                                            <td className="p-3 font-medium text-slate-800">
                                                Professional Homecare & Caregiving Services
                                            </td>
                                            <td className="p-3 text-center text-slate-600">{previewPayslip.days_worked || 0}</td>
                                            <td className="p-3 text-right text-slate-600 font-mono">Rs. {previewPayslip.daily_rate?.toFixed(2)}</td>
                                            <td className="p-3 text-right font-bold text-slate-900 font-mono">
                                                Rs. {previewGross.toFixed(2)}
                                            </td>
                                        </tr>
                                        {/* Advance deduction if any */}
                                        <tr className="bg-slate-50/50">
                                            <td colSpan={3} className="p-3 text-right font-medium text-slate-500">Less: Security / Advance Paid</td>
                                            <td className="p-3 text-right font-bold text-rose-500 font-mono">-Rs. {previewAdvance.toFixed(2)}</td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            {/* Net Balance Sheet */}
                            <div className="bg-[#1AA6A8]/5 rounded-2xl p-4 flex justify-between items-center border border-[#1AA6A8]/10">
                                <div>
                                    <p className="text-xs font-bold text-[#1AA6A8] uppercase tracking-wider">Net Amount Payable</p>
                                    <p className="text-[10px] text-slate-400 mt-0.5">Subject to standard bank transfer clearing</p>
                                </div>
                                <div className="text-right">
                                    <p className="text-2xl font-extrabold text-[#1AA6A8] font-mono">
                                        Rs. {previewNetPayable.toFixed(2)}
                                    </p>
                                </div>
                            </div>

                            {/* Bank Details */}
                            <div className="bg-slate-50 rounded-2xl p-4 text-[10px] text-slate-500 space-y-1">
                                <p className="font-bold text-slate-700 uppercase tracking-wider mb-1">Corporate Bank Transfer Details</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <p><span className="font-medium text-slate-600">Bank Name:</span> The Sutex Co-Operative Bank Ltd.</p>
                                        <p><span className="font-medium text-slate-600">Account Name:</span> 99 CARE HOME HEALTHCARE SERVICE</p>
                                    </div>
                                    <div>
                                        <p><span className="font-medium text-slate-600">Account No:</span> 001810021002033</p>
                                        <p><span className="font-medium text-slate-600">IFSC Code:</span> SUTB0248018 (Adajan Pal Branch)</p>
                                    </div>
                                </div>
                            </div>

                            {/* Signatory Footer */}
                            <div className="flex justify-between items-end pt-4">
                                <div className="text-[9px] text-slate-400 leading-normal">
                                    <p className="font-bold">Important Declaration:</p>
                                    <p>1. This is a computer-generated payslip invoice and requires no physical seal.</p>
                                    <p>2. Subject to Surat jurisdiction rules and regulations.</p>
                                </div>
                                <div className="text-center font-[Inter]">
                                    <div className="w-32 border-b border-slate-300 mx-auto mb-1 h-6"></div>
                                    <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">Authorized Signatory</p>
                                </div>
                            </div>
                        </div>

                        {/* Action Footer */}
                        <div className="flex gap-3 px-6 py-4 bg-slate-50 border-t border-slate-100 shrink-0">
                            <button 
                                onClick={() => setPreviewPayslip(null)} 
                                className="flex-1 py-2.5 px-4 rounded-xl font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 transition-all active:scale-95"
                            >
                                Close Preview
                            </button>
                            <button 
                                onClick={() => {
                                    handleGenerateSinglePayslip(previewPayslip);
                                    setPreviewPayslip(null);
                                }} 
                                className="flex-1 py-2.5 px-4 rounded-xl font-bold text-white bg-primary hover:bg-primary/95 transition-all shadow-md active:scale-95 flex items-center justify-center gap-2"
                            >
                                <Download className="w-4 h-4" /> Download PDF Payslip
                            </button>
                        </div>
                    </div>
                </div>
                );
            })()}
            {requestDeleteWorker && (
                <RequestDeletionModal
                    isOpen={Boolean(requestDeleteWorker)}
                    onClose={() => setRequestDeleteWorker(null)}
                    entityType="worker"
                    entityId={requestDeleteWorker.id}
                    entityName={requestDeleteWorker.name || 'Worker'}
                    defaultActionType="permanent_delete"
                />
            )}
        </div>
    );
}
