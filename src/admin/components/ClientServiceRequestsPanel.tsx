import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Phone,
  RefreshCw,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';

interface ClientServiceRequestRow {
  id: string;
  client_id: string;
  service_id: string | null;
  assignment_id: string | null;
  worker_id: string | null;
  worker_name: string | null;
  service_type: string | null;
  request_type: 'replace_caregiver' | 'pause_service' | 'extend_service' | 'end_service';
  status: 'pending' | 'in_progress' | 'resolved' | 'rejected';
  preferred_date: string | null;
  reason: string;
  admin_notes: string | null;
  resolved_at: string | null;
  created_at: string;
  client?: {
    client_name?: string | null;
    phone_number?: string | null;
  } | null;
}

const REQUEST_TYPE_META: Record<
  ClientServiceRequestRow['request_type'],
  { label: string; badgeClass: string }
> = {
  replace_caregiver: {
    label: 'Replace Caregiver',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  pause_service: {
    label: 'Pause Service',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  extend_service: {
    label: 'Extend Service',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  end_service: {
    label: 'End Service',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export function ClientServiceRequestsPanel({
  onOpenClient,
  onPendingCountChange,
}: {
  onOpenClient?: (clientId: string) => void;
  onPendingCountChange?: (count: number) => void;
}) {
  const [requests, setRequests] = useState<ClientServiceRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'resolved' | 'rejected'>('all');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('client_service_requests')
        .select('*, client:clients(client_name, phone_number)')
        .order('created_at', { ascending: false });

      if (error) throw error;
      const rows = (data || []) as ClientServiceRequestRow[];
      setRequests(rows);
      onPendingCountChange?.(rows.filter((r) => r.status === 'pending').length);
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const r of rows) {
          if (next[r.id] === undefined) next[r.id] = r.admin_notes || '';
        }
        return next;
      });
    } catch (err: any) {
      console.warn('Could not fetch client_service_requests:', err?.message);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    loadRequests();
    const ch = supabase
      .channel('crm-client-service-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_service_requests' }, () => {
        loadRequests();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [loadRequests]);

  const handleUpdateStatus = async (
    row: ClientServiceRequestRow,
    nextStatus: ClientServiceRequestRow['status'],
  ) => {
    setUpdatingId(row.id);
    try {
      const adminNotes = (noteDrafts[row.id] ?? row.admin_notes ?? '').trim() || null;
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('client_service_requests')
        .update({
          status: nextStatus,
          admin_notes: adminNotes,
          resolved_at: nextStatus === 'resolved' || nextStatus === 'rejected' ? nowIso : null,
          updated_at: nowIso,
        })
        .eq('id', row.id);

      if (error) throw error;

      // Clear needs_attention if client has no remaining open requests
      if (nextStatus === 'resolved' || nextStatus === 'rejected') {
        const hasOtherPending = requests.some(
          (r) => r.id !== row.id && r.client_id === row.client_id && (r.status === 'pending' || r.status === 'in_progress'),
        );
        if (!hasOtherPending) {
          await supabase.from('crm_leads').update({ needs_attention: false }).eq('id', row.client_id);
        }
      }

      toast.success(`Request marked as ${nextStatus.replace('_', ' ')}`);
      await loadRequests();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update request');
    } finally {
      setUpdatingId(null);
    }
  };

  const filtered =
    statusFilter === 'all' ? requests : requests.filter((r) => r.status === statusFilter);

  const counts = {
    all: requests.length,
    pending: requests.filter((r) => r.status === 'pending').length,
    in_progress: requests.filter((r) => r.status === 'in_progress').length,
    resolved: requests.filter((r) => r.status === 'resolved').length,
    rejected: requests.filter((r) => r.status === 'rejected').length,
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex-1 flex flex-col">
      <div className="p-5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-[#1AA6A8]" />
            Client Caregiver &amp; Service Requests Queue
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live Caregiver Replacement, Pause, Extend, and End Service requests from the Client Portal App.
          </p>
        </div>

        <button
          type="button"
          onClick={loadRequests}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#1AA6A8]' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filter Pills */}
      <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2 bg-white">
        {(
          [
            { key: 'all', label: 'All' },
            { key: 'pending', label: 'Pending' },
            { key: 'in_progress', label: 'In Progress' },
            { key: 'resolved', label: 'Resolved' },
            { key: 'rejected', label: 'Rejected' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              statusFilter === tab.key
                ? 'bg-[#1AA6A8] text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                statusFilter === tab.key ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
              }`}
            >
              {counts[tab.key]}
            </span>
          </button>
        ))}
      </div>

      {/* List */}
      <div className="p-5 space-y-3 overflow-y-auto flex-1 bg-slate-50/40">
        {loading && requests.length === 0 ? (
          <div className="py-16 flex flex-col items-center text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-[#1AA6A8] mb-2" />
            <span className="text-xs font-semibold">Loading client service requests...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-12 text-center text-slate-400 text-sm">
            No {statusFilter === 'all' ? '' : statusFilter.replace('_', ' ')} client service requests found.
          </div>
        ) : (
          filtered.map((row) => {
            const typeMeta = REQUEST_TYPE_META[row.request_type];
            const isBusy = updatingId === row.id;
            return (
              <div
                key={row.id}
                className={`bg-white rounded-2xl border p-4 shadow-2xs space-y-3 ${
                  row.status === 'pending'
                    ? 'border-amber-200 ring-1 ring-amber-100'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${typeMeta.badgeClass}`}
                      >
                        {typeMeta.label}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                          row.status === 'resolved'
                            ? 'bg-emerald-100 text-emerald-700'
                            : row.status === 'in_progress'
                            ? 'bg-sky-100 text-sky-700'
                            : row.status === 'rejected'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {row.status.replace('_', ' ')}
                      </span>
                      {row.service_type && (
                        <span className="text-[11px] font-semibold text-slate-500">
                          {row.service_type}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {row.client?.client_name || 'Client'}
                      </h3>
                      {row.client?.phone_number && (
                        <a
                          href={`tel:${row.client.phone_number}`}
                          className="text-xs font-mono font-bold text-[#0F766E] hover:underline flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3" /> {row.client.phone_number}
                        </a>
                      )}
                      {row.worker_name && (
                        <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5 text-[#1AA6A8]" /> Caregiver: {row.worker_name}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">
                      {new Date(row.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {onOpenClient && (
                      <button
                        type="button"
                        onClick={() => onOpenClient(row.client_id)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        Open Client <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-slate-50 rounded-xl border border-slate-100 p-3 space-y-1">
                  <p className="text-xs font-semibold text-slate-800">{row.reason}</p>
                  {row.preferred_date && (
                    <p className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#1AA6A8]" />
                      Preferred Effective Date:{' '}
                      <strong>
                        {new Date(`${row.preferred_date}T00:00:00`).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </strong>
                    </p>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center pt-1">
                  <input
                    type="text"
                    value={noteDrafts[row.id] ?? ''}
                    onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))}
                    placeholder="Add coordinator note (visible to client in portal)..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-[#1AA6A8]"
                  />

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {row.status === 'pending' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(row, 'in_progress')}
                        className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Clock className="w-3.5 h-3.5" /> Start Working
                      </button>
                    )}
                    {row.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(row, 'resolved')}
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark Resolved
                      </button>
                    )}
                    {row.status !== 'rejected' && row.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(row, 'rejected')}
                        className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
