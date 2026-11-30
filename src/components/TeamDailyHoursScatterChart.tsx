import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
  ZAxis,
} from "recharts";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SlidersHorizontal, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

export interface ScatterTaskSource {
  taskId?: number | string;
  mainId?: string | null;
  taskRefId?: string | null;
  hoursLogged: number;
  logDate: string;
  classification?: string | null;
  taskDescription?: string;
  complexity?: string;
}

export interface ScatterMemberSource {
  userId: number;
  fullName: string;
  roleName?: string;
  taskSummary?: {
    recentTasks?: ScatterTaskSource[];
  };
  dailyLogs?: Array<{
    date: string;
    hours: number;
    classification?: string | null;
  }>;
}

export interface ScatterDotClickPayload {
  userId: number;
  userName: string;
  dateKey: string;
  hours: number;
  tasks: ScatterTaskSource[];
}

interface TeamDailyHoursScatterChartProps {
  members: ScatterMemberSource[];
  targetHours?: number;
  onDotClick?: (payload: ScatterDotClickPayload) => void;
}

interface DailyPoint {
  dateKey: string;
  dateIndex: number;
  dateLabel: string;
  hours: number;
  dotSize: number;
  userId: number;
  userName: string;
  color: string;
  taskCount: number;
  categories: string[];
  tasks: ScatterTaskSource[];
}

const EMPLOYEE_COLORS = [
  "#2563eb",
  "#16a34a",
  "#dc2626",
  "#9333ea",
  "#ea580c",
  "#0891b2",
  "#db2777",
  "#4f46e5",
  "#65a30d",
  "#0d9488",
];

const DEFAULT_DOT_SIZE = 150;
const DEFAULT_SPAN_DAYS = 30;
const MIN_SPAN_DAYS = 1;
const MAX_SPAN_DAYS = 90;
const DRAG_THRESHOLD_PX = 5;
const CHART_MARGIN = { top: 20, right: 28, bottom: 52, left: 8 };
const Y_AXIS_APPROX_WIDTH = 54;

const toDateKey = (raw: string): string | null => {
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseLocalDateKey = (dateKey: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(dt.getTime()) ? null : dt;
};

const formatDateKey = (dt: Date): string => {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getTodayKey = (): string => formatDateKey(new Date());

const shiftDateKey = (dateKey: string, deltaDays: number): string => {
  const base = parseLocalDateKey(dateKey) ?? new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
  return formatDateKey(next);
};

const buildWindowDateKeys = (startKey: string, span: number): string[] => {
  const start = parseLocalDateKey(startKey) ?? new Date();
  const safeSpan = Math.max(MIN_SPAN_DAYS, Math.min(MAX_SPAN_DAYS, span));
  const keys: string[] = [];
  for (let i = 0; i < safeSpan; i++) {
    keys.push(formatDateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
  }
  return keys;
};

const formatShortDate = (dateKey: string): string => {
  const dt = parseLocalDateKey(dateKey);
  if (!dt) return dateKey;
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export const TeamDailyHoursScatterChart = ({
  members,
  targetHours = 9,
  onDotClick,
}: TeamDailyHoursScatterChartProps) => {
  const [spanDays, setSpanDays] = useState<number>(DEFAULT_SPAN_DAYS);
  const [startDate, setStartDate] = useState<string>(() =>
    shiftDateKey(getTodayKey(), -(DEFAULT_SPAN_DAYS - 1))
  );
  const [hourFilter, setHourFilter] = useState<"all" | "below9" | "atOrAbove9">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [dotSize, setDotSize] = useState<number>(DEFAULT_DOT_SIZE);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const wheelSurfaceRef = useRef<HTMLDivElement | null>(null);
  const chartCanvasRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    didDrag: boolean;
    startX: number;
    initialStart: string;
    lastShiftDays: number;
  }>({
    active: false,
    didDrag: false,
    startX: 0,
    initialStart: "",
    lastShiftDays: 0,
  });

  const endDate = useMemo(
    () => shiftDateKey(startDate, Math.max(spanDays - 1, 0)),
    [startDate, spanDays]
  );

  const colorByUserId = useMemo(() => {
    const map = new Map<number, string>();
    members.forEach((m, idx) => {
      map.set(m.userId, EMPLOYEE_COLORS[idx % EMPLOYEE_COLORS.length]);
    });
    return map;
  }, [members]);

  useEffect(() => {
    setSelectedUserIds((prev) => {
      const validIds = new Set(members.map((m) => m.userId));
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      return members.map((m) => m.userId);
    });
  }, [members]);

  const dateKeys = useMemo(
    () => buildWindowDateKeys(startDate, spanDays),
    [startDate, spanDays]
  );

  const allDayTicks = useMemo(() => dateKeys.map((_, idx) => idx), [dateKeys]);

  const dateIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    dateKeys.forEach((k, idx) => map.set(k, idx));
    return map;
  }, [dateKeys]);

  const getPlotAnchorRatio = useCallback((clientX: number): number => {
    const canvasEl = chartCanvasRef.current;
    if (!canvasEl) return 0.5;
    const rect = canvasEl.getBoundingClientRect();
    const plotLeft = rect.left + CHART_MARGIN.left + Y_AXIS_APPROX_WIDTH;
    const plotRight = rect.right - CHART_MARGIN.right;
    const plotWidth = Math.max(1, plotRight - plotLeft);
    return Math.max(0, Math.min(1, (clientX - plotLeft) / plotWidth));
  }, []);

  const zoomDateWindow = useCallback(
    (zoomIn: boolean, anchorRatio = 0.5) => {
      const currentSpanCount = Math.max(MIN_SPAN_DAYS, Math.min(MAX_SPAN_DAYS, spanDays));
      const factor = zoomIn ? 0.8 : 1.25;
      const rawNextCount = zoomIn
        ? Math.min(currentSpanCount - 1, Math.round(currentSpanCount * factor))
        : Math.max(currentSpanCount + 1, Math.round(currentSpanCount * factor));

      const nextSpanCount = Math.max(
        MIN_SPAN_DAYS,
        Math.min(MAX_SPAN_DAYS, rawNextCount)
      );
      if (nextSpanCount === currentSpanCount) return;

      const clampedRatio = Math.max(0, Math.min(1, anchorRatio));
      const currentSpanSpan = Math.max(0, currentSpanCount - 1);
      const nextSpanSpan = Math.max(0, nextSpanCount - 1);
      const anchorOffsetDays = clampedRatio * currentSpanSpan;
      const deltaStartDays = Math.round(anchorOffsetDays - clampedRatio * nextSpanSpan);

      setSpanDays(nextSpanCount);
      setStartDate((prevStart) => shiftDateKey(prevStart, deltaStartDays));
    },
    [spanDays]
  );

  useEffect(() => {
    const el = wheelSurfaceRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const ratio = getPlotAnchorRatio(e.clientX);

      if (e.ctrlKey) {
        e.preventDefault();
        zoomDateWindow(e.deltaY < 0, ratio);
        return;
      }

      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && Math.abs(e.deltaY) >= 4) {
        e.preventDefault();
        zoomDateWindow(e.deltaY < 0, ratio);
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [getPlotAnchorRatio, zoomDateWindow]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      didDrag: false,
      startX: e.clientX,
      initialStart: startDate,
      lastShiftDays: 0,
    };
    setIsDragging(true);
  };

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const st = dragStateRef.current;
      if (!st.active) return;

      const deltaX = e.clientX - st.startX;
      if (Math.abs(deltaX) > DRAG_THRESHOLD_PX) {
        st.didDrag = true;
      }
      if (!st.didDrag) return;

      const canvasEl = chartCanvasRef.current;
      const rect = canvasEl?.getBoundingClientRect();
      const plotWidth = rect
        ? Math.max(240, rect.width - CHART_MARGIN.left - CHART_MARGIN.right - Y_AXIS_APPROX_WIDTH)
        : 900;
      const pixelsPerDay = Math.max(12, plotWidth / Math.max(spanDays, 1));
      const shiftDays = -Math.round(deltaX / pixelsPerDay);

      if (shiftDays !== st.lastShiftDays) {
        st.lastShiftDays = shiftDays;
        setStartDate(shiftDateKey(st.initialStart, shiftDays));
      }
    };

    const onMouseUp = () => {
      if (!dragStateRef.current.active) return;
      dragStateRef.current.active = false;
      setIsDragging(false);
      window.setTimeout(() => {
        dragStateRef.current.didDrag = false;
      }, 0);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [spanDays]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    members.forEach((m) => {
      (m.taskSummary?.recentTasks ?? []).forEach((t) => {
        if (t.classification) set.add(t.classification);
      });
      (m.dailyLogs ?? []).forEach((l) => {
        if (l.classification) set.add(l.classification);
      });
    });
    return ["ALL", ...Array.from(set)];
  }, [members]);

  const seriesByMember = useMemo(() => {
    const selectedSet = new Set(selectedUserIds);

    return members
      .filter((m) => selectedSet.has(m.userId))
      .map((member) => {
        const dayBucket = new Map<
          string,
          {
            hours: number;
            taskCount: number;
            categories: Set<string>;
            tasks: ScatterTaskSource[];
          }
        >();

        const addEntry = (
          rawDate: string,
          hours: number,
          classification?: string | null,
          taskObj?: ScatterTaskSource
        ) => {
          if (categoryFilter !== "ALL" && classification !== categoryFilter) {
            return;
          }
          const key = toDateKey(rawDate);
          if (!key || !dateIndexMap.has(key)) return;

          const current = dayBucket.get(key) ?? {
            hours: 0,
            taskCount: 0,
            categories: new Set<string>(),
            tasks: [],
          };
          current.hours += Number(hours || 0);
          current.taskCount += 1;
          if (classification) current.categories.add(classification);
          if (taskObj) current.tasks.push(taskObj);
          dayBucket.set(key, current);
        };

        if (member.dailyLogs && member.dailyLogs.length > 0) {
          member.dailyLogs.forEach((log) =>
            addEntry(log.date, log.hours, log.classification, {
              hoursLogged: log.hours,
              logDate: log.date,
              classification: log.classification ?? null,
              taskDescription: "Daily logged hours",
            })
          );
        } else {
          (member.taskSummary?.recentTasks ?? []).forEach((task) =>
            addEntry(task.logDate, task.hoursLogged, task.classification, task)
          );
        }

        const points: DailyPoint[] = [];
        dayBucket.forEach((val, key) => {
          const roundedHours = Number(val.hours.toFixed(2));
          if (hourFilter === "below9" && roundedHours >= targetHours) return;
          if (hourFilter === "atOrAbove9" && roundedHours < targetHours) return;

          const idx = dateIndexMap.get(key)!;
          points.push({
            dateKey: key,
            dateIndex: idx,
            dateLabel: formatShortDate(key),
            hours: roundedHours,
            dotSize,
            userId: member.userId,
            userName: member.fullName,
            color: colorByUserId.get(member.userId) ?? "#2563eb",
            taskCount: val.taskCount,
            categories: Array.from(val.categories),
            tasks: val.tasks,
          });
        });

        points.sort((a, b) => a.dateIndex - b.dateIndex);

        return {
          userId: member.userId,
          fullName: member.fullName,
          color: colorByUserId.get(member.userId) ?? "#2563eb",
          points,
        };
      });
  }, [
    members,
    selectedUserIds,
    dateIndexMap,
    hourFilter,
    categoryFilter,
    targetHours,
    dotSize,
    colorByUserId,
  ]);

  const totalVisiblePoints = useMemo(
    () => seriesByMember.reduce((sum, s) => sum + s.points.length, 0),
    [seriesByMember]
  );

  const yMax = useMemo(() => {
    let maxVal = targetHours + 2;
    seriesByMember.forEach((s) => {
      s.points.forEach((p) => {
        if (p.hours > maxVal) maxVal = Math.ceil(p.hours) + 1;
      });
    });
    return maxVal;
  }, [seriesByMember, targetHours]);

  const handleSpanChange = (days: number) => {
    const clamped = Math.max(MIN_SPAN_DAYS, Math.min(MAX_SPAN_DAYS, days));
    setSpanDays(clamped);
  };

  const handleStartDateChange = (nextStart: string) => {
    if (!nextStart) return;
    setStartDate(nextStart);
  };

  const handleEndDateChange = (nextEnd: string) => {
    if (!nextEnd) return;
    setStartDate(shiftDateKey(nextEnd, -(Math.max(spanDays, 1) - 1)));
  };

  const toggleMember = (userId: number) => {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const selectAllMembers = () => {
    setSelectedUserIds(members.map((m) => m.userId));
  };

  const clearMembers = () => {
    setSelectedUserIds([]);
  };

  const resetFilters = () => {
    const today = getTodayKey();
    setSpanDays(DEFAULT_SPAN_DAYS);
    setStartDate(shiftDateKey(today, -(DEFAULT_SPAN_DAYS - 1)));
    setHourFilter("all");
    setCategoryFilter("ALL");
    setDotSize(DEFAULT_DOT_SIZE);
    setSelectedUserIds(members.map((m) => m.userId));
  };

  const handlePointClick = (entry: any) => {
    if (dragStateRef.current.didDrag) return;
    const pt: DailyPoint | undefined = entry?.payload ?? entry;
    if (!pt || !onDotClick) return;
    onDotClick({
      userId: pt.userId,
      userName: pt.userName,
      dateKey: pt.dateKey,
      hours: pt.hours,
      tasks: pt.tasks ?? [],
    });
  };

  return (
    <div className="mt-5 rounded-lg border border-border bg-card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">
            Daily Working Hours Scatter · Fixed Span: {spanDays}d ({startDate} to {endDate})
          </h3>
          <p className="text-xs text-muted-foreground">
            Set window size with Span · Drag left/right to move dates across the fixed {spanDays}d window · Hover dot for task info · Click dot to filter Task Details ·{" "}
            <span className="font-semibold text-foreground">{targetHours}h</span> target line
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Regulate:</span>
          </div>

          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>From</span>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="h-8 w-36 text-xs [&::-webkit-calendar-picker-indicator]:brightness-0 [&::-webkit-calendar-picker-indicator]:invert"
            />
          </label>

          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>To</span>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => handleEndDateChange(e.target.value)}
              className="h-8 w-36 text-xs [&::-webkit-calendar-picker-indicator]:brightness-0 [&::-webkit-calendar-picker-indicator]:invert"
            />
          </label>

          <div className="flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-xs">
            <button
              type="button"
              onClick={() => zoomDateWindow(true, 0.5)}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Zoom in span (fewer days)"
              aria-label="Zoom in span"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomDateWindow(false, 0.5)}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Zoom out span (more days)"
              aria-label="Zoom out span"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="text-muted-foreground">Span:</span>
            <input
              type="range"
              min={MIN_SPAN_DAYS}
              max={MAX_SPAN_DAYS}
              value={Math.min(spanDays, MAX_SPAN_DAYS)}
              onChange={(e) => handleSpanChange(Number(e.target.value))}
              className="h-1.5 w-16 cursor-pointer accent-primary"
              aria-label="Span window size in days"
            />
            <Input
              type="number"
              min={MIN_SPAN_DAYS}
              max={MAX_SPAN_DAYS}
              value={spanDays}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val) && val >= MIN_SPAN_DAYS) handleSpanChange(val);
              }}
              className="h-6 w-12 px-1 text-center text-xs"
              aria-label="Span window days"
            />
            <span className="text-muted-foreground">d</span>
          </div>

          <div className="flex h-8 items-center gap-2 rounded-md border border-border bg-background px-2.5 text-xs">
            <span className="text-muted-foreground">Dot:</span>
            <input
              type="range"
              min={40}
              max={400}
              step={10}
              value={dotSize}
              onChange={(e) => setDotSize(Number(e.target.value))}
              className="h-1.5 w-16 cursor-pointer accent-primary"
              aria-label="Scatter dot size"
            />
            <Input
              type="number"
              min={30}
              max={500}
              step={10}
              value={dotSize}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val) && val >= 20) {
                  setDotSize(Math.min(600, val));
                }
              }}
              className="h-6 w-14 px-1.5 text-center text-xs"
              aria-label="Scatter dot size value"
            />
          </div>

          <Select
            value={hourFilter}
            onValueChange={(v) =>
              setHourFilter(v as "all" | "below9" | "atOrAbove9")
            }
          >
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Hours</SelectItem>
              <SelectItem value="below9">&lt; {targetHours}h (Under)</SelectItem>
              <SelectItem value="atOrAbove9">&ge; {targetHours}h (Target+)</SelectItem>
            </SelectContent>
          </Select>

          {availableCategories.length > 1 && (
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="h-8 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {availableCategories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat === "ALL" ? "All Types" : cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1 px-2 text-xs text-muted-foreground"
            onClick={resetFilters}
            title="Reset filters"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        </div>
      </div>

      <div className="mb-4 rounded-md border border-border bg-muted/20 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Employees ({selectedUserIds.length}/{members.length} selected)
          </span>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={selectAllMembers}
              className="font-medium text-primary hover:underline"
            >
              Select All
            </button>
            <span className="text-muted-foreground">·</span>
            <button
              type="button"
              onClick={clearMembers}
              className="font-medium text-muted-foreground hover:text-foreground hover:underline"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          {members.map((member) => {
            const checked = selectedUserIds.includes(member.userId);
            const color = colorByUserId.get(member.userId) ?? "#2563eb";
            return (
              <label
                key={member.userId}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs transition-colors hover:bg-muted/40"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => toggleMember(member.userId)}
                />
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="font-medium text-foreground">{member.fullName}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div
        ref={wheelSurfaceRef}
        onMouseDown={handleMouseDown}
        className={`w-full overflow-hidden select-none ${
          isDragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        title="Drag left/right to move dates across the fixed span · Pinch/scroll vertically to zoom span around pointer"
      >
        <div ref={chartCanvasRef} className="h-[480px] w-full">
          {totalVisiblePoints === 0 ? (
            <div className="flex h-full items-center justify-center rounded-md border border-dashed border-border text-sm text-muted-foreground">
              No daily working-hour points match the current selection or filters.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.4} />

                <XAxis
                  type="number"
                  dataKey="dateIndex"
                  name="Day"
                  domain={[0, Math.max(dateKeys.length - 1, 0)]}
                  ticks={allDayTicks}
                  interval={0}
                  angle={-45}
                  textAnchor="end"
                  height={62}
                  tickFormatter={(val: number) => {
                    const idx = Math.round(val);
                    const key = dateKeys[idx];
                    return key ? formatShortDate(key) : "";
                  }}
                  tick={{ fontSize: 10 }}
                  label={{
                    value: `Dates (${spanDays}-Day Fixed Span)`,
                    position: "insideBottom",
                    offset: -6,
                    fontSize: 11,
                  }}
                />

                <YAxis
                  type="number"
                  dataKey="hours"
                  name="Working Hours"
                  domain={[0, yMax]}
                  unit="h"
                  tick={{ fontSize: 11 }}
                  label={{
                    value: "Working Hours",
                    angle: -90,
                    position: "insideLeft",
                    offset: 6,
                    fontSize: 11,
                  }}
                />

                <ZAxis
                  type="number"
                  dataKey="dotSize"
                  range={[dotSize, dotSize]}
                  name="Dot Size"
                />

                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as DailyPoint;
                    const diff = Number((pt.hours - targetHours).toFixed(1));
                    return (
                      <div className="max-w-xs rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg">
                        <div className="mb-1.5 flex items-center justify-between gap-3 border-b border-border pb-1.5">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: pt.color }}
                            />
                            <span>{pt.userName}</span>
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {pt.dateKey}
                          </span>
                        </div>

                        <div className="mb-2 flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Total Logged:</span>
                          <span className="font-semibold text-foreground">
                            {pt.hours.toFixed(1)}h{" "}
                            <span
                              className={
                                diff >= 0 ? "text-emerald-600" : "text-red-500"
                              }
                            >
                              ({diff >= 0 ? `+${diff}h` : `${diff}h`} vs {targetHours}h)
                            </span>
                          </span>
                        </div>

                        {pt.tasks.length > 0 && (
                          <div className="space-y-1.5 border-t border-border pt-1.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Tasks ({pt.tasks.length})
                            </p>
                            {pt.tasks.map((task, idx) => (
                              <div
                                key={`${task.taskId ?? idx}`}
                                className="rounded bg-muted/50 px-2 py-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono text-[10px] font-semibold text-primary">
                                    {task.taskRefId ?? task.mainId ?? "Task"}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {task.classification && (
                                      <span className="rounded bg-background px-1.5 py-0.2 text-[9px] font-bold uppercase text-muted-foreground">
                                        {task.classification}
                                      </span>
                                    )}
                                    <span className="font-semibold text-foreground">
                                      {Number(task.hoursLogged ?? 0).toFixed(1)}h
                                    </span>
                                  </div>
                                </div>
                                {task.taskDescription && (
                                  <p className="mt-0.5 line-clamp-2 text-[11px] text-foreground/90">
                                    {task.taskDescription}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        <p className="mt-2 text-[10px] font-medium text-primary">
                          Click dot to open in Task Details ↓
                        </p>
                      </div>
                    );
                  }}
                />

                <ReferenceLine
                  y={targetHours}
                  stroke="#ef4444"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  label={{
                    value: `${targetHours}h Constant Target`,
                    position: "insideTopRight",
                    fill: "#ef4444",
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />

                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 10 }} />

                {seriesByMember.map((series) => (
                  <Scatter
                    key={series.userId}
                    name={series.fullName}
                    data={series.points}
                    fill={series.color}
                    fillOpacity={0.85}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={handlePointClick}
                  />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};

export default TeamDailyHoursScatterChart;









