import axiosInstance from "./axios";

export interface TaskPayload {
  mainId: string;
  taskRefId: string;
  taskDescription: string;
  inProduction: boolean;
  complexity: string;
  classification: string;
  logDate: string;
  planStartDate: string;
  planEndDate: string;
  actualStartDate: string;
  actualEndDate: string;
  plannedHours: number;
  hoursLogged: number;
  devResponsibility?: string | null;
  dd: number;
  th: number;
}

export interface EmployeeSummaryDto {
  userId: number;
  enumber: string;
  fullName: string;
  email: string;
  roleId: number;
  roleName?: string;
  teamName?: string | null;
  dailyHours?: number | null;
}

export interface TaskRangeItemDto {
  taskId: number;
  userId: number;
  userName: string;
  enumber: string;
  assetId: number;
  assetName: string;
  actualStartDate: string | null;
  actualEndDate: string | null;
  logDate: string | null;
  hoursLogged: number;
  plannedHours: number;
}

export interface TaskResponse extends TaskPayload {
  id: string;
}

export interface DmAssetsEmployeesResponseDto {
  deliveryManagerId: number;
  assetEmployee: Record<string, EmployeeSummaryDto[]>;
}

export const createTask = async (payload: TaskPayload): Promise<TaskResponse> => {
  const response = await axiosInstance.post<TaskResponse>("/tasks", payload);
  return response.data;
};

export const updateTaskApi = async (
  id: string,
  payload: TaskPayload
): Promise<TaskResponse> => {
  const response = await axiosInstance.put<TaskResponse>(`/tasks/${id}`, payload);
  return response.data;
};

export const getDmAssetsEmployeesApi = async (
  dmUserId: number
): Promise<DmAssetsEmployeesResponseDto> => {
  const { data } = await axiosInstance.get<DmAssetsEmployeesResponseDto>(
    `/users/dm-assests-employees/${dmUserId}`
  );
  return data;
};
export const getTasksByDateRangeApi = async (params: {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  assetId?: number;
}): Promise<TaskRangeItemDto[]> => {
  // Match this path to the exact [HttpGet("...")] route on TasksController
  const { data } = await axiosInstance.get<TaskRangeItemDto[]>(
    `/tasks/task-by-data-range`,
    { params }
  );
  return data;
};

export const downloadTasksByDateRangeExcelApi = async (params: {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  assetId?: number;
}): Promise<Blob> => {
  const response = await axiosInstance.get<Blob>(
    `/tasks/downlaod-task-by-asset-range`,
    {
      params,
      responseType: "blob",
    }
  );
  return response.data;
};