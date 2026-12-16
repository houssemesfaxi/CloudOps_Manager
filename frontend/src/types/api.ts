/**
 * Types of the API responses (see Swagger: http://localhost:3001/api/docs).
 * Dates arrive as ISO strings in JSON.
 */

// --- Shared ---

/** Every list endpoint answers { data, meta } (docs/03, section 4). */
export interface Paginated<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

/** Every error: { statusCode, message, error, timestamp, path }. */
export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: string;
  path: string;
}

export type SortOrder = "asc" | "desc";

// --- Users and projects (member A) ---

export type Role = "ADMIN" | "DEVOPS" | "VIEWER";
export type EnvironmentType = "DEV" | "STAGING" | "PROD";

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ProjectStatus = "ACTIVE" | "ARCHIVED";
export type ProjectRole = "OWNER" | "MEMBER";

/** Short form of a user (project teams, GET /users/directory). */
export interface UserSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
}

/** One row of GET /projects. */
export interface ProjectListItem {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  createdBy: UserSummary;
  _count: { members: number; environments: number };
}

export interface ProjectMember {
  id: string;
  projectRole: ProjectRole;
  joinedAt: string;
  user: UserSummary;
}

export interface Environment {
  id: string;
  projectId: string;
  type: EnvironmentType;
  name: string;
  createdAt: string;
  updatedAt: string;
  _count: { servers: number; applications: number };
}

/** GET /projects/:id: the project with its team and environments. */
export interface ProjectDetail extends Omit<ProjectListItem, "_count"> {
  members: ProjectMember[];
  environments: Environment[];
}

/** Environment as embedded in a server or an application. */
export interface EnvironmentRef {
  id: string;
  name: string;
  type: EnvironmentType;
  project: { id: string; name: string };
}

// --- Servers, applications, monitoring (member B) ---

export type ServerStatus = "ACTIVE" | "STOPPED" | "MAINTENANCE" | "OFFLINE";
export type ApplicationStatus = "RUNNING" | "STOPPED" | "FAILED";

export interface Server {
  id: string;
  environmentId: string;
  name: string;
  provider: string;
  region: string;
  cpuCores: number;
  ramGb: number;
  storageGb: number;
  ipAddress: string | null;
  status: ServerStatus;
  createdAt: string;
  updatedAt: string;
  environment: EnvironmentRef;
  _count: { applications: number };
}

export interface Application {
  id: string;
  serverId: string;
  environmentId: string;
  name: string;
  version: string;
  status: ApplicationStatus;
  createdAt: string;
  updatedAt: string;
  server: { id: string; name: string; status: ServerStatus };
  environment: EnvironmentRef;
}

export interface MetricPoint {
  cpuUsage: number;
  ramUsage: number;
  isUp: boolean;
  recordedAt: string;
}

export interface MetricsHistory {
  serverId: string;
  from: string;
  to: string;
  data: MetricPoint[];
}

export interface Uptime {
  serverId: string;
  from: string;
  to: string;
  totalMeasures: number;
  upMeasures: number;
  uptimePercent: number | null;
}

// --- Alerts (member B, step 16) ---

export type AlertSeverity = "INFO" | "WARNING" | "CRITICAL";
export type AlertStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type MetricType = "CPU" | "RAM";
/** GT: above the threshold, LT: below it. */
export type AlertOperator = "GT" | "LT";

/** Server as embedded in a rule or an alert. */
export interface ServerRef {
  id: string;
  name: string;
  status: ServerStatus;
  environment: EnvironmentRef;
}

/** GET /alert-rules. serverId null = global rule (every server). */
export interface AlertRule {
  id: string;
  serverId: string | null;
  metric: MetricType;
  operator: AlertOperator;
  threshold: number;
  severity: AlertSeverity;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  server: ServerRef | null;
  _count: { alerts: number };
}

/** GET /alerts. rule is null once the rule is deleted (the alert stays). */
export interface Alert {
  id: string;
  ruleId: string | null;
  serverId: string;
  severity: AlertSeverity;
  status: AlertStatus;
  triggeredValue: number;
  message: string;
  acknowledgedById: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
  server: ServerRef;
  rule: Pick<
    AlertRule,
    "id" | "metric" | "operator" | "threshold" | "isActive"
  > | null;
  acknowledgedBy: Pick<User, "id" | "firstName" | "lastName" | "email"> | null;
}

/** POST /alerts/evaluate */
export interface EvaluationResult {
  checked: number;
  opened: number;
  resolved: number;
}

// --- Dashboard (API: member A, step 18) ---

/** { total: 3, byStatus: { ACTIVE: 2, ARCHIVED: 1 } } */
export interface Counter<K extends string> {
  total: number;
  byStatus: Record<K, number>;
}

/** GET /dashboard/summary?projectId=&environmentId= */
export interface DashboardSummary {
  projects: Counter<ProjectStatus>;
  servers: Counter<ServerStatus>;
  applications: Counter<ApplicationStatus>;
  alerts: Counter<AlertStatus> & {
    /** Not resolved yet (OPEN + ACKNOWLEDGED), by severity. */
    activeBySeverity: Record<AlertSeverity, number>;
  };
  /** The 5 most recent alerts not resolved yet. */
  recentAlerts: {
    id: string;
    severity: AlertSeverity;
    status: AlertStatus;
    message: string;
    triggeredValue: number;
    createdAt: string;
    server: { id: string; name: string };
  }[];
}

/** GET /dashboard/charts?projectId=&environmentId=&from=&to= */
export interface DashboardCharts {
  from: string;
  to: string;
  bucketSeconds: number;
  /** Average CPU/RAM of the servers that were up, per time slot. */
  usage: { time: string; avgCpu: number; avgRam: number; measures: number }[];
  /** Alerts raised during the period. */
  alertsBySeverity: Record<AlertSeverity, number>;
  serversByProvider: { provider: string; count: number }[];
}
