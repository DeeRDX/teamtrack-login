import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, BriefcaseBusiness, Download, Loader2, Users } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  downloadTasksByDateRangeExcelApi,
  getDmAssetsEmployeesApi,
  getTasksByDateRangeApi,
  type EmployeeSummaryDto,
  type TaskRangeItemDto,
} from "@/api/tasks.api";

interface RosterMember {
  memberKey: string;
  userId: number;
  enumber: string;
  fullName: string;
  email: string;
  roleId: number;
  roleName: string;
  teamName: string | null;
  assetName: string;
  assetId?: number;
  loggedHours: number;
  expectedHours: number;
  leaveDays: number;
}

interface ExportAssetOption {
  assetId?: number;
  assetName: string;
  assetFunction: string | null;
  memberCount: number;
}

type ExportSelectionMode = "all" | "multiple" | "single";
type ExportPeriod = "week" | "month";
type ExcelLayout = "perAsset" | "combined";
type Range = "week" | "month";
type UtilizationFilter = "all" | "below" | "within" | "above";

const keyOf = (value?: string | null) => (value ?? "").trim().toLowerCase();

const getLoggedInUserId = (): number | null => {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.userId === "number" ? parsed.userId : Number(parsed?.userId) || null;
  } catch {
    return null;
  }
};

const formatDateLocal = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getDateRangeBounds = (range: Range) => {
  const now = new Date();
  if (range === "week") {
    const day = now.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { startDate: formatDateLocal(start), endDate: formatDateLocal(end) };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { startDate: formatDateLocal(start), endDate: formatDateLocal(end) };
};

const countWeekdaysInRange = (startDateStr: string, endDateStr: string) => {
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const [ey, em, ed] = endDateStr.split("-").map(Number);
  const current = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  let weekdays = 0;

  while (current <= end) {
    const day = current.getDay();
    if (day !== 0 && day !== 6) weekdays++;
    current.setDate(current.getDate() + 1);
  }
  return weekdays;
};

const computeExpectedHours = (
  range: Range,
  startDate: string,
  endDate: string,
  dailyHours?: number | null,
  leaveDays = 0
) => {
  const ratePerDay = dailyHours && dailyHours > 0 ? dailyHours : 8.5;
  const workingDays = range === "week" ? 5 : Math.min(countWeekdaysInRange(startDate, endDate), 20);
  return Number((Math.max(workingDays - leaveDays, 0) * ratePerDay).toFixed(1));
};

const utilizationFor = (member: RosterMember) =>
  member.expectedHours > 0 ? Math.round((member.loggedHours / member.expectedHours) * 100) : 0;

const initialsFor = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase()
    .slice(0, 2);

const utilizationClass = (utilization: number) => {
  if (utilization < 70) return "bg-red-50 text-red-700";
  if (utilization <= 90) return "bg-amber-50 text-amber-700";
  return "bg-green-50 text-green-700";
};

const triggerFileDownload = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

const buildFilename = (baseName: string, suffix?: string) => {
  const sanitized =
    baseName
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_") || "Tasks_Export";
  const withoutExt = sanitized.toLowerCase().endsWith(".xlsx") ? sanitized.slice(0, -5) : sanitized;
  return suffix ? `${withoutExt}_${suffix}.xlsx` : `${withoutExt}.xlsx`;
};

const DeliveryManagerView = () => {
  const [members, setMembers] = useState<RosterMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<Range>("week");
  const [selectedAsset, setSelectedAsset] = useState<string | null>(null);
  const [selectedTeam, setSelectedTeam] = useState("all");
  const [utilizationFilter, setUtilizationFilter] = useState<UtilizationFilter>("all");

  const [exportOpen, setExportOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState<ExportSelectionMode>("all");
  const [selectedAssetNames, setSelectedAssetNames] = useState<string[]>([]);
  const [exportPeriod, setExportPeriod] = useState<ExportPeriod>("month");
  const [excelLayout, setExcelLayout] = useState<ExcelLayout>("perAsset");
  const [exportFilename, setExportFilename] = useState("");
  const [filenameEdited, setFilenameEdited] = useState(false);

  const fetchPortfolio = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const dmUserId = getLoggedInUserId();
      if (!dmUserId) {
        setError("Could not identify the logged-in Delivery Manager.");
        setMembers([]);
        return;
      }

      const { startDate, endDate } = getDateRangeBounds(range);
      const [dmData, tasksData] = await Promise.all([
        getDmAssetsEmployeesApi(dmUserId),
        getTasksByDateRangeApi({ startDate, endDate }),
      ]);

      const hoursByUserAsset = new Map<string, number>();
      const hoursByEnumberAsset = new Map<string, number>();
      const assetIdByName = new Map<string, number>();

      for (const task of tasksData as TaskRangeItemDto[]) {
        const assetKey = keyOf(task.assetName);
        if (!assetKey) continue;

        const hrs = Number(task.hoursLogged ?? 0);
        if (task.userId > 0) {
          const key = `${task.userId}::${assetKey}`;
          hoursByUserAsset.set(key, (hoursByUserAsset.get(key) ?? 0) + hrs);
        }

        const enumKey = keyOf(task.enumber);
        if (enumKey) {
          const key = `${enumKey}::${assetKey}`;
          hoursByEnumberAsset.set(key, (hoursByEnumberAsset.get(key) ?? 0) + hrs);
        }

        if (task.assetId && task.assetId > 0) {
          assetIdByName.set(assetKey, task.assetId);
        }
      }

      const builtMembers: RosterMember[] = [];
      const seenAssetMembers = new Set<string>();

      Object.entries(dmData.assetEmployee ?? {}).forEach(([assetName, employees]) => {
        const cleanAssetName = assetName.trim() || "Unassigned";
        const assetKey = keyOf(cleanAssetName);

        (employees as EmployeeSummaryDto[] ?? []).forEach((emp, idx) => {
          const enumKey = keyOf(emp.enumber);
          const uniquePersonId =
            emp.userId > 0 ? String(emp.userId) : enumKey || emp.email?.trim() || `${emp.fullName}-${idx}`;
          const dedupeKey = `${assetKey}::${uniquePersonId}`;

          if (seenAssetMembers.has(dedupeKey)) return;
          seenAssetMembers.add(dedupeKey);

          const matchedHours =
            (emp.userId > 0 ? hoursByUserAsset.get(`${emp.userId}::${assetKey}`) : undefined) ??
            (enumKey ? hoursByEnumberAsset.get(`${enumKey}::${assetKey}`) : undefined) ??
            0;

          const leaveDays = 0;

          builtMembers.push({
            memberKey: dedupeKey,
            userId: emp.userId,
            enumber: emp.enumber,
            fullName: emp.fullName,
            email: emp.email,
            roleId: emp.roleId,
            roleName: emp.roleName || (emp.roleId === 2 ? "Tech Lead" : "Team Member"),
            teamName: emp.teamName ?? `${cleanAssetName} Team`,
            assetName: cleanAssetName,
            assetId: assetIdByName.get(assetKey),
            loggedHours: Number(matchedHours.toFixed(1)),
            expectedHours: computeExpectedHours(range, startDate, endDate, emp.dailyHours, leaveDays),
            leaveDays,
          });
        });
      });

      setMembers(builtMembers);
    } catch (err) {
      console.error("Failed to fetch delivery manager portfolio:", err);
      setError("We couldn't load your project portfolio. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchPortfolio();
  }, [fetchPortfolio]);

  const assets = useMemo(() => {
    const groups = new Map<string, RosterMember[]>();
    members.forEach((member) => {
      groups.set(member.assetName, [...(groups.get(member.assetName) ?? []), member]);
    });

    return Array.from(groups, ([name, assetMembers]) => {
      const expected = assetMembers.reduce((sum, m) => sum + m.expectedHours, 0);
      const logged = assetMembers.reduce((sum, m) => sum + m.loggedHours, 0);
      const teams = new Set(assetMembers.map((m) => m.teamName).filter(Boolean));
      return {
        name,
        assetId: assetMembers.find((m) => m.assetId && m.assetId > 0)?.assetId,
        members: assetMembers,
        teamCount: teams.size,
        utilization: expected > 0 ? Math.round((logged / expected) * 100) : 0,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [members]);

  useEffect(() => {
    if (assets.length === 0) {
      setSelectedAsset(null);
    } else if (!selectedAsset || !assets.some((asset) => asset.name === selectedAsset)) {
      setSelectedAsset(assets[0].name);
    }
  }, [assets, selectedAsset]);

  const selectedProject = assets.find((asset) => asset.name === selectedAsset);
  const projectMembers = selectedProject?.members ?? [];

  const teams = useMemo(
    () =>
      Array.from(
        new Set(projectMembers.map((m) => m.teamName).filter((name): name is string => !!name))
      ).sort((a, b) => a.localeCompare(b)),
    [projectMembers]
  );

  const filteredMembers = useMemo(
    () =>
      projectMembers.filter((member) => {
        const utilization = utilizationFor(member);
        const matchesTeam = selectedTeam === "all" || member.teamName === selectedTeam;
        const matchesUtilization =
          utilizationFilter === "all" ||
          (utilizationFilter === "below" && utilization < 70) ||
          (utilizationFilter === "within" && utilization >= 70 && utilization <= 90) ||
          (utilizationFilter === "above" && utilization > 90);
        return matchesTeam && matchesUtilization;
      }),
    [projectMembers, selectedTeam, utilizationFilter]
  );

  const exportOptions: ExportAssetOption[] = useMemo(
    () =>
      assets.map((asset) => ({
        assetId: asset.assetId,
        assetName: asset.name,
        assetFunction:
          asset.teamCount > 0
            ? `${asset.teamCount} ${asset.teamCount === 1 ? "team" : "teams"}`
            : null,
        memberCount: asset.members.length,
      })),
    [assets]
  );

  const handleSelectionModeChange = (nextMode: ExportSelectionMode) => {
    setSelectionMode(nextMode);
    setExportError(null);

    if (nextMode === "all") {
      setSelectedAssetNames(exportOptions.map((asset) => asset.assetName));
      return;
    }

    if (nextMode === "single") {
      const activeMatch =
        selectedProject &&
        exportOptions.find((opt) => keyOf(opt.assetName) === keyOf(selectedProject.name));
      const chosen = activeMatch ?? exportOptions[0];
      setSelectedAssetNames(chosen ? [chosen.assetName] : []);
      return;
    }

    setSelectedAssetNames((current) =>
      Array.from(new Set(current.filter((name) => exportOptions.some((opt) => opt.assetName === name))))
    );
  };

  const toggleAssetSelection = (assetName: string, shouldSelect: boolean) => {
    setExportError(null);
    setSelectedAssetNames((current) => {
      const unique = Array.from(new Set(current));
      if (shouldSelect) return unique.includes(assetName) ? unique : [...unique, assetName];
      return unique.filter((name) => name !== assetName);
    });
  };

  const selectedExportAssets = useMemo(() => {
    if (selectionMode === "all") return exportOptions;
    if (selectionMode === "single") {
      const match = exportOptions.find((asset) => asset.assetName === selectedAssetNames[0]);
      return match ? [match] : [];
    }
    return exportOptions.filter((asset) => selectedAssetNames.includes(asset.assetName));
  }, [exportOptions, selectedAssetNames, selectionMode]);

  const selectedMemberCount = selectedExportAssets.reduce((total, asset) => total + asset.memberCount, 0);
  const assetLabel = selectedExportAssets.length === 1 ? "asset" : "assets";
  const memberLabel = selectedMemberCount === 1 ? "member" : "members";
  const suggestedFilename = `${selectedExportAssets.length} ${assetLabel} · ${selectedMemberCount} ${memberLabel} · this ${exportPeriod}.xlsx`;

  useEffect(() => {
    if (!filenameEdited) {
      setExportFilename(suggestedFilename);
    }
  }, [filenameEdited, suggestedFilename]);

  const openExportDialog = () => {
    setExportError(null);
    setFilenameEdited(false);
    setExportPeriod(range);
    setExcelLayout("combined");
    setSelectionMode("all");
    setSelectedAssetNames(exportOptions.map((asset) => asset.assetName));
    setExportOpen(true);
  };

  const handleExportExcel = async () => {
    if (selectedExportAssets.length === 0) return;

    setExporting(true);
    setExportError(null);

    try {
      const { startDate, endDate } = getDateRangeBounds(exportPeriod);

      if (selectionMode === "all" && excelLayout === "combined") {
        const blob = await downloadTasksByDateRangeExcelApi({
          startDate,
          endDate,
          assetId: undefined,
        });
        triggerFileDownload(blob, buildFilename(exportFilename));
        setExportOpen(false);
        return;
      }

      const periodTasks = await getTasksByDateRangeApi({ startDate, endDate });
      const periodAssetIdByName = new Map<string, number>();
      for (const task of periodTasks as TaskRangeItemDto[]) {
        const assetKey = keyOf(task.assetName);
        if (assetKey && task.assetId && task.assetId > 0) {
          periodAssetIdByName.set(assetKey, task.assetId);
        }
      }

      if (selectionMode === "single" || selectedExportAssets.length === 1) {
        const chosen = selectedExportAssets[0];
        const resolvedAssetId = chosen.assetId ?? periodAssetIdByName.get(keyOf(chosen.assetName));

        if (!resolvedAssetId) {
          setExportError(
            `No tasks with a valid asset ID found for "${chosen.assetName}" in this ${exportPeriod}.`
          );
          return;
        }

        const blob = await downloadTasksByDateRangeExcelApi({
          startDate,
          endDate,
          assetId: resolvedAssetId,
        });
        triggerFileDownload(blob, buildFilename(exportFilename));
        setExportOpen(false);
        return;
      }

      let downloadedCount = 0;
      for (const asset of selectedExportAssets) {
        const resolvedAssetId = asset.assetId ?? periodAssetIdByName.get(keyOf(asset.assetName));
        if (!resolvedAssetId) continue;

        const blob = await downloadTasksByDateRangeExcelApi({
          startDate,
          endDate,
          assetId: resolvedAssetId,
        });
        const safeAssetName = asset.assetName.replace(/[^a-zA-Z0-9_-]+/g, "_");
        triggerFileDownload(blob, buildFilename(exportFilename, safeAssetName));
        downloadedCount++;
      }

      if (downloadedCount === 0) {
        setExportError(`No tasks with a valid asset ID found for the selected assets in this ${exportPeriod}.`);
        return;
      }

      setExportOpen(false);
    } catch (err) {
      console.error("Failed to download Excel report:", err);
      setExportError("Failed to export the report. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const totalExpected = members.reduce((sum, m) => sum + m.expectedHours, 0);
  const totalLogged = members.reduce((sum, m) => sum + m.loggedHours, 0);
  const averageUtilization = totalExpected > 0 ? Math.round((totalLogged / totalExpected) * 100) : 0;
  const belowTargetCount = members.filter((m) => utilizationFor(m) < 70).length;

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 p-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading your project portfolio...
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
          <AlertCircle className="h-8 w-8 text-destructive" />
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={fetchPortfolio}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">My projects</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Delivery portfolio overview · {range === "week" ? "this week" : "this month"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-border p-1">
            {(["week", "month"] as const).map((value) => (
              <button
                key={value}
                onClick={() => setRange(value)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                  range === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                This {value}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={openExportDialog}
            disabled={exporting}
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Export
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Assets" value={assets.length} icon={<BriefcaseBusiness className="h-4 w-4" />} />
        <SummaryCard label="Team members" value={members.length} icon={<Users className="h-4 w-4" />} />
        <SummaryCard
          label="Avg utilization"
          value={`${averageUtilization}%`}
          detail={range === "week" ? "This week" : "This month"}
        />
        <SummaryCard label="Below 70%" value={belowTargetCount} detail="Team members" />
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">Your assets</h3>
          <span className="text-xs text-muted-foreground">{assets.length} projects</span>
        </div>
        {assets.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              No project members are assigned to your portfolio yet.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {assets.map((asset) => (
              <button
                key={asset.name}
                onClick={() => {
                  setSelectedAsset(asset.name);
                  setSelectedTeam("all");
                  setUtilizationFilter("all");
                }}
                className={`rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50 ${
                  selectedAsset === asset.name
                    ? "border-primary ring-1 ring-primary/20"
                    : "border-border"
                }`}
              >
                <p className="font-mono text-sm font-bold text-foreground">{asset.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {asset.teamCount} {asset.teamCount === 1 ? "team" : "teams"} · {asset.members.length} members
                </p>
                <div className="mt-4 flex items-end justify-between">
                  <span className="text-xs text-muted-foreground">Avg utilization</span>
                  <span className="text-lg font-semibold text-foreground">{asset.utilization}%</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedProject && (
        <Card>
          <CardContent className="p-0">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-5">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  {selectedProject.name} · team members
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Project portfolio · this {range}, standard workday expected hours
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <UtilizationLegend color="bg-red-500" label="Below 70%" />
                  <UtilizationLegend color="bg-amber-400" label="70 to 90%" />
                  <UtilizationLegend color="bg-green-500" label="Above 90%" />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Select value={selectedTeam} onValueChange={setSelectedTeam}>
                  <SelectTrigger className="h-9 w-36 text-sm">
                    <SelectValue placeholder="All teams" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All teams</SelectItem>
                    {teams.map((team) => (
                      <SelectItem key={team} value={team}>
                        {team}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={utilizationFilter}
                  onValueChange={(value) => setUtilizationFilter(value as UtilizationFilter)}
                >
                  <SelectTrigger className="h-9 w-40 text-sm">
                    <SelectValue placeholder="All utilization" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All utilization</SelectItem>
                    <SelectItem value="below">Below 70%</SelectItem>
                    <SelectItem value="within">70 to 90%</SelectItem>
                    <SelectItem value="above">Above 90%</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Member</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Utilization</TableHead>
                    <TableHead className="text-right">Leave</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody key={`${selectedProject.name}-${range}-${selectedTeam}-${utilizationFilter}`}>
                  {filteredMembers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                        No members match these filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredMembers.map((member) => {
                      const utilization = utilizationFor(member);
                      return (
                        <TableRow key={member.memberKey}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-9 w-9">
                                <AvatarFallback className="bg-muted text-xs font-semibold">
                                  {initialsFor(member.fullName)}
                                </AvatarFallback>
                              </Avatar>
                              <div>
                                <p className="font-medium text-foreground">{member.fullName}</p>
                                <p className="text-xs text-muted-foreground">{member.roleName}</p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{member.teamName || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {member.loggedHours}h / {member.expectedHours}h
                          </TableCell>
                          <TableCell>
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${utilizationClass(
                                utilization
                              )}`}
                            >
                              {utilization}%
                            </span>
                          </TableCell>
                          <TableCell className="text-right text-muted-foreground">
                            {member.leaveDays}d
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Showing {filteredMembers.length} of {projectMembers.length} members in {selectedProject.name}
            </p>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={exportOpen}
        onOpenChange={(open) => {
          if (!exporting) setExportOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Export data</DialogTitle>
            <DialogDescription>Choose which assets to include in the report.</DialogDescription>
          </DialogHeader>

          {exportOptions.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No assets are available to export.</p>
          ) : (
            <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
              <section>
                <p className="mb-2 text-sm font-medium">Assets</p>
                <div className="mb-3 flex flex-wrap gap-2">
                  {(["all", "multiple", "single"] as const).map((mode) => (
                    <Button
                      key={mode}
                      type="button"
                      variant={selectionMode === mode ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleSelectionModeChange(mode)}
                    >
                      {mode === "all" ? "All assets" : mode === "multiple" ? "Multiple" : "Single"}
                    </Button>
                  ))}
                </div>

                <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                  {exportOptions.map((asset) => {
                    const checked = selectedExportAssets.some(
                      (selected) => selected.assetName === asset.assetName
                    );

                    return (
                      <label
                        key={asset.assetName}
                        className="flex cursor-pointer items-center gap-3 rounded-md p-2 hover:bg-muted"
                      >
                        {selectionMode === "single" ? (
                          <input
                            type="radio"
                            name="export-asset"
                            checked={checked}
                            onChange={() => {
                              setExportError(null);
                              setSelectedAssetNames([asset.assetName]);
                            }}
                          />
                        ) : (
                          <Checkbox
                            checked={checked}
                            disabled={selectionMode === "all"}
                            onCheckedChange={(value) => toggleAssetSelection(asset.assetName, value === true)}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{asset.assetName}</span>
                          <span className="block text-xs text-muted-foreground">
                            {asset.assetFunction ?? "No function"} · {asset.memberCount}{" "}
                            {asset.memberCount === 1 ? "member" : "members"}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>

              <section>
                <p className="mb-2 text-sm font-medium">Period</p>
                <div className="flex gap-2">
                  {(["week", "month"] as const).map((period) => (
                    <Button
                      key={period}
                      type="button"
                      variant={exportPeriod === period ? "default" : "outline"}
                      size="sm"
                      onClick={() => setExportPeriod(period)}
                    >
                      This {period}
                    </Button>
                  ))}
                </div>
              </section>

              <section>
                <p className="mb-2 text-sm font-medium">Excel layout</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={excelLayout === "combined" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setExcelLayout("combined")}
                  >
                    Single combined sheet
                  </Button>
                  <Button
                    type="button"
                    variant={excelLayout === "perAsset" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setExcelLayout("perAsset")}
                  >
                    Separate file per asset
                  </Button>
                </div>
              </section>

              <p className="text-sm text-muted-foreground">
                {selectedExportAssets.length} {assetLabel} · {selectedMemberCount} {memberLabel} · this{" "}
                {exportPeriod}
              </p>

              <section>
                <label htmlFor="export-filename" className="mb-2 block text-sm font-medium">
                  File name
                </label>
                <Input
                  id="export-filename"
                  value={exportFilename}
                  onChange={(event) => {
                    setFilenameEdited(true);
                    setExportFilename(event.target.value);
                  }}
                />
              </section>

              {exportError && <p className="text-sm text-destructive">{exportError}</p>}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={exporting}
              onClick={() => setExportOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || selectedExportAssets.length === 0}
            >
              {exporting ? "Exporting..." : "Export"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const SummaryCard = ({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string | number;
  detail?: string;
  icon?: React.ReactNode;
}) => (
  <Card>
    <CardContent className="p-5">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-sm">{label}</span>
        {icon}
      </div>
      <p className="mt-2 text-2xl font-bold text-foreground">{value}</p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </CardContent>
  </Card>
);

const UtilizationLegend = ({ color, label }: { color: string; label: string }) => (
  <span className="flex items-center gap-1.5">
    <span className={`h-2 w-2 rounded-full ${color}`} />
    {label}
  </span>
);

export default DeliveryManagerView;