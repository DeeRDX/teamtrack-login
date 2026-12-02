import { useEffect, useState } from "react";
import axios from "axios";
import axiosInstance from "@/api/axios";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
 
interface RoleOption {
  roleId: number;
  roleName: string;
  hierarchyLevel: number;
  userCount: number;
}
 
interface AddRoleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}
 
const AddRoleDialog = ({ open, onOpenChange }: AddRoleDialogProps) => {
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [selectedExistingRole, setSelectedExistingRole] = useState("");
  const [roleName, setRoleName] = useState("");
  const [hierarchyLevel, setHierarchyLevel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
 
  useEffect(() => {
    if (!open) return;
 
    let cancelled = false;
    const fetchRoles = async () => {
      setRolesLoading(true);
      setError(null);
      try {
        const { data } = await axiosInstance.get<RoleOption[]>("/admin/roles");
        if (!cancelled) setRoles(data);
      } catch (requestError: unknown) {
        if (!cancelled) {
          setError(
            axios.isAxiosError<{ message?: string }>(requestError)
              ? requestError.response?.data?.message ?? "Could not load existing roles."
              : "Could not load existing roles.",
          );
        }
      } finally {
        if (!cancelled) setRolesLoading(false);
      }
    };
 
    void fetchRoles();
    return () => {
      cancelled = true;
    };
  }, [open]);
 
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedRoleName = roleName.trim();
    const parsedHierarchyLevel = Number(hierarchyLevel);
 
    if (!normalizedRoleName) {
      setError("Enter a role name.");
      return;
    }
 
    if (
      hierarchyLevel === "" ||
      !Number.isInteger(parsedHierarchyLevel) ||
      parsedHierarchyLevel < 0 ||
      parsedHierarchyLevel > 3
    ) {
      setError("Enter a whole-number hierarchy level from 0 to 3.");
      return;
    }
 
    setSubmitting(true);
    setError(null);
    try {
      const { data } = await axiosInstance.post<RoleOption>("/admin/roles", {
        roleName: normalizedRoleName,
        hierarchyLevel: parsedHierarchyLevel,
      });
      setRoles((currentRoles) =>
        [...currentRoles, data].sort((first, second) => first.hierarchyLevel - second.hierarchyLevel),
      );
      onOpenChange(false);
    } catch (requestError: unknown) {
      setError(
        axios.isAxiosError<{ message?: string }>(requestError)
          ? requestError.response?.data?.message ?? "Could not add the role."
          : "Could not add the role.",
      );
    } finally {
      setSubmitting(false);
    }
  };
 
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setError(null);
          setSelectedExistingRole("");
          setRoleName("");
          setHierarchyLevel("");
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add New Role</DialogTitle>
          <DialogDescription>Review existing roles, then enter the new role and its hierarchy level.</DialogDescription>
        </DialogHeader>
 
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label htmlFor="existing-role">Existing roles</Label>
            <Select
              value={selectedExistingRole}
              onValueChange={setSelectedExistingRole}
              disabled={rolesLoading || roles.length === 0}
            >
              <SelectTrigger id="existing-role">
                <SelectValue placeholder={rolesLoading ? "Loading roles..." : "Select an existing role"} />
              </SelectTrigger>
              <SelectContent>
                {roles.map((role) => (
                  <SelectItem key={role.roleId} value={String(role.roleId)}>
                    {role.roleName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!rolesLoading && roles.length === 0 && (
              <p className="text-sm text-muted-foreground">No existing roles found.</p>
            )}
          </div>
 
          <div className="space-y-2">
            <Label htmlFor="new-role-name">Add a new role</Label>
            <Input
              id="new-role-name"
              value={roleName}
              onChange={(event) => setRoleName(event.target.value)}
              placeholder="Enter new role"
              maxLength={100}
              autoComplete="off"
            />
          </div>
 
          <div className="space-y-2">
            <Label htmlFor="new-role-hierarchy">Hierarchy level</Label>
            <Input
              id="new-role-hierarchy"
              type="number"
              min={0}
              max={3}
              step={1}
              value={hierarchyLevel}
              onChange={(event) => setHierarchyLevel(event.target.value)}
              placeholder="Enter hierarchy level (0-3)"
            />
          </div>
 
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
 
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Adding..." : "Add New Role"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
 
export default AddRoleDialog;
 