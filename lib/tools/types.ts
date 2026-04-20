export type ToolStatus = "ready" | "planned";

export type ToolDefinition = {
  slug: string;
  shortLabel: string;
  title: string;
  summary: string;
  description: string;
  href: string;
  status: ToolStatus;
};
