"use client";

import { useEffect, useRef, useCallback } from "react";
import { createReportSession } from "../report-session-api";

interface ReportSessionTrackerProps {
  reportId: string;
}

export function ReportSessionTracker({ reportId }: ReportSessionTrackerProps) {
  const openedAtRef = useRef(Date.now());
  const lastActiveRef = useRef(Date.now());
  const maxScrollRef = useRef(0);
  const reportedRef = useRef(false);

  const reportSession = useCallback(async () => {
    if (reportedRef.current) return;
    const duration = Math.round((Date.now() - openedAtRef.current) / 1000);
    try {
      await createReportSession(reportId, {
        opened_at: new Date(openedAtRef.current).toISOString(),
        last_active_at: new Date(lastActiveRef.current).toISOString(),
        duration_seconds: duration,
        scroll_depth_percent: maxScrollRef.current
      });
    } catch {}
  }, [reportId]);

  useEffect(() => {
    const handleScroll = () => {
      const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollHeight > 0) {
        maxScrollRef.current = Math.max(
          maxScrollRef.current,
          Math.round((window.scrollY / scrollHeight) * 100)
        );
      }
      lastActiveRef.current = Date.now();
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("beforeunload", reportSession);
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") reportSession();
    });

    const interval = setInterval(reportSession, 30_000);

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("beforeunload", reportSession);
      clearInterval(interval);
      reportSession();
    };
  }, [reportSession]);

  return null;
}
