import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { format } from "date-fns";
import { isAxiosError } from "axios";
import axiosInstance from "@/api/axios";

export interface LeaveRow {
  leaveId: string;
  leaveDate: string;
  leaveType: "Full" | "Half";
}

export interface HolidayRow {
  holidayDate: string;
  holidayName: string;
}

export interface HolidayImportSummary {
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  failureCount: number;
  rows: {
    rowNumber: number;
    holidayName: string;
    success: boolean;
    message: string;
  }[];
}

interface LeaveContextType {
  leaveHistory: LeaveRow[];
  holidays: HolidayRow[];
  holidaysError: string | null;
  holidaysLoading: boolean;
  loading: boolean;
  calMonth: number;
  calYear: number;
  setCalMonth: (month: number) => void;
  setCalYear: (year: number) => void;
  fetchLeaveHistory: (type?: string, date?: string) => Promise<void>;
  fetchHolidays: () => Promise<void>;
  importHolidays: (file: File) => Promise<HolidayImportSummary>;
  submitLeave: (leaveDate: string, leaveType: "Full" | "Half") => Promise<void>;
  deleteLeave: (leaveId: string) => Promise<void>;
}

const LeaveContext = createContext<LeaveContextType | null>(null);

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "https://localhost:44352/api").replace(/\/api$/, "");

const getAuthHeaders = () => {
  const token = localStorage.getItem("token");
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
};

export const LeaveProvider: React.FC<{
  children: React.ReactNode;
  userId: number | string | null;
}> = ({ children, userId }) => {
  const [leaveHistory, setLeaveHistory] = useState<LeaveRow[]>([]);
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [holidaysError, setHolidaysError] = useState<string | null>(null);
  const [holidaysLoading, setHolidaysLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth());
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());

  const fetchLeaveHistory = useCallback(
    async (type = "month", date = format(new Date(), "yyyy-MM-dd")) => {
      if (!userId) return;
      const token = localStorage.getItem("token");
      if (!token) {
        console.warn("No auth token found in localStorage.");
        return;
      }
      setLoading(true);
      try {
        const params = new URLSearchParams({ userId: String(userId), type, date });
        const res = await fetch(`${BASE_URL}/api/leave/list?${params.toString()}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            accept: "*/*",
            "Content-Type": "application/json",
          },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const data: LeaveRow[] = Array.isArray(json) ? json : json.data ?? [];
        setLeaveHistory(data);
      } catch (err) {
        console.error("Failed to fetch leave history:", err);
        setLeaveHistory([]);
      } finally {
        setLoading(false);
      }
    },
    [userId]
  );

  const fetchHolidays = useCallback(async () => {
    if (userId == null || !localStorage.getItem("token")) {
      setHolidays([]);
      setHolidaysError(null);
      setHolidaysLoading(false);
      return;
    }

    setHolidaysLoading(true);
    setHolidaysError(null);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const { data } = await axiosInstance.get<HolidayRow[]>("/leave/holidays");
          setHolidays(data);
          return;
        } catch (error) {
          if (!isAxiosError(error) || error.response || attempt === 2) {
            throw error;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
        }
      }
    } catch (err) {
      console.error("Failed to fetch company holidays:", err);
      setHolidaysError("Company holidays couldn't be loaded. Check that the backend is running and try again.");
    } finally {
      setHolidaysLoading(false);
    }
  }, [userId]);

  const importHolidays = useCallback(async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    const { data } = await axiosInstance.post<HolidayImportSummary>(
      "/leave/holidays/import",
      formData,
      { headers: { "Content-Type": "multipart/form-data" } }
    );
    await fetchHolidays();
    return data;
  }, [fetchHolidays]);

  // Initial load for the current month
  useEffect(() => {
    void fetchLeaveHistory();
    void fetchWeeklyLeaveHistory();
  }, [fetchLeaveHistory, fetchWeeklyLeaveHistory]);

  useEffect(() => {
    fetchHolidays();
  }, [fetchHolidays]);

  const submitLeave = useCallback(
    async (leaveDate: string, leaveType: "Full" | "Half") => {
      const token = localStorage.getItem("token");
      const res = await fetch(`${BASE_URL}/api/leave/submit`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ leaveDate, leaveType }),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => null);
        throw new Error(error?.message ?? `HTTP ${res.status}`);
      }
      // Refresh the currently visible month after submit
      const firstDay = format(new Date(calYear, calMonth, 1), "yyyy-MM-dd");
      await fetchLeaveHistory("month", firstDay);
      await fetchWeeklyLeaveHistory();
      setRefreshVersion((version) => version + 1);
    },
    [calMonth, calYear, fetchLeaveHistory, fetchWeeklyLeaveHistory]
  );

  const deleteLeave = useCallback(
    async (leaveId: string) => {
      const token = localStorage.getItem("token");
      const res = await fetch(`${BASE_URL}/api/leave/${leaveId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          accept: "*/*",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Optimistic removal + refresh
      setLeaveHistory((prev) => prev.filter((r) => r.leaveId !== leaveId));
      const firstDay = format(new Date(calYear, calMonth, 1), "yyyy-MM-dd");
      await fetchLeaveHistory("month", firstDay);
      await fetchWeeklyLeaveHistory();
      setRefreshVersion((version) => version + 1);
    },
    [calMonth, calYear, fetchLeaveHistory, fetchWeeklyLeaveHistory]
  );

  return (
    <LeaveContext.Provider
      value={{
        leaveHistory,
        holidays,
        holidaysError,
        holidaysLoading,
        loading,
        calMonth,
        calYear,
        setCalMonth,
        setCalYear,
        fetchLeaveHistory,
        fetchHolidays,
        importHolidays,
        submitLeave,
        deleteLeave,
      }}
    >
      {children}
    </LeaveContext.Provider>
  );
};

export const useLeave = () => {
  const ctx = useContext(LeaveContext);
  if (!ctx) throw new Error("useLeave must be used within LeaveProvider");
  return ctx;
};