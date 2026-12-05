import { useEffect, useRef, useState } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface RealtimeReportRecord {
  id?: string;
  status?: string;
  species?: string | null;
  condition?: string;
  severity?: number | null;
  [key: string]: unknown;
}

export interface UseRealtimeReportsOptions {
  enabled?: boolean;
  onReportChange?: (
    payload: RealtimePostgresChangesPayload<RealtimeReportRecord>,
  ) => void;
}

export interface UseRealtimeReportsResult {
  isLive: boolean;
  isConfigured: boolean;
  lastEventAt: string | null;
}

export function useRealtimeReports(
  options: UseRealtimeReportsOptions = {},
): UseRealtimeReportsResult {
  const { enabled = true, onReportChange } = options;
  const [isLive, setIsLive] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const onChangeRef = useRef(onReportChange);

  useEffect(() => {
    onChangeRef.current = onReportChange;
  }, [onReportChange]);

  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !supabase) {
      setIsLive(false);
      return;
    }

    const client = supabase;
    const channelName = `reports-changes-${Math.random().toString(36).slice(2, 9)}`;
    const channel = client
      .channel(channelName)
      .on<RealtimeReportRecord>(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reports',
        },
        (payload) => {
          setLastEventAt(new Date().toISOString());
          onChangeRef.current?.(payload);
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setIsLive(true);
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          setIsLive(false);
        }
      });

    return () => {
      setIsLive(false);
      void client.removeChannel(channel);
    };
  }, [enabled]);

  return {
    isLive,
    isConfigured: isSupabaseConfigured,
    lastEventAt,
  };
}
