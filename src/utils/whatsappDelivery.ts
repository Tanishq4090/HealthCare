import type { SupabaseClient } from '@supabase/supabase-js';

export type WhatsAppDeliveryState = 'delivered' | 'read' | 'pending' | 'failed' | 'unknown';

export interface WhatsAppDeliveryMeta {
    state: WhatsAppDeliveryState;
    label: string;
    reason: string;
    errorCode?: string | null;
}

export interface WhatsAppChatEntry {
    id: string;
    sid?: string | null;
    role: 'user' | 'assistant' | string;
    content: string;
    created_at: string;
    status?: string | null;
    error_code?: string | null;
    error_message?: string | null;
    deliveryMeta?: WhatsAppDeliveryMeta;
    source: 'message' | 'log';
}

const getLatestWebhookStatus = (row: any): any => {
    const statuses = row?.payload?.statuses;
    if (!Array.isArray(statuses) || statuses.length === 0) return null;
    return statuses[statuses.length - 1] || statuses[0];
};

export const isWhatsAppLogFailed = (row: any): boolean => {
    if (!row) return false;
    const status = String(row.status || '').toLowerCase();
    if (status === 'failed' || status === 'error' || status === 'failed_sms') return true;
    const webhookStatus = getLatestWebhookStatus(row);
    if (String(webhookStatus?.status || '').toLowerCase() === 'failed') return true;
    if (
        (row.error_code || row.error_message) &&
        status !== 'delivered' &&
        status !== 'read' &&
        status !== 'success'
    ) {
        return true;
    }
    return false;
};

export const getWhatsAppDeliveryMeta = (row: any): WhatsAppDeliveryMeta => {
    if (!row) {
        return {
            state: 'unknown',
            label: 'Sent',
            reason: 'Delivery status unavailable',
        };
    }

    const status = String(row.status || '').toLowerCase();
    const webhookStatus = getLatestWebhookStatus(row);
    const webhookErr = Array.isArray(webhookStatus?.errors) ? webhookStatus.errors[0] : null;

    if (isWhatsAppLogFailed(row)) {
        const errorCode =
            row.error_code != null
                ? String(row.error_code)
                : webhookErr?.code != null
                    ? String(webhookErr.code)
                    : null;
        const detail =
            webhookErr?.error_data?.details ||
            row.error_message ||
            webhookErr?.title ||
            webhookErr?.message ||
            'Message could not be delivered on WhatsApp.';
        const reason = errorCode
            ? `Not delivered (Error ${errorCode}): ${detail}`
            : `Not delivered: ${detail}`;
        return {
            state: 'failed',
            label: 'Failed',
            reason,
            errorCode,
        };
    }

    if (status === 'read' || String(webhookStatus?.status || '').toLowerCase() === 'read') {
        return {
            state: 'read',
            label: 'Read',
            reason: 'Read by recipient on WhatsApp',
        };
    }

    if (status === 'delivered' || String(webhookStatus?.status || '').toLowerCase() === 'delivered') {
        return {
            state: 'delivered',
            label: 'Delivered',
            reason: 'Delivered to recipient on WhatsApp',
        };
    }

    if (status === 'success') {
        return {
            state: 'delivered',
            label: 'Sent',
            reason: 'Sent via WhatsApp',
        };
    }

    if (status === 'accepted_by_meta' || status === 'sent') {
        return {
            state: 'pending',
            label: 'Queued',
            reason: 'Sent to WhatsApp — awaiting delivery confirmation',
        };
    }

    return {
        state: 'unknown',
        label: 'Sent',
        reason: 'Delivery status unavailable',
    };
};

export const getWhatsAppLogDisplayText = (log: any, fallbackLeadName?: string): string => {
    const p = log?.payload || {};
    let text = p.message;
    if (!text && p.templateName) {
        if (p.templateName === 'post_call_intake') {
            const name = p.flowData?.name || (p.templateParams && p.templateParams[0]) || fallbackLeadName || 'there';
            const service = p.flowData?.service || (p.templateParams && p.templateParams[1]) || 'healthcare';
            text = `Hi ${name}, welcome to 99 Care! Please tap the button below to fill out our intake form so we can understand your requirements for ${service}.`;
        } else if (p.templateName === 'quote_client_v2') {
            const name = (p.templateParams && p.templateParams[0]) || fallbackLeadName || 'Customer';
            text = `Hello ${name}, please find the customized quotation details for your care request.`;
        } else if (p.templateName === 'client_review_request') {
            text = 'Namaste, we hope you had a great experience with 99 Care! Please share your feedback and review.';
        } else if (String(p.templateName).includes('consent')) {
            text = 'Consent form & service agreement sent.';
        } else if (String(p.templateName).includes('staff')) {
            text = 'Staff allocation & verified ID card link sent.';
        } else {
            text = `[WhatsApp Template Sent: ${p.templateName}]`;
        }
    }
    return text ? String(text).trim() : '';
};

export const extractWhatsAppLogDigits = (log: any): string => {
    const p = log?.payload || {};
    const raw = String(p.original_recipient || p.phone || p.contacts?.[0]?.wa_id || p.to || '');
    return raw.replace(/\D/g, '');
};

export const getPhoneSuffixes = (phones: Array<string | null | undefined>): string[] => {
    const digitsList = phones
        .filter(Boolean)
        .map((p) => String(p).replace(/\D/g, ''))
        .filter(Boolean);

    return [
        ...new Set(
            digitsList
                .map((d) => (d.length >= 10 ? d.slice(-10) : d))
                .filter((d) => d.length >= 7),
        ),
    ];
};

export const doesWhatsAppLogMatchLead = (log: any, lead: any, phoneSuffixes?: string[]): boolean => {
    const p = log?.payload;
    if (!p) return false;
    if (lead?.id && (p.lead_id === lead.id || p.leadId === lead.id)) return true;
    if (lead?.duplicate_of_lead_id && (p.lead_id === lead.duplicate_of_lead_id || p.leadId === lead.duplicate_of_lead_id)) {
        return true;
    }
    const suffixes = phoneSuffixes ?? getPhoneSuffixes([lead?.whatsapp_number, lead?.phone]);
    if (suffixes.length === 0) return false;
    const recipientDigits = extractWhatsAppLogDigits(log);
    if (!recipientDigits) return false;
    return suffixes.some((suffix) => recipientDigits.includes(suffix));
};

export const getLatestDeliveryLogForLead = (logs: any[], lead: any): any | null => {
    if (!logs || logs.length === 0 || !lead) return null;
    const suffixes = getPhoneSuffixes([lead.whatsapp_number, lead.phone]);
    let latest: any = null;
    let latestTs = -Infinity;

    for (const log of logs) {
        if (!doesWhatsAppLogMatchLead(log, lead, suffixes)) continue;
        const ts = new Date(log.created_at || 0).getTime();
        if (ts >= latestTs) {
            latestTs = ts;
            latest = log;
        }
    }
    return latest;
};

export const mergeWhatsAppChatMessages = (
    dbMsgs: any[],
    matchedLogs: any[],
    fallbackLeadName?: string,
): WhatsAppChatEntry[] => {
    const sortedLogs = [...(matchedLogs || [])].sort(
        (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
    );
    const usedLogIds = new Set<string>();

    const messagesList: WhatsAppChatEntry[] = (dbMsgs || []).map((m: any) => {
        const entry: WhatsAppChatEntry = {
            id: m.id,
            role: m.role || 'user',
            content: m.content || '',
            created_at: m.created_at,
            source: 'message',
        };

        if (entry.role === 'assistant') {
            const msgTime = new Date(m.created_at || 0).getTime();
            let bestLog: any = null;
            let bestScore = Infinity;

            for (const log of sortedLogs) {
                if (usedLogIds.has(log.id)) continue;
                const logTime = new Date(log.created_at || 0).getTime();
                const diff = Math.abs(logTime - msgTime);
                if (diff > 120_000) continue;

                const logText = getWhatsAppLogDisplayText(log, fallbackLeadName);
                const exactTextMatch = Boolean(logText && logText === entry.content.trim());
                const isOutboundLog =
                    String(log.sid || '').startsWith('wamid.') ||
                    String(log.sid || '').startsWith('error_') ||
                    Boolean(log.payload?.templateName);

                if (exactTextMatch) {
                    const score = diff;
                    if (score < bestScore) {
                        bestScore = score;
                        bestLog = log;
                    }
                } else if (isOutboundLog && diff <= 15_000) {
                    const score = diff + 60_000;
                    if (score < bestScore) {
                        bestScore = score;
                        bestLog = log;
                    }
                }
            }

            if (bestLog) {
                usedLogIds.add(bestLog.id);
                entry.sid = bestLog.sid;
                entry.status = bestLog.status;
                entry.error_code = bestLog.error_code;
                entry.error_message = bestLog.error_message;
                entry.deliveryMeta = getWhatsAppDeliveryMeta(bestLog);
            } else {
                entry.deliveryMeta = getWhatsAppDeliveryMeta(null);
            }
        }

        return entry;
    });

    for (const log of sortedLogs) {
        if (usedLogIds.has(log.id)) continue;
        const p = log.payload || {};
        const text = getWhatsAppLogDisplayText(log, fallbackLeadName);
        if (!text) continue;

        const logTime = new Date(log.created_at || 0).getTime();
        const duplicate = messagesList.find((m) => {
            const mTime = new Date(m.created_at || 0).getTime();
            return (
                Math.abs(logTime - mTime) < 30_000 &&
                (m.content.trim() === text || (p.templateName && m.content.includes(p.templateName)))
            );
        });

        if (duplicate) {
            if (!duplicate.sid && duplicate.role === 'assistant') {
                usedLogIds.add(log.id);
                duplicate.sid = log.sid;
                duplicate.status = log.status;
                duplicate.error_code = log.error_code;
                duplicate.error_message = log.error_message;
                duplicate.deliveryMeta = getWhatsAppDeliveryMeta(log);
            }
            continue;
        }

        usedLogIds.add(log.id);
        messagesList.push({
            id: log.id,
            sid: log.sid,
            role: 'assistant',
            content: text,
            created_at: log.created_at,
            status: log.status,
            error_code: log.error_code,
            error_message: log.error_message,
            deliveryMeta: getWhatsAppDeliveryMeta(log),
            source: 'log',
        });
    }

    messagesList.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    return messagesList;
};

export const verifyWhatsAppDeliveryByWamid = async (
    supabaseClient: SupabaseClient,
    wamid?: string | null,
    last10?: string | null,
    templateName?: string | null,
    waitMs = 1800,
): Promise<{ meta: WhatsAppDeliveryMeta; log: any | null }> => {
    if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    try {
        let logRow: any = null;

        if (wamid) {
            const { data } = await supabaseClient
                .from('whatsapp_logs')
                .select('id, sid, status, error_code, error_message, payload, created_at')
                .eq('sid', wamid)
                .maybeSingle();
            logRow = data;
        }

        if (!logRow && last10) {
            let query = supabaseClient
                .from('whatsapp_logs')
                .select('id, sid, status, error_code, error_message, payload, created_at')
                .ilike('payload->>original_recipient', `%${last10}%`)
                .order('created_at', { ascending: false })
                .limit(1);

            if (templateName) {
                query = query.filter('payload->>templateName', 'eq', templateName);
            }

            const { data } = await query.maybeSingle();
            logRow = data;
        }

        return {
            meta: getWhatsAppDeliveryMeta(logRow),
            log: logRow,
        };
    } catch {
        return {
            meta: getWhatsAppDeliveryMeta(null),
            log: null,
        };
    }
};
