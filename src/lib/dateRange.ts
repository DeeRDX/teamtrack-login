export type DateRangeType = "week" | "month";

export const formatDateLocal = (date: Date) => {
const y = date.getFullYear();
const m = String(date.getMonth() + 1).padStart(2, "0");
const d = String(date.getDate()).padStart(2, "0");
return `${y}-${m}-${d}`;
};

export const getDateRangeBounds = (range: DateRangeType) => {
const now = new Date();
if (range === "week") {
const day = now.getDay(); // 0 = Sun
const diffToMonday = day === 0 ? -6 : 1 - day;
const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
return {
startDate: formatDateLocal(start),
endDate: formatDateLocal(end),
expectedHoursPerMember: 42.5,
};
}

const start = new Date(now.getFullYear(), now.getMonth(), 1);
const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
return {
startDate: formatDateLocal(start),
endDate: formatDateLocal(end),
expectedHoursPerMember: 170,
};
};