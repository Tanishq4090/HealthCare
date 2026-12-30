import { Check, CheckCircle2, Clock } from 'lucide-react';
import { getWhatsAppDeliveryMeta, type WhatsAppDeliveryMeta } from '../../utils/whatsappDelivery';

interface WhatsAppStatusIndicatorProps {
    meta?: WhatsAppDeliveryMeta | null;
    log?: any;
    variant?: 'bubble' | 'dot';
    tooltipAlign?: 'left' | 'right';
}

/**
 * Renders WhatsApp delivery state for chat bubbles and lead card indicators.
 * Failed deliveries render a red dot with the Meta/WhatsApp reason on hover.
 */
export function WhatsAppStatusIndicator({
    meta,
    log,
    variant = 'bubble',
    tooltipAlign = 'right',
}: WhatsAppStatusIndicatorProps) {
    const resolved = meta || getWhatsAppDeliveryMeta(log);
    const alignClass = tooltipAlign === 'left' ? 'left-0' : 'right-0';

    if (resolved.state === 'failed') {
        if (variant === 'dot') {
            return (
                <span
                    className="group/waerr relative inline-flex items-center justify-center cursor-help shrink-0"
                    title={resolved.reason}
                    onClick={(e) => e.stopPropagation()}
                >
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-red-200 animate-pulse" />
                    <span
                        className={`invisible opacity-0 group-hover/waerr:visible group-hover/waerr:opacity-100 transition-opacity duration-150 absolute bottom-full ${alignClass} mb-2 z-[120] w-60 rounded-lg bg-slate-900 px-2.5 py-2 text-[11px] font-medium leading-snug text-white shadow-xl pointer-events-none whitespace-normal text-left`}
                    >
                        <span className="block font-bold text-red-300 mb-0.5">WhatsApp Delivery Failed</span>
                        {resolved.reason}
                    </span>
                </span>
            );
        }

        return (
            <span
                className="group/waerr relative inline-flex items-center gap-1 cursor-help shrink-0"
                title={resolved.reason}
            >
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-red-200 inline-block" />
                <span className="text-[10px] font-semibold text-red-600">Failed</span>
                <span
                    className={`invisible opacity-0 group-hover/waerr:visible group-hover/waerr:opacity-100 transition-opacity duration-150 absolute bottom-full ${alignClass} mb-2 z-[120] w-64 rounded-lg bg-slate-900 px-2.5 py-2 text-[11px] font-medium leading-snug text-white shadow-xl pointer-events-none whitespace-normal text-left`}
                >
                    <span className="block font-bold text-red-300 mb-0.5">Not Delivered</span>
                    {resolved.reason}
                </span>
            </span>
        );
    }

    if (variant === 'dot') {
        return null;
    }

    if (resolved.state === 'read') {
        return (
            <span className="inline-flex items-center shrink-0" title={resolved.reason}>
                <CheckCircle2 className="w-3 h-3 text-sky-500" />
            </span>
        );
    }

    if (resolved.state === 'delivered') {
        return (
            <span className="inline-flex items-center shrink-0" title={resolved.reason}>
                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
            </span>
        );
    }

    if (resolved.state === 'pending') {
        return (
            <span
                className="group/wapend relative inline-flex items-center gap-0.5 cursor-help shrink-0"
                title={resolved.reason}
            >
                <Clock className="w-3 h-3 text-amber-500" />
                <span
                    className={`invisible opacity-0 group-hover/wapend:visible group-hover/wapend:opacity-100 transition-opacity duration-150 absolute bottom-full ${alignClass} mb-2 z-[120] w-56 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-white shadow-xl pointer-events-none whitespace-normal text-left`}
                >
                    {resolved.reason}
                </span>
            </span>
        );
    }

    return (
        <span className="inline-flex items-center shrink-0" title={resolved.reason}>
            <Check className="w-3 h-3 text-slate-400" />
        </span>
    );
}
