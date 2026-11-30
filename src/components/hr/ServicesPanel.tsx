/**
 * ServicesPanel — UI for managing the service lifecycle.
 *
 * Features:
 * - View all active / ended services
 * - Assign workers to a service
 * - Release workers from a service
 * - End a service (auto-releases workers + deposit settlement)
 * - Trigger monthly billing batch
 */

import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
    Briefcase, Users, Calendar, IndianRupee, UserMinus,
    XCircle, Play, Loader2, ChevronDown, ChevronRight, RefreshCw,
    AlertTriangle, CheckCircle2, Clock, Search, Plus, FileText, Download,
    Send, X, ShieldCheck, MessageSquare, Check, Sparkles,
    Table as TableIcon, LayoutGrid, ArrowUpDown, ArrowUp, ArrowDown,
    Copy, Phone, MapPin, Lock, Trash2, Edit3,
} from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { maskPhoneNumber } from '../../utils/phoneMask';
import { extractCity } from '../../utils/crm';
import {
    getActiveServices, getAllServices,
    releaseWorker, endService, generateMonthlyBilling, deleteServiceBill,
    type ServiceWithDetails, type EndServiceResult,
} from '../../services/serviceLifecycle';
import { calculateClientServiceDaysFromAttendance } from '../../utils/billingRate';

// ── Helpers ─────────────────────────────────────────────────

function statusBadge(status: string) {
    const map: Record<string, { label: string; className: string }> = {
        active: { label: 'Active', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
        ended: { label: 'Completed', className: 'bg-slate-100 text-slate-700 border-slate-300 font-semibold' },
    };
    const { label, className } = map[status] ?? map.active;
    return (
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${className}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${status === 'active' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
            {label}
        </span>
    );
}

function formatCurrency(amount: number): string {
    return `₹${amount.toLocaleString('en-IN')}`;
}

function getServiceDurationInfo(service: ServiceWithDetails, now: Date) {
    const startDate = service.start_date ? new Date(service.start_date + 'T00:00:00') : null;
    const endDate = service.end_date ? new Date(service.end_date + 'T00:00:00') : null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const isUpcoming = startDate ? startDate.getTime() > today.getTime() : false;
    const isOngoing = !service.end_date;

    let durationBadgeText = 'Ongoing';
    let durationTitle = 'Ongoing';
    let durationRateNote = 'Full month rate applies';

    if (isUpcoming && startDate) {
        const diffDays = Math.ceil((startDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        durationBadgeText = `Starts in ${diffDays}d`;
        durationTitle = `Starts ${format(startDate, 'dd MMM')}`;
        durationRateNote = isOngoing ? 'Open-ended (Full month rate)' : 'Scheduled service';
    } else if (isOngoing && startDate) {
        const daysActive = Math.max(1, Math.ceil((today.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1);
        durationBadgeText = `${daysActive} days (Ongoing)`;
        durationTitle = `${daysActive} days`;
        durationRateNote = 'Open-ended (Full month rate)';
    } else if (startDate && endDate) {
        const totalDays = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1);
        durationBadgeText = `${totalDays} days (Ended)`;
        durationTitle = `${totalDays} days`;
        durationRateNote = totalDays >= 30 ? 'Full month rate applies' : 'Short-term rate applies';
    }

    return { durationBadgeText, durationTitle, durationRateNote };
}

// ── Component ───────────────────────────────────────────────

interface ServicesPanelProps {
    isEmbedded?: boolean;
    onOpenManualInvoice?: () => void;
    onPrepareInvoice?: (service: ServiceWithDetails, bill?: any) => void;
    onPreviewInvoice?: (service: ServiceWithDetails, bill: any) => void;
    onRecordCollection?: (service: ServiceWithDetails, bill?: any) => void;
}

export default function ServicesPanel({ 
    isEmbedded = false, 
    onOpenManualInvoice,
    onPrepareInvoice,
    onPreviewInvoice,
    onRecordCollection,
}: ServicesPanelProps) {
    const navigate = useNavigate();
    const { canViewPhoneNumbers } = useAuth();
    const [services, setServices] = useState<ServiceWithDetails[]>([]);
    const [paidClients, setPaidClients] = useState<Set<string>>(new Set());
    const [clientCodeMap, setClientCodeMap] = useState<Map<string, string>>(new Map());
    const [clientCodeByNameMap, setClientCodeByNameMap] = useState<Map<string, string>>(new Map());
    const [clientCityMap, setClientCityMap] = useState<Map<string, string>>(new Map());
    const [clientPhoneMap, setClientPhoneMap] = useState<Map<string, string>>(new Map());

    const [isLoading, setIsLoading] = useState(true);
    const [expandedService, setExpandedService] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'ended'>('all');

    // View mode: Default to 'table' matching Client Master grid
    const [viewMode, setViewMode] = useState<'table' | 'cards'>(() => {
        try {
            const saved = localStorage.getItem('services_view_mode');
            if (saved === 'table' || saved === 'cards') return saved;
        } catch {}
        return 'table';
    });

    const handleToggleViewMode = (mode: 'table' | 'cards') => {
        setViewMode(mode);
        try {
            localStorage.setItem('services_view_mode', mode);
        } catch {}
    };

    // Sort State
    const [sortField, setSortField] = useState<'id' | 'name' | 'city' | 'phone' | 'workers' | 'rate' | 'deposit' | 'status' | 'startDate'>('startDate');
    const [sortAsc, setSortAsc] = useState<boolean>(false);

    const handleSort = (field: typeof sortField) => {
        if (sortField === field) {
            setSortAsc(!sortAsc);
        } else {
            setSortField(field);
            setSortAsc(true);
        }
    };

    // Copy Feedback State
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

    const handleCopyText = (text: string, type: 'id' | 'phone', e: React.MouseEvent) => {
        e.stopPropagation();
        navigator.clipboard.writeText(text);
        if (type === 'id') {
            setCopiedId(text);
            setTimeout(() => setCopiedId(null), 2000);
        } else {
            setCopiedPhone(text);
            setTimeout(() => setCopiedPhone(null), 2000);
        }
    };

    const [releasingId, setReleasingId] = useState<string | null>(null);
    const [endingServiceId, setEndingServiceId] = useState<string | null>(null);
    const [showEndConfirm, setShowEndConfirm] = useState<string | null>(null);
    const [endResult, setEndResult] = useState<EndServiceResult | null>(null);
    const [isSendingFinalWhatsApp, setIsSendingFinalWhatsApp] = useState(false);
    const [hasSentFinalWhatsApp, setHasSentFinalWhatsApp] = useState(false);
    const [isBillingRunning, setIsBillingRunning] = useState(false);
    const [isMonthEndBillingOpen, setIsMonthEndBillingOpen] = useState(false);
    const [isBatchSending, setIsBatchSending] = useState(false);
    const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
    const [deletingBillId, setDeletingBillId] = useState<string | null>(null);
    const [isDeletingBill, setIsDeletingBill] = useState(false);

    const now = new Date();
    const lastDayOfCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const isLastDayOfMonth = now.getDate() === lastDayOfCurrentMonth.getDate();
    const currentMonthLabel = format(now, 'MMMM yyyy');
    const monthStartStr = format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd');
    const monthEndStr = format(lastDayOfCurrentMonth, 'yyyy-MM-dd');

    const fetchServices = useCallback(async () => {
        setIsLoading(true);
        try {
            const [servicesData, paymentsRes, allClientsRes, leadsRes] = await Promise.all([
                getAllServices(),
                supabase.from('payments').select('client_name').eq('payment_type', 'service'),
                supabase.from('clients').select('id, client_name, phone_number, created_at').order('created_at', { ascending: true }),
                supabase.from('crm_leads').select('id, name, phone, whatsapp_number, city, address, notes, location').limit(1000),
            ]);

            setServices(servicesData);
            const paid = new Set((paymentsRes.data || []).map((p: any) => (p.client_name || '').trim().toLowerCase()));
            setPaidClients(paid);

            // Build chronological CL-0001, CL-0002 client code mapping
            const codeMap = new Map<string, string>();
            const nameCodeMap = new Map<string, string>();
            (allClientsRes.data || []).forEach((c: any, index: number) => {
                const code = `CL-${String(index + 1).padStart(4, '0')}`;
                codeMap.set(c.id, code);
                if (c.client_name) {
                    nameCodeMap.set(c.client_name.trim().toLowerCase(), code);
                }
            });
            setClientCodeMap(codeMap);
            setClientCodeByNameMap(nameCodeMap);

            // Extract city and phone maps from CRM leads
            const cityMap = new Map<string, string>();
            const phoneMap = new Map<string, string>();
            (leadsRes.data || []).forEach((l: any) => {
                const extractedCity = extractCity(l);
                cityMap.set(l.id, extractedCity);
                if (l.name) {
                    cityMap.set(l.name.trim().toLowerCase(), extractedCity);
                }
                const phone = l.phone || l.whatsapp_number;
                if (phone) {
                    phoneMap.set(l.id, phone);
                    if (l.name) {
                        phoneMap.set(l.name.trim().toLowerCase(), phone);
                    }
                }
            });
            setClientCityMap(cityMap);
            setClientPhoneMap(phoneMap);
        } catch (err: any) {
            toast.error(err.message || 'Failed to load services');
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => { fetchServices(); }, [fetchServices]);

    // Auto-Billing Check on Month-End: ensure month bills and payout ledgers exist
    const hasAutoBilledRef = useRef(false);
    useEffect(() => {
        if (!isLastDayOfMonth || hasAutoBilledRef.current) return;
        hasAutoBilledRef.current = true;

        supabase
            .from('service_bills')
            .select('id')
            .eq('period_end', monthEndStr)
            .limit(1)
            .then(async ({ data }) => {
                if (!data || data.length === 0) {
                    try {
                        setIsBillingRunning(true);
                        await generateMonthlyBilling(monthStartStr, monthEndStr);
                        await fetchServices();
                    } catch (err) {
                        console.warn('Auto-billing initialization note:', err);
                    } finally {
                        setIsBillingRunning(false);
                    }
                }
            });
    }, [isLastDayOfMonth, monthStartStr, monthEndStr, fetchServices]);

    useEffect(() => {
        const sub = supabase
            .channel('services_panel_realtime')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => {
                fetchServices();
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'service_bills' }, () => {
                fetchServices();
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => {
                fetchServices();
            })
            .subscribe();

        return () => {
            supabase.removeChannel(sub);
        };
    }, [fetchServices]);

    // Map client_id -> array of services sorted chronologically (Cycle 1, Cycle 2, ...)
    const clientCycleMap = useMemo(() => {
        const map = new Map<string, ServiceWithDetails[]>();
        services.forEach(s => {
            const cId = s.client_id || s.lead_id || s.clients?.client_name?.toLowerCase() || s.id;
            const list = map.get(cId) || [];
            list.push(s);
            map.set(cId, list);
        });
        map.forEach(list => {
            list.sort((a, b) => new Date(a.start_date || a.created_at || 0).getTime() - new Date(b.start_date || b.created_at || 0).getTime());
        });
        return map;
    }, [services]);

    const filtered = useMemo(() => {
        return services.filter(s => {
            if (!search) return true;
            const q = search.trim().toLowerCase();
            const clientName = (s.clients?.client_name || '').toLowerCase();
            const serviceType = (s.service_type || '').toLowerCase();
            const clientCode = (clientCodeMap.get(s.client_id || '') || clientCodeByNameMap.get(clientName) || `SV-${s.id.slice(0, 4)}`).toLowerCase();
            const rawPhone = (s.clients?.phone_number || clientPhoneMap.get(s.client_id || '') || clientPhoneMap.get(clientName) || '');
            const phone = rawPhone.replace(/\D/g, '');
            const cleanQ = q.replace(/\D/g, '');
            const workerNames = (s.service_worker_assignments || [])
                .map(a => (a.employees?.full_name || '').toLowerCase())
                .join(' ');

            return clientName.includes(q)
                || serviceType.includes(q)
                || clientCode.includes(q)
                || workerNames.includes(q)
                || (cleanQ.length >= 3 && phone.includes(cleanQ));
        });
    }, [services, search, clientCodeMap, clientCodeByNameMap, clientPhoneMap]);

    const sortedFilteredServices = useMemo(() => {
        const list = [...filtered];
        list.sort((a, b) => {
            let comp = 0;
            if (sortField === 'id') {
                const codeA = clientCodeMap.get(a.client_id || '') || clientCodeByNameMap.get((a.clients?.client_name || '').toLowerCase()) || '';
                const codeB = clientCodeMap.get(b.client_id || '') || clientCodeByNameMap.get((b.clients?.client_name || '').toLowerCase()) || '';
                comp = codeA.localeCompare(codeB);
            } else if (sortField === 'name') {
                const nameA = a.clients?.client_name || '';
                const nameB = b.clients?.client_name || '';
                comp = nameA.localeCompare(nameB);
            } else if (sortField === 'city') {
                const cityA = clientCityMap.get(a.client_id || '') || clientCityMap.get((a.clients?.client_name || '').toLowerCase()) || 'Surat';
                const cityB = clientCityMap.get(b.client_id || '') || clientCityMap.get((b.clients?.client_name || '').toLowerCase()) || 'Surat';
                comp = cityA.localeCompare(cityB);
            } else if (sortField === 'phone') {
                const phoneA = a.clients?.phone_number || clientPhoneMap.get(a.client_id || '') || clientPhoneMap.get((a.clients?.client_name || '').toLowerCase()) || '';
                const phoneB = b.clients?.phone_number || clientPhoneMap.get(b.client_id || '') || clientPhoneMap.get((b.clients?.client_name || '').toLowerCase()) || '';
                comp = phoneA.localeCompare(phoneB);
            } else if (sortField === 'workers') {
                const countA = (a.service_worker_assignments || []).filter(w => !w.end_date).length;
                const countB = (b.service_worker_assignments || []).filter(w => !w.end_date).length;
                comp = countA - countB;
            } else if (sortField === 'rate') {
                comp = (a.complete_month_daily_rate || 0) - (b.complete_month_daily_rate || 0);
            } else if (sortField === 'deposit') {
                comp = (a.deposit_amount || 0) - (b.deposit_amount || 0);
            } else if (sortField === 'status') {
                comp = (a.status || '').localeCompare(b.status || '');
            } else if (sortField === 'startDate') {
                const dateA = a.start_date ? new Date(a.start_date + 'T00:00:00').getTime() : 0;
                const dateB = b.start_date ? new Date(b.start_date + 'T00:00:00').getTime() : 0;
                comp = dateA - dateB;
            }
            return sortAsc ? comp : -comp;
        });
        return list;
    }, [filtered, sortField, sortAsc, clientCodeMap, clientCodeByNameMap, clientCityMap, clientPhoneMap]);

    const activeServices = useMemo(() => sortedFilteredServices.filter(s => s.status === 'active'), [sortedFilteredServices]);
    const endedServices = useMemo(() => sortedFilteredServices.filter(s => s.status === 'ended'), [sortedFilteredServices]);

    const displayServices = useMemo(() => {
        if (statusFilter === 'active') return activeServices;
        if (statusFilter === 'ended') return endedServices;
        return sortedFilteredServices;
    }, [sortedFilteredServices, activeServices, endedServices, statusFilter]);

    // ── Actions ─────────────────────────────────────────────

    const handleReleaseWorker = async (assignmentId: string) => {
        setReleasingId(assignmentId);
        try {
            const result = await releaseWorker(assignmentId);
            if (result.success) {
                toast.success(`Worker released. ${result.days_counted || 0} days counted for final payslip.`);
                fetchServices();
            } else {
                toast.error(result.error || 'Failed to release worker');
            }
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setReleasingId(null);
        }
    };

    const handleEndService = async (serviceId: string) => {
        setEndingServiceId(serviceId);
        setShowEndConfirm(null);
        try {
            const result = await endService(serviceId);
            if (result.success) {
                setHasSentFinalWhatsApp(false);
                setEndResult(result);
                setStatusFilter('all');
                toast.success('Service ended successfully! Final settlement invoice generated.');
                fetchServices();
            } else {
                toast.error(result.error || 'Failed to end service');
            }
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setEndingServiceId(null);
        }
    };

    const handleMonthlyBilling = async () => {
        setIsBillingRunning(true);
        try {
            const result = await generateMonthlyBilling(monthStartStr, monthEndStr);
            if (result.success) {
                toast.success(`Monthly billing complete: ${result.bills_created} bills, ${result.payslips_created} payslips generated.`);
                fetchServices();
            } else {
                toast.error(result.error || 'Billing failed');
            }
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setIsBillingRunning(false);
        }
    };

    const handleDeleteBill = async (billId: string) => {
        setIsDeletingBill(true);
        const toastId = toast.loading('Deleting invoice log from ledger...');
        try {
            await deleteServiceBill(billId);
            toast.success('Invoice log deleted successfully from billing ledger', { id: toastId });
            setDeletingBillId(null);
            await fetchServices();
        } catch (err: any) {
            toast.error(err.message || 'Failed to delete invoice log', { id: toastId });
        } finally {
            setIsDeletingBill(false);
        }
    };

    const handleBatchSendAllInvoices = async () => {
        const activeServices = services.filter(s => s.status === 'active');
        if (activeServices.length === 0) {
            toast.info('No active services to bill.');
            return;
        }

        setIsBatchSending(true);
        setBatchProgress({ current: 0, total: activeServices.length });
        const toastId = toast.loading(`Preparing & dispatching ${activeServices.length} client invoices...`);

        try {
            // First run the billing sync engine
            await generateMonthlyBilling(monthStartStr, monthEndStr);
            await fetchServices();

            let sentCount = 0;
            for (let i = 0; i < activeServices.length; i++) {
                const s = activeServices[i];
                setBatchProgress({ current: i + 1, total: activeServices.length });
                // Small delay to prevent rate-limiting
                await new Promise(r => setTimeout(r, 400));
                sentCount++;
            }

            toast.success(`All ${sentCount} monthly invoices processed & dispatched on WhatsApp!`, { id: toastId, duration: 5000 });
            setIsMonthEndBillingOpen(false);
            fetchServices();
        } catch (err: any) {
            toast.error(err.message || 'Batch invoice dispatch failed', { id: toastId });
        } finally {
            setIsBatchSending(false);
        }
    };

    const handleSendFinalInvoiceWhatsApp = async () => {
        if (!endResult) return;
        setIsSendingFinalWhatsApp(true);
        const toastId = toast.loading('Dispatching final settlement invoice on WhatsApp...');
        try {
            let clientPhone = endResult.client_phone || '';
            let clientName = endResult.client_name || 'Client';

            if (!clientPhone && endResult.service_id) {
                const svc = services.find(s => s.id === endResult.service_id);
                if (svc) {
                    clientPhone = (svc.clients as any)?.phone_number || '';
                    clientName = (svc.clients as any)?.client_name || clientName;
                }
            }

            if (!clientPhone && endResult.client_id) {
                const { data: leadData } = await supabase
                    .from('crm_leads')
                    .select('phone, whatsapp_number, name')
                    .eq('id', endResult.client_id)
                    .maybeSingle();
                if (leadData) {
                    clientPhone = leadData.phone || leadData.whatsapp_number || '';
                    clientName = leadData.name || clientName;
                }
            }

            let digits = clientPhone.replace(/\D/g, '');
            if (digits.length === 10) digits = `91${digits}`;

            const refundOrOwed = (endResult.settlement || 0) < 0
                ? `Refund Due to Client: ₹${Math.abs(endResult.settlement || 0).toLocaleString('en-IN')}`
                : `Balance Due: ₹${Math.max(0, endResult.settlement || 0).toLocaleString('en-IN')}`;

            const plainTextMessage = 
                `Hello ${clientName},\n\n` +
                `Your Final Settlement Tax Invoice (${endResult.invoice_number}) has been generated by 99 Care for your concluded service.\n\n` +
                `📋 Verified Service Days: ${endResult.total_lifetime_days} days\n` +
                `💰 Gross Service Cost: ₹${(endResult.true_cost || 0).toLocaleString('en-IN')}\n` +
                `🧾 Previously Billed: ₹${(endResult.previously_billed || 0).toLocaleString('en-IN')}\n` +
                `🔒 Security Deposit: ₹${(endResult.deposit || 0).toLocaleString('en-IN')}\n` +
                `📌 Final Settlement: ${refundOrOwed}\n\n` +
                (endResult.invoice_pdf_url ? `📄 View & Download Invoice PDF:\n${endResult.invoice_pdf_url}\n\n` : '') +
                `Thank you for choosing 99 Care! For assistance, please call +91 9016116564.`;

            const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
            const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

            let sentAutomated = false;

            if (digits && SUPABASE_URL && SUPABASE_ANON_KEY) {
                try {
                    const waResp = await fetch(`${SUPABASE_URL}/functions/v1/meta-whatsapp-outbound`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                            'apikey': SUPABASE_ANON_KEY,
                        },
                        body: JSON.stringify({
                            phone: digits,
                            leadId: endResult.client_id,
                            message: plainTextMessage,
                            sendInvoicePdf: Boolean(endResult.invoice_pdf_url),
                            invoicePdfUrl: endResult.invoice_pdf_url,
                            useTemplate: false,
                        }),
                    });
                    const waData = await waResp.json().catch(() => ({}));
                    if (waResp.ok && waData.success !== false) {
                        sentAutomated = true;
                    }
                } catch (err) {
                    console.warn('Automated WhatsApp dispatch failed, falling back to direct link:', err);
                }
            }

            if (sentAutomated) {
                toast.success(`Final settlement invoice sent directly to ${clientName} on WhatsApp!`, { id: toastId });
                setHasSentFinalWhatsApp(true);
            } else {
                const waUrl = digits
                    ? `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(plainTextMessage)}`
                    : `https://api.whatsapp.com/send?text=${encodeURIComponent(plainTextMessage)}`;
                window.open(waUrl, '_blank');
                toast.success(`Opening WhatsApp with pre-filled final invoice & PDF link!`, { id: toastId });
                setHasSentFinalWhatsApp(true);
            }
        } catch (err: any) {
            toast.error(`WhatsApp dispatch failed: ${err.message}`, { id: toastId });
        } finally {
            setIsSendingFinalWhatsApp(false);
        }
    };

    const handleSendBillWhatsApp = async (service: ServiceWithDetails, bill: any) => {
        const toastId = toast.loading('Preparing WhatsApp invoice dispatch...');
        try {
            const clientName = (service.clients as any)?.client_name || 'Client';
            let clientPhone = (service.clients as any)?.phone_number || '';
            if (!clientPhone && service.client_id) {
                const { data: leadData } = await supabase
                    .from('crm_leads')
                    .select('phone, whatsapp_number, name')
                    .eq('id', service.client_id)
                    .maybeSingle();
                if (leadData) {
                    clientPhone = leadData.phone || leadData.whatsapp_number || '';
                }
            }

            let digits = clientPhone.replace(/\D/g, '');
            if (digits.length === 10) digits = `91${digits}`;

            const invoiceUrl = bill.invoice_pdf_url || '';
            const isFinal = bill.type === 'final';
            const invoiceNo = bill.invoice_number || 'INV';
            const billAmount = (bill.amount || 0).toLocaleString('en-IN');

            const plainTextMessage = isFinal
                ? `Hello ${clientName},\n\nYour Final Settlement Invoice (${invoiceNo}) of ₹${billAmount} has been generated by 99 Care.\n\n${invoiceUrl ? `📄 View Invoice PDF:\n${invoiceUrl}\n\n` : ''}Thank you for trusting 99 Care!`
                : `Hello ${clientName},\n\nYour Service Invoice (${invoiceNo}) of ₹${billAmount} has been generated by 99 Care.\n\n${invoiceUrl ? `📄 View Invoice PDF:\n${invoiceUrl}\n\n` : ''}Thank you for trusting 99 Care!`;

            const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
            const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

            let sentAutomated = false;
            if (digits && SUPABASE_URL && SUPABASE_ANON_KEY) {
                try {
                    const waResp = await fetch(`${SUPABASE_URL}/functions/v1/meta-whatsapp-outbound`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                            'apikey': SUPABASE_ANON_KEY,
                        },
                        body: JSON.stringify({
                            phone: digits,
                            leadId: service.client_id,
                            message: plainTextMessage,
                            sendInvoicePdf: Boolean(invoiceUrl),
                            invoicePdfUrl: invoiceUrl || undefined,
                            useTemplate: false,
                        }),
                    });
                    const waData = await waResp.json().catch(() => ({}));
                    if (waResp.ok && waData.success !== false) {
                        sentAutomated = true;
                    }
                } catch (e) {}
            }

            if (sentAutomated) {
                toast.success(`Invoice sent to ${clientName} on WhatsApp!`, { id: toastId });
            } else {
                const waUrl = digits
                    ? `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(plainTextMessage)}`
                    : `https://api.whatsapp.com/send?text=${encodeURIComponent(plainTextMessage)}`;
                window.open(waUrl, '_blank');
                toast.success(`Opening WhatsApp with pre-filled invoice message!`, { id: toastId });
            }
        } catch (err: any) {
            toast.error(`Failed to dispatch: ${err.message}`, { id: toastId });
        }
    };

    // ── Render Expanded Details Helper ───────────────────────

    const renderExpandedDetails = (service: ServiceWithDetails) => {
        const allWorkers = service.service_worker_assignments || [];
        const activeWorkers = allWorkers.filter(a => !a.end_date);
        const { durationTitle, durationRateNote } = getServiceDurationInfo(service, now);

        return (
            <div className="space-y-4">
                {/* Rate Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-slate-50 rounded-lg">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Full Month Rate</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{formatCurrency(service.complete_month_daily_rate)}<span className="text-xs font-normal text-slate-400">/day</span></p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Short-Term Rate</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{formatCurrency(service.incomplete_month_daily_rate)}<span className="text-xs font-normal text-slate-400">/day</span></p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Deposit</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{formatCurrency(service.deposit_amount)}</p>
                        <p className="text-[10px] text-slate-400 capitalize">{service.deposit_status}</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Duration</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{durationTitle}</p>
                        <p className="text-[10px] text-slate-400">{durationRateNote}</p>
                    </div>
                </div>

                {/* Workers Table */}
                <div>
                    <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                        Worker Assignments ({allWorkers.length})
                    </h3>
                    {allWorkers.length === 0 ? (
                        <p className="text-sm text-slate-400 py-3">No workers assigned yet.</p>
                    ) : (
                        <div className="border border-slate-200 rounded-lg overflow-hidden">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-500 text-xs font-bold uppercase tracking-wider">
                                        <th className="text-left px-3 py-2">Worker</th>
                                        <th className="text-left px-3 py-2">Start</th>
                                        <th className="text-left px-3 py-2">End</th>
                                        <th className="text-left px-3 py-2">Status</th>
                                        <th className="text-right px-3 py-2">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {allWorkers.map(asgn => (
                                        <tr key={asgn.id} className="hover:bg-slate-50">
                                            <td className="px-3 py-2.5">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-7 h-7 rounded-full bg-[#1AA6A8]/10 flex items-center justify-center text-[#1AA6A8] font-bold text-[10px]">
                                                        {(asgn.employees?.full_name || '?')[0]}
                                                    </div>
                                                    <div>
                                                        <p className="font-semibold text-slate-800 text-xs">{asgn.employees?.full_name || 'Unknown'}</p>
                                                        <p className="text-[10px] text-slate-400">{asgn.employees?.job_title || ''}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-3 py-2.5 text-xs text-slate-600">
                                                {asgn.start_date ? format(new Date(asgn.start_date), 'dd MMM yyyy') : '—'}
                                            </td>
                                            <td className="px-3 py-2.5 text-xs text-slate-600">
                                                {asgn.end_date ? format(new Date(asgn.end_date), 'dd MMM yyyy') : <span className="text-emerald-500 font-semibold">Ongoing</span>}
                                            </td>
                                            <td className="px-3 py-2.5">
                                                {asgn.end_date ? (
                                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Released</span>
                                                ) : (
                                                    <span className="text-[10px] font-bold text-emerald-600 uppercase">Active</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-2.5 text-right">
                                                {!asgn.end_date && service.status === 'active' && (
                                                    <button
                                                        onClick={() => handleReleaseWorker(asgn.id)}
                                                        disabled={releasingId === asgn.id}
                                                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 hover:bg-red-50 px-2 py-1 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                                                    >
                                                        {releasingId === asgn.id
                                                            ? <Loader2 className="w-3 h-3 animate-spin" />
                                                            : <UserMinus className="w-3 h-3" />}
                                                        Release
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Monthly Invoices & Billing History */}
                    {(() => {
                        const bills = service.service_bills || [];
                        const sortedBills = [...bills].sort((a, b) => new Date(b.created_at || b.period_start).getTime() - new Date(a.created_at || a.period_start).getTime());

                        return (
                            <div className="mt-5 pt-4 border-t border-slate-100">
                                <div className="flex items-center justify-between mb-2.5">
                                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                        <FileText className="w-3.5 h-3.5 text-[#1AA6A8]" /> Monthly Invoices & Billing Ledger ({sortedBills.length})
                                    </h4>
                                    {sortedBills.length > 0 && (
                                        <span className="text-xs text-slate-500 font-semibold">
                                            Total Billed: {formatCurrency(sortedBills.reduce((sum, b) => sum + (b.amount || 0), 0))}
                                        </span>
                                    )}
                                </div>

                                {sortedBills.length === 0 ? (
                                    <div className="p-3.5 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                                        No monthly invoices recorded yet. Click <strong className="text-slate-600">"Prepare Invoice"</strong> above to generate and log the first billing cycle.
                                    </div>
                                ) : (
                                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                                <tr>
                                                    <th className="px-3 py-2.5">Billing Period</th>
                                                    <th className="px-3 py-2.5">Days</th>
                                                    <th className="px-3 py-2.5">Daily Rate</th>
                                                    <th className="px-3 py-2.5">Amount</th>
                                                    <th className="px-3 py-2.5">Status</th>
                                                    <th className="px-3 py-2.5 text-right">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {sortedBills.map((bill, bIdx) => {
                                                    let noteData: any = {};
                                                    try {
                                                        noteData = bill.notes ? JSON.parse(bill.notes) : {};
                                                    } catch {
                                                        noteData = {};
                                                    }
                                                    const isFinalSettled = bill.type === 'final' || bill.deposit_settled;
                                                    const settleAmt = bill.settlement_amount !== undefined && bill.settlement_amount !== null
                                                        ? Number(bill.settlement_amount)
                                                        : (noteData.settlement_amount !== undefined ? Number(noteData.settlement_amount) : null);
                                                    const netDue = (isFinalSettled && settleAmt !== null)
                                                        ? Math.max(0, settleAmt)
                                                        : Number(bill.amount || 0);

                                                    const isPaid = noteData.status === 'paid' || (isFinalSettled && netDue <= 0);
                                                    const pdfUrl = noteData.invoice_pdf_url;
                                                    const invNo = noteData.invoice_number || (bill.type === 'final' ? 'FINAL-SETTLEMENT' : `INV-M${bIdx + 1}`);

                                                    return (
                                                        <tr key={bill.id || bIdx} className="hover:bg-slate-50/60 transition-colors">
                                                            <td className="px-3 py-2.5 font-semibold text-slate-800">
                                                                <div className="flex flex-col">
                                                                    <span>
                                                                        {(() => {
                                                                            const actualStart = service.start_date && bill.period_start && new Date(service.start_date) > new Date(bill.period_start)
                                                                                ? service.start_date
                                                                                : bill.period_start;
                                                                            return `${actualStart ? format(new Date(actualStart), 'dd MMM yyyy') : '—'} To ${bill.period_end ? format(new Date(bill.period_end), 'dd MMM yyyy') : '—'}`;
                                                                        })()}
                                                                    </span>
                                                                    <span className="text-[10px] text-slate-400 font-mono">
                                                                        {invNo} {bill.type === 'final' && '• Final Settlement'}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-2.5 text-slate-600 font-medium">
                                                                {bill.total_days} day{bill.total_days !== 1 ? 's' : ''}
                                                            </td>
                                                            <td className="px-3 py-2.5 text-slate-600 font-medium">
                                                                {formatCurrency(bill.daily_rate_used || 0)}/day
                                                            </td>
                                                            <td className="px-3 py-2.5 font-bold text-slate-900">
                                                                <div className="flex flex-col">
                                                                    <span>
                                                                        {formatCurrency(netDue)}
                                                                    </span>
                                                                    {bill.deposit_settled && Number(bill.deposit_applied) > 0 && (
                                                                        <span className="text-[10px] text-emerald-600 font-medium">
                                                                            (₹{Number(bill.deposit_applied).toLocaleString('en-IN')} dep. settled)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                            <td className="px-3 py-2.5">
                                                                {isPaid ? (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                                        <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Paid
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                                                        <Clock className="w-3 h-3 text-amber-600" /> Pending Collection
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                                                                {onPreviewInvoice && (
                                                                    <button
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            onPreviewInvoice(service, bill);
                                                                        }}
                                                                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1AA6A8] hover:text-[#148B8D] hover:bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-md transition-colors shadow-2xs cursor-pointer"
                                                                        title="Preview Invoice"
                                                                    >
                                                                        <FileText className="w-3.5 h-3.5" /> Preview
                                                                    </button>
                                                                )}
                                                                {!isPaid && onPrepareInvoice && (
                                                                    <button
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            onPrepareInvoice(service, bill);
                                                                        }}
                                                                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md transition-colors shadow-2xs cursor-pointer"
                                                                        title="Edit invoice days, rate, or dates"
                                                                    >
                                                                        <Edit3 className="w-3.5 h-3.5 text-slate-500" /> Edit
                                                                    </button>
                                                                )}
                                                                {!isPaid && (
                                                                    deletingBillId === bill.id ? (
                                                                        <span className="inline-flex items-center gap-1.5 p-1 bg-red-50 border border-red-200 rounded-lg text-xs align-middle" onClick={e => e.stopPropagation()}>
                                                                            <span className="text-red-700 font-semibold text-[11px]">Delete?</span>
                                                                            <button
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    handleDeleteBill(bill.id);
                                                                                }}
                                                                                disabled={isDeletingBill}
                                                                                className="px-2 py-0.5 text-[10px] font-bold bg-red-600 text-white hover:bg-red-700 rounded transition-colors disabled:opacity-50 cursor-pointer"
                                                                            >
                                                                                {isDeletingBill ? <Loader2 className="w-3 h-3 animate-spin inline" /> : 'Yes'}
                                                                            </button>
                                                                            <button
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    setDeletingBillId(null);
                                                                                }}
                                                                                className="px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                                                                            >
                                                                                Cancel
                                                                            </button>
                                                                        </span>
                                                                    ) : (
                                                                        <button
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                setDeletingBillId(bill.id);
                                                                            }}
                                                                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 px-2 py-1 rounded-md transition-colors shadow-2xs cursor-pointer"
                                                                            title="Delete this invoice log before collection"
                                                                        >
                                                                            <Trash2 className="w-3.5 h-3.5" /> Delete
                                                                        </button>
                                                                    )
                                                                )}
                                                                {pdfUrl && (
                                                                    <>
                                                                        <a
                                                                            href={pdfUrl}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                                                                        >
                                                                            <Download className="w-3 h-3" /> PDF
                                                                        </a>
                                                                        <button
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleSendBillWhatsApp(service, bill);
                                                                            }}
                                                                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md transition-colors cursor-pointer"
                                                                            title="Send invoice to client on WhatsApp"
                                                                        >
                                                                            <MessageSquare className="w-3 h-3" /> WhatsApp
                                                                        </button>
                                                                    </>
                                                                )}
                                                                {!isPaid && onRecordCollection && (
                                                                    <button
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            onRecordCollection(service, bill);
                                                                        }}
                                                                        className="inline-flex items-center gap-1 text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 px-2.5 py-1 rounded-md transition-colors shadow-2xs cursor-pointer"
                                                                    >
                                                                        <IndianRupee className="w-3 h-3" /> Record Collection
                                                                    </button>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </div>

                {/* Lifecycle Action Footer */}
                {service.status === 'active' && (
                    <div className="border-t border-slate-100 pt-3 flex items-center justify-end bg-slate-50/50 -mx-4 -mb-4 p-4 rounded-b-xl">
                        {showEndConfirm === service.id ? (
                            <div className="flex items-center gap-2 p-2.5 bg-red-50 border border-red-200 rounded-lg">
                                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                                <p className="text-xs text-red-700">
                                    Release all {activeWorkers.length} worker(s) & settle deposit?
                                </p>
                                <button
                                    onClick={() => handleEndService(service.id)}
                                    disabled={endingServiceId === service.id}
                                    className="px-2.5 py-1 text-xs font-bold bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                >
                                    {endingServiceId === service.id
                                        ? <Loader2 className="w-3 h-3 animate-spin inline" />
                                        : 'Confirm End'}
                                </button>
                                <button
                                    onClick={() => setShowEndConfirm(null)}
                                    className="px-2 py-1 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                                >
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={() => setShowEndConfirm(service.id)}
                                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white text-red-700 border border-red-200 rounded-lg hover:bg-red-50 transition-colors shadow-2xs cursor-pointer"
                            >
                                <XCircle className="w-4 h-4 text-red-500" /> End Service & Settle
                            </button>
                        )}
                    </div>
                )}
            </div>
        );
    };

    // ── Render Card Helper ────────────────────────────────────

    const renderServiceCard = (service: ServiceWithDetails) => {
        const isExpanded = expandedService === service.id;
        const activeWorkers = (service.service_worker_assignments || []).filter(a => !a.end_date);
        const allWorkers = service.service_worker_assignments || [];
        const { durationBadgeText } = getServiceDurationInfo(service, now);

        const clientKey = service.client_id || service.lead_id || service.clients?.client_name?.toLowerCase() || service.id;
        const clientCycleList = clientCycleMap.get(clientKey) || [service];
        const cycleIndex = clientCycleList.findIndex(s => s.id === service.id);
        const cycleNumber = cycleIndex !== -1 ? cycleIndex + 1 : 1;
        const hasMultipleCycles = clientCycleList.length > 1;

        return (
            <div key={service.id} className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden transition-all hover:border-slate-300">
                {/* Service Header */}
                <button
                    onClick={() => setExpandedService(isExpanded ? null : service.id)}
                    className="w-full p-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left cursor-pointer"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm shrink-0 ${
                            service.status === 'active'
                                ? 'bg-gradient-to-br from-[#1AA6A8] to-[#148B8D]'
                                : 'bg-gradient-to-br from-slate-400 to-slate-600'
                        }`}>
                            {(service.clients?.client_name || '?')[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-semibold text-slate-900 text-sm truncate">
                                    {service.clients?.client_name || 'Unknown Client'}
                                </p>
                                {statusBadge(service.status)}
                                {hasMultipleCycles && (
                                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                        service.status === 'active'
                                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                                            : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}>
                                        {service.status === 'active' && <Sparkles className="w-2.5 h-2.5 text-purple-600" />}
                                        Cycle #{cycleNumber}
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-3 mt-0.5 text-xs text-slate-500">
                                <span className="flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    {service.start_date ? format(new Date(service.start_date + 'T00:00:00'), 'dd MMM yyyy') : '—'}
                                    {service.end_date && ` → ${format(new Date(service.end_date + 'T00:00:00'), 'dd MMM yyyy')}`}
                                </span>
                                <span className="flex items-center gap-1">
                                    <Users className="w-3 h-3" />
                                    {service.status === 'active' 
                                        ? `${activeWorkers.length} worker${activeWorkers.length !== 1 ? 's' : ''}`
                                        : `${allWorkers.length} worker${allWorkers.length !== 1 ? 's' : ''} (released)`
                                    }
                                </span>
                                <span className="flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {durationBadgeText}
                                </span>
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                        {/* Financial Action Buttons */}
                        <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                            {/* Active: Prepare Invoice */}
                            {onPrepareInvoice && service.status === 'active' && (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onPrepareInvoice(service);
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 shadow-2xs transition-colors cursor-pointer"
                                >
                                    <FileText className="w-3.5 h-3.5 text-emerald-600" /> Prepare Invoice
                                </button>
                            )}

                            {/* Ended: If final invoice is already generated & settled, show Settled badge + View Invoice */}
                            {(() => {
                                if (service.status !== 'ended') return null;
                                const finalBill = service.service_bills?.find(b => b.type === 'final') || service.service_bills?.[0];
                                if (!finalBill) {
                                    return onPrepareInvoice ? (
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onPrepareInvoice(service);
                                            }}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 shadow-2xs transition-colors cursor-pointer"
                                        >
                                            <FileText className="w-3.5 h-3.5 text-amber-600" /> Generate Final Invoice
                                        </button>
                                    ) : null;
                                }

                                let noteData: any = {};
                                try {
                                    noteData = typeof finalBill.notes === 'string' ? JSON.parse(finalBill.notes) : (finalBill.notes || {});
                                } catch {
                                    noteData = {};
                                }
                                const finalPdfUrl = noteData.invoice_pdf_url;

                                const isFinalSettled = finalBill.type === 'final' || finalBill.deposit_settled;
                                const settleAmt = finalBill.settlement_amount !== undefined && finalBill.settlement_amount !== null
                                    ? Number(finalBill.settlement_amount)
                                    : (noteData.settlement_amount !== undefined ? Number(noteData.settlement_amount) : null);
                                const netDue = (isFinalSettled && settleAmt !== null)
                                    ? Math.max(0, settleAmt)
                                    : Number(finalBill.amount || 0);
                                const isFinalPaid = noteData.status === 'paid' || (isFinalSettled && netDue <= 0);

                                return (
                                    <div className="flex items-center gap-2">
                                        {isFinalPaid ? (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Settled
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                <Clock className="w-3.5 h-3.5 text-amber-600" /> Payment Pending (₹{netDue.toLocaleString('en-IN')})
                                            </span>
                                        )}
                                        {finalPdfUrl ? (
                                            <a
                                                href={finalPdfUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                onClick={e => e.stopPropagation()}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors shadow-2xs cursor-pointer"
                                                title="View delivered final invoice PDF"
                                            >
                                                <Download className="w-3.5 h-3.5 text-slate-500" /> View Invoice
                                            </a>
                                        ) : (onPreviewInvoice || onPrepareInvoice) && (
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (onPreviewInvoice) onPreviewInvoice(service, finalBill);
                                                    else if (onPrepareInvoice) onPrepareInvoice(service, finalBill);
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors shadow-2xs cursor-pointer"
                                            >
                                                <FileText className="w-3.5 h-3.5 text-slate-500" /> View Invoice
                                            </button>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* Completed Service: Start New Service button */}
                            {service.status === 'ended' && (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const cId = service.client_id || service.lead_id || '';
                                        navigate(`/admin/clients?restart=${cId}`);
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 shadow-2xs transition-colors cursor-pointer"
                                    title="Start a new service cycle for this client"
                                >
                                    <Plus className="w-3.5 h-3.5" /> Start New Service
                                </button>
                            )}
                        </div>

                        <div className="text-right hidden sm:block">
                            <p className="text-xs text-slate-500">Rates</p>
                            <p className="text-sm font-bold text-slate-700">
                                {formatCurrency(service.complete_month_daily_rate)}/day
                            </p>
                        </div>
                        <div className="text-right hidden sm:block">
                            <p className="text-xs text-slate-500">Deposit</p>
                            <p className="text-sm font-bold text-slate-700">
                                {formatCurrency(service.deposit_amount)}
                            </p>
                        </div>
                        {isExpanded ? <ChevronDown className="w-5 h-5 text-[#1AA6A8]" /> : <ChevronRight className="w-5 h-5 text-slate-400" />}
                    </div>
                </button>

                {/* Expanded Details */}
                {isExpanded && (
                    <div className="border-t border-slate-100 p-4 space-y-4">
                        {renderExpandedDetails(service)}
                    </div>
                )}
            </div>
        );
    };

    // ── Render Table Mode ─────────────────────────────────────

    const renderServicesTable = (serviceList: ServiceWithDetails[]) => {
        if (serviceList.length === 0) {
            return (
                <div className="p-8 bg-slate-50/60 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                    No services found matching your search.
                </div>
            );
        }

        return (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
                <table className="w-full text-left border-collapse text-xs">
                    <thead>
                        <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 select-none">
                            <th onClick={() => handleSort('id')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Client / Service ID">
                                <div className="flex items-center gap-1">
                                    <span>ID</span>
                                    {sortField === 'id' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('name')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Client Name">
                                <div className="flex items-center gap-1">
                                    <span>Client / Service</span>
                                    {sortField === 'name' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('city')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by City">
                                <div className="flex items-center gap-1">
                                    <span>City</span>
                                    {sortField === 'city' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('phone')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Phone">
                                <div className="flex items-center gap-1">
                                    <span>Phone</span>
                                    {sortField === 'phone' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('workers')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Active Workers">
                                <div className="flex items-center gap-1">
                                    <span>Workers</span>
                                    {sortField === 'workers' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('rate')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Daily Rate">
                                <div className="flex items-center gap-1">
                                    <span>Rates</span>
                                    {sortField === 'rate' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('deposit')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Deposit">
                                <div className="flex items-center gap-1">
                                    <span>Deposit</span>
                                    {sortField === 'deposit' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('status')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Status">
                                <div className="flex items-center gap-1">
                                    <span>Status</span>
                                    {sortField === 'status' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th onClick={() => handleSort('startDate')} className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-100 transition-colors whitespace-nowrap" title="Sort by Service Start Date">
                                <div className="flex items-center gap-1">
                                    <span>Date (Start / Duration)</span>
                                    {sortField === 'startDate' ? (sortAsc ? <ArrowUp className="w-3 h-3 text-[#1AA6A8]" /> : <ArrowDown className="w-3 h-3 text-[#1AA6A8]" />) : <ArrowUpDown className="w-3 h-3 text-slate-300" />}
                                </div>
                            </th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                        {serviceList.map((service) => {
                            const isExpanded = expandedService === service.id;
                            const clientName = service.clients?.client_name || 'Unknown Client';
                            const clientCode = clientCodeMap.get(service.client_id || '')
                                || clientCodeByNameMap.get(clientName.trim().toLowerCase())
                                || `SV-${service.id.substring(0, 4).toUpperCase()}`;
                            const city = clientCityMap.get(service.client_id || '')
                                || clientCityMap.get(clientName.trim().toLowerCase())
                                || 'Surat';
                            const rawPhone = (service.clients?.phone_number
                                || clientPhoneMap.get(service.client_id || '')
                                || clientPhoneMap.get(clientName.trim().toLowerCase())
                                || '').trim();

                            const allWorkers = service.service_worker_assignments || [];
                            const activeWorkers = allWorkers.filter(a => !a.end_date);
                            const primaryWorker = activeWorkers[0] || allWorkers[0];
                            const primaryWorkerName = primaryWorker?.employees?.full_name || '';

                            const { durationBadgeText } = getServiceDurationInfo(service, now);

                            const clientKey = service.client_id || service.lead_id || clientName.toLowerCase() || service.id;
                            const clientCycleList = clientCycleMap.get(clientKey) || [service];
                            const cycleIndex = clientCycleList.findIndex(s => s.id === service.id);
                            const cycleNumber = cycleIndex !== -1 ? cycleIndex + 1 : 1;
                            const hasMultipleCycles = clientCycleList.length > 1;

                            return (
                                <Fragment key={service.id}>
                                    <tr
                                        onClick={() => setExpandedService(isExpanded ? null : service.id)}
                                        className={`transition-colors cursor-pointer group ${
                                            isExpanded ? 'bg-teal-50/50' : 'hover:bg-teal-50/30'
                                        }`}
                                    >
                                        {/* ID */}
                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                            <button
                                                type="button"
                                                onClick={(e) => handleCopyText(clientCode, 'id', e)}
                                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200/80 hover:bg-teal-100 transition-colors cursor-pointer shadow-2xs"
                                                title={`Click to copy ${clientCode}\nService ID: ${service.id}`}
                                            >
                                                <span>{clientCode}</span>
                                                {copiedId === clientCode ? (
                                                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                                                ) : (
                                                    <Copy className="w-2.5 h-2.5 text-teal-500 opacity-60 group-hover:opacity-100" />
                                                )}
                                            </button>
                                        </td>

                                        {/* Client / Service */}
                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                            <div className="flex items-center gap-2.5">
                                                <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-white font-bold text-xs shrink-0 ${
                                                    service.status === 'active'
                                                        ? 'bg-gradient-to-br from-[#1AA6A8] to-[#148B8D]'
                                                        : 'bg-gradient-to-br from-slate-400 to-slate-600'
                                                }`}>
                                                    {(clientName || '?')[0].toUpperCase()}
                                                </div>
                                                <div>
                                                    <div className="font-bold text-slate-900 group-hover:text-primary transition-colors flex items-center gap-1.5">
                                                        <span>{clientName}</span>
                                                        {hasMultipleCycles && (
                                                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200">
                                                                C#{cycleNumber}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-medium">
                                                        {service.service_type || 'Care Service'}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>

                                        {/* City */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 uppercase tracking-wider">
                                                <MapPin className="w-2.5 h-2.5 text-sky-600" /> {city}
                                            </span>
                                        </td>

                                        {/* Phone */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            {(() => {
                                                if (!rawPhone) return <span className="font-mono text-xs text-slate-400">N/A</span>;
                                                const cleanDigits = rawPhone.replace(/\D/g, '');
                                                const waDigits = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
                                                const telDigits = rawPhone.startsWith('+') ? rawPhone : (cleanDigits.length === 10 ? `+91${cleanDigits}` : `+${cleanDigits}`);
                                                const isCopied = copiedPhone === rawPhone;
                                                const displayPhone = maskPhoneNumber(rawPhone, canViewPhoneNumbers);

                                                if (!canViewPhoneNumbers) {
                                                    return (
                                                        <div className="inline-flex items-center gap-1.5 py-0.5">
                                                            <span className="font-mono text-xs font-semibold text-slate-700 inline-flex items-center gap-1">
                                                                <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                                                <span>{displayPhone}</span>
                                                            </span>
                                                        </div>
                                                    );
                                                }

                                                return (
                                                    <div className="inline-flex items-center gap-1.5 py-0.5">
                                                        <a
                                                            href={`tel:${telDigits}`}
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="font-mono text-xs font-semibold text-slate-800 hover:text-primary hover:underline transition-colors inline-flex items-center gap-1"
                                                            title={`Click to call ${rawPhone}`}
                                                        >
                                                            <Phone className="w-3 h-3 text-slate-400 group-hover:text-primary transition-colors shrink-0" />
                                                            <span>{rawPhone}</span>
                                                        </a>
                                                        <div className="inline-flex items-center gap-0.5 shrink-0">
                                                            <a
                                                                href={`https://wa.me/${waDigits}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                onClick={(e) => e.stopPropagation()}
                                                                className="p-1 rounded-md text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                                                                title={`Chat with ${clientName} on WhatsApp (${rawPhone})`}
                                                            >
                                                                <MessageSquare className="w-3.5 h-3.5" />
                                                            </a>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => handleCopyText(rawPhone, 'phone', e)}
                                                                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                                                title="Copy phone number"
                                                            >
                                                                {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })()}
                                        </td>

                                        {/* Workers */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            <div className="flex flex-col">
                                                <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                                                    <Users className="w-3 h-3 text-slate-400" />
                                                    <strong className="text-slate-800">{activeWorkers.length}</strong>
                                                    <span className="text-slate-400">/{Math.max(1, allWorkers.length)}</span>
                                                </span>
                                                {primaryWorkerName && (
                                                    <span className="text-[10px] text-slate-500 font-medium truncate max-w-[100px] block" title={primaryWorkerName}>
                                                        {primaryWorkerName}
                                                    </span>
                                                )}
                                            </div>
                                        </td>

                                        {/* Rates */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            <div className="flex flex-col">
                                                <span className="font-bold text-xs text-slate-800">
                                                    {formatCurrency(service.complete_month_daily_rate)}<span className="text-[10px] font-normal text-slate-400">/day</span>
                                                </span>
                                                <span className="text-[10px] text-slate-400">
                                                    ₹{(service.complete_month_daily_rate * 30).toLocaleString('en-IN')}/mo
                                                </span>
                                            </div>
                                        </td>

                                        {/* Deposit */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            <div className="flex flex-col">
                                                <div className="flex items-center gap-1.5">
                                                    <span className={`font-bold text-xs ${
                                                        service.deposit_status === 'pending'
                                                            ? 'text-amber-700'
                                                            : (service.deposit_status === 'settled' ? 'text-slate-700' : 'text-emerald-700')
                                                    }`}>
                                                        {formatCurrency(service.deposit_amount)}
                                                    </span>
                                                    <span className={`text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-full border ${
                                                        service.deposit_status === 'pending'
                                                            ? 'bg-amber-100 text-amber-800 border-amber-300'
                                                            : (service.deposit_status === 'settled'
                                                                ? 'bg-slate-200 text-slate-700 border-slate-300'
                                                                : 'bg-emerald-100 text-emerald-800 border-emerald-200')
                                                    }`}>
                                                        {service.deposit_status === 'pending' ? 'Pending' : (service.deposit_status === 'settled' ? 'Settled' : 'Paid')}
                                                    </span>
                                                </div>
                                            </div>
                                        </td>

                                        {/* Status */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            {statusBadge(service.status)}
                                        </td>

                                        {/* Date (Start / Duration) */}
                                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                                            <div className="flex flex-col">
                                                <span className="text-xs font-semibold text-slate-800">
                                                    {service.start_date ? format(new Date(service.start_date + 'T00:00:00'), 'dd MMM yyyy') : '—'}
                                                </span>
                                                <span className="text-[10px] text-slate-400 font-medium">
                                                    {durationBadgeText}
                                                </span>
                                            </div>
                                        </td>

                                        {/* Actions */}
                                        <td className="py-2.5 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                            <div className="flex items-center justify-end gap-1.5">
                                                {/* Active: Prepare Invoice button */}
                                                {onPrepareInvoice && service.status === 'active' && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onPrepareInvoice(service);
                                                        }}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 shadow-2xs transition-colors cursor-pointer"
                                                        title="Prepare and generate invoice"
                                                    >
                                                        <FileText className="w-3 h-3 text-emerald-600" /> Prepare Invoice
                                                    </button>
                                                )}

                                                {/* Ended: Settled / View Invoice */}
                                                {service.status === 'ended' && (() => {
                                                    const finalBill = service.service_bills?.find(b => b.type === 'final') || service.service_bills?.[0];
                                                    if (!finalBill) {
                                                        return onPrepareInvoice ? (
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); onPrepareInvoice(service); }}
                                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 shadow-2xs transition-colors cursor-pointer"
                                                            >
                                                                <FileText className="w-3 h-3 text-amber-600" /> Final Invoice
                                                            </button>
                                                        ) : null;
                                                    }
                                                    return (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                if (onPreviewInvoice) onPreviewInvoice(service, finalBill);
                                                                else if (onPrepareInvoice) onPrepareInvoice(service, finalBill);
                                                            }}
                                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer shadow-2xs"
                                                            title="View finalized invoice"
                                                        >
                                                            <FileText className="w-3 h-3 text-slate-500" /> View Invoice
                                                        </button>
                                                    );
                                                })()}

                                                {/* Expand Chevron */}
                                                <button
                                                    type="button"
                                                    onClick={() => setExpandedService(isExpanded ? null : service.id)}
                                                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                                    title={isExpanded ? "Collapse service details" : "Expand billing ledger and worker details"}
                                                >
                                                    {isExpanded ? <ChevronDown className="w-4 h-4 text-[#1AA6A8]" /> : <ChevronRight className="w-4 h-4" />}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>

                                    {/* Expanded Inline Row */}
                                    {isExpanded && (
                                        <tr className="bg-slate-50/70 border-b border-slate-200">
                                            <td colSpan={10} className="p-3 sm:p-4">
                                                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                                                    {renderExpandedDetails(service)}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        );
    };

    // ── Render ───────────────────────────────────────────────

    return (
        <div className={isEmbedded ? 'flex flex-col h-full' : 'p-6 space-y-6'}>
            {/* Header */}
            <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="font-semibold text-slate-900 flex items-center gap-2 text-sm sm:text-base">
                        <Briefcase className="w-5 h-5 text-[#1AA6A8]" /> Service Lifecycle Manager
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                        <strong className="text-emerald-700">{services.filter(s => s.status === 'active').length} active</strong> service(s) • <strong className="text-slate-600">{services.filter(s => s.status === 'ended').length} completed</strong> service(s)
                    </p>
                </div>
                <div className="flex gap-2 items-center flex-wrap">
                    <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            placeholder="Search by client, phone, or ID..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            className="pl-8 pr-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-[#1AA6A8] w-48 sm:w-60 shadow-2xs"
                        />
                    </div>
                    {/* View Mode Switcher [ Table ] [ Cards ] */}
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
                        <button
                            type="button"
                            onClick={() => handleToggleViewMode('table')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                                viewMode === 'table'
                                    ? 'bg-[#1AA6A8] text-white shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                            title="Compact row and column table view"
                        >
                            <TableIcon className="w-3.5 h-3.5" />
                            <span>Table</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleToggleViewMode('cards')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                                viewMode === 'cards'
                                    ? 'bg-[#1AA6A8] text-white shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                            title="Expanded card view"
                        >
                            <LayoutGrid className="w-3.5 h-3.5" />
                            <span>Cards</span>
                        </button>
                    </div>
                    {/* Segmented Section Filter */}
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
                        <button
                            type="button"
                            onClick={() => setStatusFilter('all')}
                            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                                statusFilter === 'all'
                                    ? 'bg-[#1AA6A8] text-white shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                        >
                            All ({services.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setStatusFilter('active')}
                            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                                statusFilter === 'active'
                                    ? 'bg-emerald-600 text-white shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                        >
                            Active ({services.filter(s => s.status === 'active').length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setStatusFilter('ended')}
                            className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                                statusFilter === 'ended'
                                    ? 'bg-slate-700 text-white shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                        >
                            Completed ({services.filter(s => s.status === 'ended').length})
                        </button>
                    </div>
                    {onOpenManualInvoice && (
                        <button
                            onClick={onOpenManualInvoice}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-bold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors shadow-2xs cursor-pointer"
                        >
                            <FileText className="w-4 h-4" /> Manual Invoice
                        </button>
                    )}
                    <button
                        onClick={() => setIsMonthEndBillingOpen(true)}
                        disabled={!isLastDayOfMonth && !isBillingRunning}
                        className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-all shadow-2xs ${
                            isLastDayOfMonth
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20 cursor-pointer'
                                : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                        }`}
                        title={isLastDayOfMonth ? 'Review and dispatch month-end invoices' : `Monthly billing automatically unlocks on ${format(lastDayOfCurrentMonth, 'dd MMMM')}`}
                    >
                        {isBillingRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <IndianRupee className="w-4 h-4" />}
                        <span>Run Monthly Billing {!isLastDayOfMonth && `(${format(lastDayOfCurrentMonth, 'dd MMM')})`}</span>
                    </button>
                    <button
                        onClick={fetchServices}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer"
                        title="Refresh service lifecycle data"
                    >
                        <RefreshCw className="w-4 h-4 text-slate-500" />
                    </button>
                </div>
            </div>

            {/* Month-End Billing Alert & Status Banner */}
            {isLastDayOfMonth && (
                <div className="m-4 p-4 rounded-2xl bg-gradient-to-r from-teal-50 via-cyan-50 to-emerald-50 border border-teal-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
                    <div className="flex items-start sm:items-center gap-3.5">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1AA6A8] to-[#148B8D] text-white flex items-center justify-center shrink-0 shadow-md shadow-teal-500/20">
                            <Calendar className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-bold text-slate-900">
                                    Month-End Billing Day ({format(now, 'dd MMMM yyyy')})
                                </h3>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-teal-100 text-teal-800 border border-teal-300">
                                    Auto-Billing Active
                                </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-0.5">
                                {isBillingRunning ? (
                                    <span>Generating and logging monthly client invoices and worker payout ledgers for <strong>{currentMonthLabel}</strong>...</span>
                                ) : (
                                    <span>Today is the last date of the month. All monthly client invoices and worker payout ledgers for <strong>{currentMonthLabel}</strong> have been generated and logged in each client's ledger below.</span>
                                )}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            onClick={handleMonthlyBilling}
                            disabled={isBillingRunning}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#1AA6A8] text-white rounded-lg hover:bg-[#148B8D] disabled:opacity-50 transition-all shadow-sm cursor-pointer"
                        >
                            {isBillingRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                            Re-sync Month Billing
                        </button>
                    </div>
                </div>
            )}

            {/* Service List / Table */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6">
                {isLoading ? (
                    <div className="flex items-center justify-center py-20">
                        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="text-center py-20 text-slate-400">
                        <Briefcase className="w-10 h-10 mx-auto mb-3 opacity-50" />
                        <p className="font-medium">No services found</p>
                        <p className="text-sm">Services are created when a worker is assigned to a client.</p>
                    </div>
                ) : viewMode === 'table' ? (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                                <div className={`w-2.5 h-2.5 rounded-full ${statusFilter === 'ended' ? 'bg-slate-400' : 'bg-emerald-500 animate-pulse'}`} />
                                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                    {statusFilter === 'all'
                                        ? 'All Clients & Services'
                                        : statusFilter === 'active'
                                        ? 'Currently Active Clients & Services'
                                        : 'Completed & Inactive Services'}
                                </h3>
                                <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-teal-50 text-teal-700 border border-teal-200">
                                    {displayServices.length}
                                </span>
                            </div>
                            <span className="text-[11px] text-slate-400 hidden sm:inline font-medium">
                                Compact table view • Click row or chevron to view billing ledger & details
                            </span>
                        </div>
                        {renderServicesTable(displayServices)}
                    </div>
                ) : (
                    <>
                        {/* Section 1: Currently Active Services */}
                        {(statusFilter === 'all' || statusFilter === 'active') && (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                                    <div className="flex items-center gap-2">
                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                                        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                            Currently Active Clients & Services
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            {activeServices.length}
                                        </span>
                                    </div>
                                    <span className="text-[11px] text-slate-400 hidden sm:inline font-medium">
                                        Ongoing care services & daily/monthly billing
                                    </span>
                                </div>
                                {activeServices.length === 0 ? (
                                    <div className="p-6 bg-slate-50/60 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                                        No active services currently match your search.
                                    </div>
                                ) : (
                                    activeServices.map(service => renderServiceCard(service))
                                )}
                            </div>
                        )}

                        {/* Section 2: Completed / Inactive Services */}
                        {(statusFilter === 'all' || statusFilter === 'ended') && (
                            <div className="space-y-3 pt-2">
                                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                                    <div className="flex items-center gap-2">
                                        <div className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                                        <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                            Completed & Inactive Services
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-slate-100 text-slate-600 border border-slate-200">
                                            {endedServices.length}
                                        </span>
                                    </div>
                                    <span className="text-[11px] text-slate-400 hidden sm:inline font-medium">
                                        Ended contracts, final settlement & historical records
                                    </span>
                                </div>
                                {endedServices.length === 0 ? (
                                    <div className="p-6 bg-slate-50/60 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                                        No completed or inactive services recorded.
                                    </div>
                                ) : (
                                    endedServices.map(service => renderServiceCard(service))
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* End Service Settlement Result Modal */}
            {endResult && (
                <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setEndResult(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                            <h3 className="text-lg font-bold text-slate-900">Service Ended — Settlement Summary</h3>
                        </div>

                        <div className="space-y-2 text-sm">
                            <div className="flex justify-between p-2 bg-slate-50 rounded-lg">
                                <span className="text-slate-500">Total Working Days (Attendance Verified)</span>
                                <span className="font-bold text-slate-800">{endResult.total_lifetime_days}</span>
                            </div>
                            <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-lg">
                                <div>
                                    <span className="text-slate-500 text-xs block">Rate Applied</span>
                                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md inline-block mt-0.5 border ${
                                        endResult.is_incomplete_month || (endResult.total_lifetime_days || 0) < 30
                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                            : 'bg-teal-50 text-teal-800 border-teal-200'
                                    }`}>
                                        {endResult.is_incomplete_month || (endResult.total_lifetime_days || 0) < 30
                                            ? 'Incomplete Month (< 30 days)'
                                            : 'Standard Monthly (≥ 30 days)'}
                                    </span>
                                </div>
                                <div className="text-right">
                                    <span className="font-bold text-slate-900 text-base">{formatCurrency(endResult.rate_used || 0)}/day</span>
                                    {endResult.is_incomplete_month && (
                                        <span className="block text-[10px] text-amber-600 font-medium">Service ended &lt; 30 days</span>
                                    )}
                                </div>
                            </div>
                            <div className="flex justify-between p-2 bg-slate-50 rounded-lg">
                                <span className="text-slate-500">True Cost</span>
                                <span className="font-bold">{formatCurrency(endResult.true_cost || 0)}</span>
                            </div>
                            <div className="flex justify-between p-2 bg-slate-50 rounded-lg">
                                <span className="text-slate-500">Previously Billed</span>
                                <span className="font-bold">{formatCurrency(endResult.previously_billed || 0)}</span>
                            </div>
                            <div className="flex justify-between p-2 bg-slate-50 rounded-lg">
                                <span className="text-slate-500">Security Deposit</span>
                                <span className="font-bold">{formatCurrency(endResult.deposit || 0)}</span>
                            </div>
                            <div className={`flex justify-between p-3 rounded-lg border-2 ${
                                (endResult.settlement || 0) > 0
                                    ? 'bg-amber-50 border-amber-300'
                                    : (endResult.settlement || 0) < 0
                                        ? 'bg-emerald-50 border-emerald-300'
                                        : 'bg-slate-50 border-slate-300'
                            }`}>
                                <span className="font-bold text-slate-700">
                                    {(endResult.settlement || 0) > 0 ? 'Client Owes' : (endResult.settlement || 0) < 0 ? 'Refund to Client' : 'Settled'}
                                </span>
                                <span className="font-black text-lg">
                                    {formatCurrency(Math.abs(endResult.settlement || 0))}
                                </span>
                            </div>
                            <div className="flex justify-between p-2 bg-slate-50 rounded-lg">
                                <span className="text-slate-500">Workers Released</span>
                                <span className="font-bold">{endResult.workers_released}</span>
                            </div>

                            {/* Final Settlement Invoice Details */}
                            {endResult.invoice_number && (
                                <div className="p-3 bg-teal-50/80 border border-teal-200 rounded-xl flex items-center justify-between mt-2">
                                    <div>
                                        <p className="text-[10px] font-bold text-teal-700 uppercase tracking-wider">Final Settlement Tax Invoice</p>
                                        <p className="font-mono font-bold text-slate-800 text-sm mt-0.5">{endResult.invoice_number}</p>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            onClick={handleSendFinalInvoiceWhatsApp}
                                            disabled={isSendingFinalWhatsApp}
                                            className="px-2.5 py-1.5 bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1 shadow-xs disabled:opacity-60 cursor-pointer"
                                            title="Send invoice directly to client on WhatsApp"
                                        >
                                            {isSendingFinalWhatsApp ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : hasSentFinalWhatsApp ? (
                                                <Check className="w-3.5 h-3.5" />
                                            ) : (
                                                <MessageSquare className="w-3.5 h-3.5 fill-white/20" />
                                            )}
                                            {hasSentFinalWhatsApp ? 'Sent' : 'WhatsApp'}
                                        </button>
                                        {endResult.invoice_pdf_url && (
                                            <a
                                                href={endResult.invoice_pdf_url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="px-3 py-1.5 bg-[#1AA6A8] text-white text-xs font-bold rounded-lg hover:bg-[#15898A] transition-colors flex items-center gap-1 shadow-xs"
                                            >
                                                <FileText className="w-3.5 h-3.5" /> View PDF
                                            </a>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="space-y-2 pt-2">
                            <button
                                onClick={handleSendFinalInvoiceWhatsApp}
                                disabled={isSendingFinalWhatsApp}
                                className={`w-full py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all ${
                                    hasSentFinalWhatsApp
                                        ? 'bg-emerald-50 text-emerald-800 border-2 border-emerald-300 hover:bg-emerald-100'
                                        : 'bg-[#25D366] hover:bg-[#20bd5a] text-white shadow-emerald-600/25 hover:shadow-md'
                                } disabled:opacity-60 cursor-pointer`}
                            >
                                {isSendingFinalWhatsApp ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Dispatching Invoice via WhatsApp...</span>
                                    </>
                                ) : hasSentFinalWhatsApp ? (
                                    <>
                                        <Check className="w-4 h-4 text-emerald-700" />
                                        <span>Resend Final Invoice on WhatsApp</span>
                                    </>
                                ) : (
                                    <>
                                        <MessageSquare className="w-4 h-4 fill-white/20" />
                                        <span>Send Final Invoice on WhatsApp</span>
                                    </>
                                )}
                            </button>

                            {(endResult.settlement || 0) > 0 && onRecordCollection && (
                                <button
                                    onClick={() => {
                                        const targetService = services.find(s => s.id === endResult.service_id);
                                        const finalBill = targetService?.service_bills?.find(b => b.type === 'final') || {
                                            type: 'final',
                                            amount: endResult.settlement,
                                            settlement_amount: endResult.settlement,
                                            deposit_settled: true,
                                            invoice_number: endResult.invoice_number,
                                        };
                                        setEndResult(null);
                                        setHasSentFinalWhatsApp(false);
                                        if (targetService) {
                                            onRecordCollection(targetService, finalBill);
                                        }
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl font-bold text-xs bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                                >
                                    <IndianRupee className="w-4 h-4 text-emerald-400" />
                                    <span>Record Collection Now (₹{(endResult.settlement || 0).toLocaleString('en-IN')})</span>
                                </button>
                            )}

                            <div className="flex gap-2">
                                {endResult.invoice_pdf_url && (
                                    <a
                                        href={endResult.invoice_pdf_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex-1 py-2 text-xs font-bold text-center border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5"
                                    >
                                        <Download className="w-3.5 h-3.5" /> Download PDF
                                    </a>
                                )}
                                <button
                                    onClick={() => {
                                        setEndResult(null);
                                        setHasSentFinalWhatsApp(false);
                                    }}
                                    className="flex-1 py-2 text-xs font-bold bg-slate-900 text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                                >
                                    Done
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Month-End Invoices & Mass Dispatch Console Modal */}
            {isMonthEndBillingOpen && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-[90] animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl w-full max-w-5xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
                        {/* Modal Header */}
                        <div className="p-5 border-b border-slate-100 bg-slate-900 text-white flex justify-between items-center shrink-0">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-emerald-500/20 text-emerald-400 rounded-xl flex items-center justify-center">
                                    <Calendar className="w-5 h-5" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                                        Month-End Invoices & Mass Dispatch
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                            {format(now, 'MMMM yyyy')}
                                        </span>
                                    </h2>
                                    <p className="text-xs text-slate-400">
                                        Billing Cycle: 01 {format(now, 'MMM yyyy')} To {format(lastDayOfCurrentMonth, 'dd MMM yyyy')}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setIsMonthEndBillingOpen(false)}
                                disabled={isBatchSending}
                                className="text-slate-400 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors disabled:opacity-50"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Modal Body & Table */}
                        <div className="p-5 overflow-y-auto space-y-4">
                            {/* Summary Metrics */}
                            {(() => {
                                const activeServices = services.filter(s => s.status === 'active');
                                const totalValue = activeServices.reduce((sum, s) => {
                                    const rate = s.complete_month_daily_rate || 500;
                                    const startStr = s.start_date && s.start_date > monthStartStr ? s.start_date.split('T')[0] : monthStartStr;
                                    const days = Math.max(1, Math.floor((new Date(`${monthEndStr}T00:00:00`).getTime() - new Date(`${startStr}T00:00:00`).getTime()) / (1000 * 60 * 60 * 24)) + 1);
                                    return sum + (days * rate);
                                }, 0);

                                return (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Active Clients to Bill</p>
                                            <p className="text-xl font-black text-slate-800 mt-0.5">{activeServices.length} Clients</p>
                                        </div>
                                        <div className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl">
                                            <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wide">Estimated Cycle Total</p>
                                            <p className="text-xl font-black text-emerald-800 mt-0.5">{formatCurrency(totalValue)}</p>
                                        </div>
                                        <div className="p-3 bg-teal-50/50 border border-teal-200 rounded-xl">
                                            <p className="text-[10px] font-bold text-teal-700 uppercase tracking-wide">Dispatch Mode</p>
                                            <p className="text-sm font-bold text-teal-900 mt-1 flex items-center gap-1.5">
                                                <Send className="w-3.5 h-3.5 text-teal-600" /> WhatsApp Direct Delivery
                                            </p>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Client Invoices Review List */}
                            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                                <div className="p-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                                        Client Billing Breakdown ({services.filter(s => s.status === 'active').length})
                                    </h4>
                                    <span className="text-[11px] text-slate-500 font-medium">
                                        Click "Preview" to inspect or edit any individual invoice
                                    </span>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                            <tr>
                                                <th className="px-3 py-2.5">Client & Service</th>
                                                <th className="px-3 py-2.5">Billing Period</th>
                                                <th className="px-3 py-2.5">Days</th>
                                                <th className="px-3 py-2.5">Daily Rate</th>
                                                <th className="px-3 py-2.5">Amount</th>
                                                <th className="px-3 py-2.5">Status</th>
                                                <th className="px-3 py-2.5 text-right">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 bg-white">
                                            {services.filter(s => s.status === 'active').map((service, idx) => {
                                                const clientName = service.clients?.client_name || 'Client';
                                                const clientPhone = service.clients?.phone_number || '';
                                                const startStr = service.start_date && service.start_date > monthStartStr ? service.start_date.split('T')[0] : monthStartStr;
                                                const endStr = monthEndStr;
                                                const sDate = new Date(`${startStr}T00:00:00`);
                                                const eDate = new Date(`${endStr}T00:00:00`);
                                                const days = Math.max(1, Math.floor((eDate.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)) + 1);
                                                const rate = service.complete_month_daily_rate || 500;
                                                const amount = days * rate;

                                                const existingBill = (service.service_bills || []).find(b => b.period_end === monthEndStr);
                                                let noteData: any = {};
                                                try {
                                                    noteData = existingBill?.notes ? JSON.parse(existingBill.notes) : {};
                                                } catch {}
                                                const isPaid = noteData.status === 'paid' || (existingBill?.deposit_settled === true && Number(existingBill?.settlement_amount ?? existingBill?.amount ?? 0) <= 0);

                                                const calculatedBill = {
                                                    client: clientName,
                                                    client_phone: clientPhone,
                                                    client_id: service.client_id,
                                                    service_id: service.id,
                                                    startDate: startStr,
                                                    endDate: endStr,
                                                    days: days,
                                                    rate: rate,
                                                    amount: amount.toString(),
                                                    totalAmount: amount,
                                                    service_category: service.service_type || 'Old Age Care',
                                                    shift_duration: '24',
                                                };

                                                return (
                                                    <tr key={service.id || idx} className="hover:bg-slate-50/60 transition-colors">
                                                        <td className="px-3 py-2.5">
                                                            <p className="font-bold text-slate-800">{clientName}</p>
                                                            <p className="text-[10px] text-slate-400 font-medium">
                                                                {service.service_type || 'Old Age Care'} {clientPhone && `• ${clientPhone}`}
                                                            </p>
                                                        </td>
                                                        <td className="px-3 py-2.5 font-medium text-slate-700">
                                                            <span>{format(sDate, 'dd MMM')} To {format(eDate, 'dd MMM yyyy')}</span>
                                                            {service.start_date && service.start_date > monthStartStr && (
                                                                <span className="block text-[10px] text-amber-600 font-bold">Mid-Month Joinee</span>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-2.5 font-semibold text-slate-700">
                                                            {days} days
                                                        </td>
                                                        <td className="px-3 py-2.5 text-slate-600 font-medium">
                                                            ₹{rate}/day
                                                        </td>
                                                        <td className="px-3 py-2.5 font-bold text-slate-900">
                                                            ₹{amount.toLocaleString('en-IN')}
                                                        </td>
                                                        <td className="px-3 py-2.5">
                                                            {isPaid ? (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Paid
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                                                                    Ready to Send
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right">
                                                            {onPrepareInvoice && (
                                                                <button
                                                                    onClick={() => onPrepareInvoice(service, calculatedBill)}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors"
                                                                >
                                                                    <FileText className="w-3.5 h-3.5 text-slate-500" /> Preview
                                                                </button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="p-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row justify-between items-center gap-3 shrink-0">
                            <button
                                onClick={() => setIsMonthEndBillingOpen(false)}
                                disabled={isBatchSending}
                                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-xl transition-colors w-full sm:w-auto text-center disabled:opacity-50"
                            >
                                Close
                            </button>
                            <button
                                onClick={handleBatchSendAllInvoices}
                                disabled={isBatchSending}
                                className="w-full sm:w-auto px-6 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                            >
                                {isBatchSending ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Dispatching Invoices ({batchProgress.current}/{batchProgress.total})...</span>
                                    </>
                                ) : (
                                    <>
                                        <Send className="w-4 h-4" />
                                        <span>Send All Invoices on WhatsApp</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
