"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { format, isValid, parseISO, subDays, subMonths, subYears } from "date-fns";
import type { DateRange } from "react-day-picker";
import {
  Users,
  CreditCard,
  Inbox,
  BookOpen,
  Boxes,
  FileText,
  HelpCircle,
  ShieldAlert,
  GraduationCap,
  ArrowUpRight,
  RefreshCw,
  TrendingUp,
  Calendar as CalendarIcon,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";

import {
  useAdminDashboard,
  type DashboardFilterParams,
} from "@/hooks/queries/use-admin-dashboard";
import { formatINR, formatSafeDate } from "@/lib/utils";
import { StatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

// Types
type TimePreset = "30d" | "6m" | "1y" | "custom";

// Chart configurations
const paymentChartConfig = {
  revenue: { label: "Revenue", color: "var(--color-primary)" },
} satisfies ChartConfig;

const userChartConfig = {
  newUsers: { label: "New Registrations", color: "var(--color-primary)" },
} satisfies ChartConfig;

// Time presets constants
const TIME_PRESET_OPTIONS: { key: TimePreset; label: string }[] = [
  { key: "30d", label: "30 Days" },
  { key: "6m", label: "6 Months" },
  { key: "1y", label: "1 Year" },
];

// Quick actions list
const quickActions = [
  {
    title: "Courses & Videos",
    desc: "Manage LMS & uploads",
    href: "/admin/courses",
    icon: GraduationCap,
    accentClass: "bg-primary/10 text-primary",
  },
  {
    title: "Security Alerts",
    desc: "DRM & session strikes",
    href: "/admin/security",
    icon: ShieldAlert,
    accentClass: "bg-destructive/10 text-destructive",
  },
  {
    title: "Manage Pricing",
    desc: "Services & plans",
    href: "/admin/catalog",
    icon: Boxes,
    accentClass: "bg-primary/10 text-primary",
  },
];

// Helper: Format date range for button trigger
function formatRangeLabel(range?: DateRange): string {
  if (!range?.from) return "Custom";
  if (!range.to) return format(range.from, "LLL dd");
  return `${format(range.from, "LLL dd")} - ${format(range.to, "LLL dd")}`;
}

// Helper: Convert UI preset / custom range into backend YYYY-MM-DD params
function getPresetFilterParams(
  preset: TimePreset,
  customRange?: DateRange
): DashboardFilterParams {
  const today = new Date();
  if (preset === "custom") {
    if (!customRange?.from || !customRange?.to) return {};
    return {
      from: format(customRange.from, "yyyy-MM-dd"),
      to: format(customRange.to, "yyyy-MM-dd"),
    };
  }
  const start =
    preset === "30d"
      ? subDays(today, 29)
      : preset === "1y"
        ? subYears(today, 1)
        : subMonths(today, 6);
  return {
    from: format(start, "yyyy-MM-dd"),
    to: format(today, "yyyy-MM-dd"),
  };
}

// Helper: Format backend bucket key ("YYYY-MM" or "YYYY-MM-DD") for chart axes & tooltips
function formatBucketLabel(value: string, bucket?: "day" | "month"): string {
  if (!value) return "";
  const isDay = bucket === "day" || value.length === 10;
  const parsed = parseISO(isDay ? value : `${value}-01`);
  if (!isValid(parsed)) return value;
  return format(parsed, isDay ? "dd MMM" : "MMM yy");
}

function ChartEmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-[260px] w-full items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

// Reusable hook: Keeps active preset, applied custom range, and query params strictly in sync
function useChartTimeFilter(initialPreset: TimePreset = "6m") {
  const [preset, setPreset] = useState<TimePreset>(initialPreset);
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const [appliedFilter, setAppliedFilter] = useState<DashboardFilterParams>(() =>
    getPresetFilterParams(initialPreset)
  );

  const onPresetChange = (next: Exclude<TimePreset, "custom">) => {
    setPreset(next);
    setCustomRange(undefined);
    setAppliedFilter(getPresetFilterParams(next));
  };

  const onApplyCustomRange = (range: DateRange) => {
    if (!range.from || !range.to) return;
    setPreset("custom");
    setCustomRange(range);
    setAppliedFilter(getPresetFilterParams("custom", range));
  };

  return {
    preset,
    customRange,
    appliedFilter,
    onPresetChange,
    onApplyCustomRange,
  };
}

// Senior DRY Component: Reusable Time Range Filter (exact segmented pill UI)
interface TimeRangeFilterProps {
  preset: TimePreset;
  onPresetChange: (p: Exclude<TimePreset, "custom">) => void;
  customRange?: DateRange;
  onApplyCustomRange: (r: DateRange) => void;
}

function TimeRangeFilter({
  preset,
  onPresetChange,
  customRange,
  onApplyCustomRange,
}: TimeRangeFilterProps) {
  const [open, setOpen] = useState(false);
  const [draftRange, setDraftRange] = useState<DateRange | undefined>();

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    // Seed draft when opening; discard incomplete picks when closing
    setDraftRange(nextOpen ? customRange : undefined);
  };

  const awaitingEndDate = Boolean(draftRange?.from && !draftRange?.to);

  return (
    <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto">
      <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
        {TIME_PRESET_OPTIONS.map((opt) => (
          <Button
            key={opt.key}
            variant={preset === opt.key ? "default" : "ghost"}
            size="sm"
            className="h-7 px-2.5 text-xs rounded-md"
            onClick={() => onPresetChange(opt.key as Exclude<TimePreset, "custom">)}
          >
            {opt.label}
          </Button>
        ))}
      </div>

      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger
          render={
            <Button
              variant={preset === "custom" ? "default" : "outline"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              {formatRangeLabel(customRange)}
            </Button>
          }
        />
        <PopoverContent className="w-auto p-0" align="end">
          <Calendar
            mode="range"
            defaultMonth={draftRange?.from ?? customRange?.from}
            selected={draftRange}
            disabled={{ after: new Date() }}
            onSelect={(range) => {
              setDraftRange(range);
              if (range?.from && range?.to) {
                onApplyCustomRange(range);
              }
            }}
            numberOfMonths={1}
          />
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            {awaitingEndDate
              ? "Select an end date to apply range."
              : "Pick start and end date (max 2 years)."}
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default function AdminDashboardPage() {
  // Independent per-chart filters; identical initial "6m" keys share 1 network call via TanStack Query
  const paymentFilter = useChartTimeFilter("6m");
  const userFilter = useChartTimeFilter("6m");

  const revenueQuery = useAdminDashboard(paymentFilter.appliedFilter);
  const userQuery = useAdminDashboard(userFilter.appliedFilter);

  const data = revenueQuery.data;
  const isLoading = revenueQuery.isLoading;
  const error = revenueQuery.error;
  const isFetching = revenueQuery.isFetching || userQuery.isFetching;

  const handleRefresh = () => {
    void revenueQuery.refetch();
    // Avoid double-fetching when both charts are on the exact same filter range
    if (
      userFilter.appliedFilter.from !== paymentFilter.appliedFilter.from ||
      userFilter.appliedFilter.to !== paymentFilter.appliedFilter.to
    ) {
      void userQuery.refetch();
    }
  };

  const stats = useMemo(() => data?.stats || {}, [data?.stats]);
  const revenueBucket = revenueQuery.data?.stats?.range?.bucket;
  const userBucket = userQuery.data?.stats?.range?.bucket;

  // Memoized real revenue dataset from backend aggregation
  const activeRevenueData = useMemo(
    () =>
      (revenueQuery.data?.stats?.revenueTrend ?? []).map((pt) => ({
        ...pt,
        label: formatBucketLabel(pt.month, revenueBucket),
      })),
    [revenueQuery.data?.stats?.revenueTrend, revenueBucket]
  );

  // Memoized real verified user growth dataset from backend aggregation
  const activeUserData = useMemo(
    () =>
      (userQuery.data?.stats?.userGrowth ?? []).map((pt) => ({
        ...pt,
        label: formatBucketLabel(pt.month, userBucket),
      })),
    [userQuery.data?.stats?.userGrowth, userBucket]
  );

  const recentTransactions = stats.recentTransactions ?? [];

  // Real DRM security shield summary (never fakes "0 Locks" when backend hasn't sent counts)
  const drmShield = useMemo(() => {
    const hasLocked = typeof stats.lockedUsers === "number";
    const hasPending = typeof stats.pendingIncidents === "number";
    if (!hasLocked && !hasPending) {
      return { label: "DRM Shield: —", dotClass: "bg-muted-foreground" };
    }
    const locks = stats.lockedUsers ?? 0;
    const pending = stats.pendingIncidents ?? 0;
    if (locks > 0 || pending > 0) {
      const parts: string[] = [];
      if (locks > 0) parts.push(`${locks} Lock${locks === 1 ? "" : "s"}`);
      if (pending > 0) parts.push(`${pending} Review`);
      return {
        label: `DRM Shield: ${parts.join(" · ")}`,
        dotClass: locks > 0 ? "bg-destructive" : "bg-amber-500",
      };
    }
    return { label: "DRM Shield: Active (0 Locks)", dotClass: "bg-emerald-500" };
  }, [stats.lockedUsers, stats.pendingIncidents]);

  // Primary business metrics (honest live counts — no fabricated trend percentages)
  const primaryCards = useMemo(
    () => [
      { title: "Registered Users", value: stats.users ?? 0, icon: Users, desc: "Customers & Admins", href: "/admin/users" },
      { title: "Total Payments", value: stats.payments ?? 0, icon: CreditCard, desc: "Razorpay transactions", href: "/admin/payments" },
      { title: "Demo Leads", value: stats.leads ?? 0, icon: Inbox, desc: "Website inquiries", href: "/admin/leads" },
      { title: "GeM Books", value: stats.books ?? 0, icon: BookOpen, desc: "Published guides", href: "/admin/books" },
    ],
    [stats.users, stats.payments, stats.leads, stats.books]
  );

  // Secondary content metrics
  const secondaryCards = useMemo(
    () => [
      { title: "Services", value: stats.services ?? 0, icon: Boxes, href: "/admin/catalog" },
      { title: "Pricing Plans", value: stats.plans ?? 0, icon: CreditCard, href: "/admin/catalog" },
      { title: "CMS Pages", value: stats.pages ?? 0, icon: FileText, href: "/admin/pages" },
      { title: "FAQs", value: stats.faqs ?? 0, icon: HelpCircle, href: "/admin/faqs" },
    ],
    [stats.services, stats.plans, stats.pages, stats.faqs]
  );

  return (
    <div className="space-y-6">
      {/* Top Banner with DRM Shield Pill */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Admin Overview</h1>
          <p className="text-muted-foreground text-sm">
            Control room & real-time platform metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Link href="/admin/security">
            <Badge
              variant="outline"
              className="gap-1.5 px-2.5 py-1 text-xs border-border bg-transparent text-foreground/80 font-normal hover:bg-muted/50 transition-colors cursor-pointer"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${drmShield.dotClass}`} />
              {drmShield.label}
            </Badge>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Error Banner with Interactive Retry */}
      {error && (
        <Card className="border-destructive/30 bg-destructive/5 text-destructive p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">
                Could not fetch dashboard metrics
              </p>
              <p className="text-xs text-muted-foreground">
                {error instanceof Error ? error.message : "Please ensure the backend service is running."}
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isFetching}
            className="h-8 text-xs gap-1.5 border-destructive/30 hover:bg-destructive/10 shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Retry Connection
          </Button>
        </Card>
      )}

      {/* Primary Metrics (Top 4 Cards with Trend Indicators) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-xl" />
            ))
          : primaryCards.map((item) => (
              <Card key={item.title} className="hover:border-primary/40 transition-colors">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {item.title}
                  </CardTitle>
                  <item.icon className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{item.value}</div>
                  <div className="flex items-center justify-between mt-2">
                    <p className="text-xs text-muted-foreground">{item.desc}</p>
                    <Link
                      href={item.href}
                      className="text-xs font-medium text-primary hover:underline inline-flex items-center"
                    >
                      View <ArrowUpRight className="h-3 w-3 ml-0.5" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
      </div>

      {/* Secondary Content Counters */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))
          : secondaryCards.map((item) => (
              <Link key={item.title} href={item.href}>
                <Card className="hover:bg-muted/40 transition-colors cursor-pointer p-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <item.icon className="h-4 w-4 text-muted-foreground" />
                      <span className="text-xs sm:text-sm font-medium">{item.title}</span>
                    </div>
                    <span className="text-base sm:text-lg font-bold">{item.value}</span>
                  </div>
                </Card>
              </Link>
            ))}
      </div>

      {/* Graph 1: Revenue & Payments Trajectory */}
      <Card className="w-full">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3 gap-3">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Revenue & Payments Trajectory
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              {revenueBucket === "day" ? "Daily" : "Monthly"} paid collection from Razorpay transactions and plan subscriptions
            </p>
          </div>
          <TimeRangeFilter
            preset={paymentFilter.preset}
            onPresetChange={paymentFilter.onPresetChange}
            customRange={paymentFilter.customRange}
            onApplyCustomRange={paymentFilter.onApplyCustomRange}
          />
        </CardHeader>
        <CardContent
          className={`px-2 sm:px-6 transition-opacity ${revenueQuery.isFetching && !revenueQuery.isLoading ? "opacity-60" : ""}`}
        >
          {revenueQuery.isLoading ? (
            <Skeleton className="h-[260px] w-full rounded-lg" />
          ) : revenueQuery.error ? (
            <ChartEmptyState
              message={
                revenueQuery.error instanceof Error
                  ? revenueQuery.error.message
                  : "Could not load revenue data for this range."
              }
            />
          ) : activeRevenueData.length === 0 ? (
            <ChartEmptyState message="No paid transactions in this date range." />
          ) : (
            <ChartContainer
              config={paymentChartConfig}
              className="aspect-auto h-[260px] w-full"
            >
              <AreaChart
                data={activeRevenueData}
                margin={{ left: 12, right: 12, top: 12, bottom: 12 }}
              >
                <defs>
                  <linearGradient id="fillRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  tickFormatter={(val) => `₹${Number(val).toLocaleString("en-IN")}`}
                />
                <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="line" />} />
                <Area
                  dataKey="revenue"
                  type="natural"
                  fill="url(#fillRevenue)"
                  stroke="var(--color-primary)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      {/* Graph 2: User Signups & Growth */}
      <Card className="w-full">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3 gap-3">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              Student & User Growth
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              {userBucket === "day" ? "Daily" : "Monthly"} verified student registrations & portal accounts
            </p>
          </div>
          <TimeRangeFilter
            preset={userFilter.preset}
            onPresetChange={userFilter.onPresetChange}
            customRange={userFilter.customRange}
            onApplyCustomRange={userFilter.onApplyCustomRange}
          />
        </CardHeader>
        <CardContent
          className={`px-2 sm:px-6 transition-opacity ${userQuery.isFetching && !userQuery.isLoading ? "opacity-60" : ""}`}
        >
          {userQuery.isLoading ? (
            <Skeleton className="h-[260px] w-full rounded-lg" />
          ) : userQuery.error ? (
            <ChartEmptyState
              message={
                userQuery.error instanceof Error
                  ? userQuery.error.message
                  : "Could not load user growth data for this range."
              }
            />
          ) : activeUserData.length === 0 ? (
            <ChartEmptyState message="No verified user signups in this date range." />
          ) : (
            <ChartContainer
              config={userChartConfig}
              className="aspect-auto h-[260px] w-full"
            >
              <BarChart
                data={activeUserData}
                margin={{ left: 12, right: 12, top: 12, bottom: 12 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} />
                <ChartTooltip
                  cursor={{ fill: "var(--color-muted)", opacity: 0.25 }}
                  content={<ChartTooltipContent indicator="dashed" />}
                />
                <Bar
                  dataKey="newUsers"
                  fill="var(--color-primary)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      {/* Bottom Section: Recent Transactions + Quick Actions */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent Transactions Table */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base font-semibold">Recent Transactions</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Latest Razorpay checkouts & student enrollments
              </p>
            </div>
            <Link
              href="/admin/payments"
              className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
            >
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Plan / Course</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={5}>
                        <Skeleton className="h-6 w-full rounded" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : recentTransactions.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="h-24 text-center text-xs text-muted-foreground"
                    >
                      No recent transactions found.
                    </TableCell>
                  </TableRow>
                ) : (
                  recentTransactions.map((tx) => (
                    <TableRow key={tx._id}>
                      <TableCell className="font-medium text-xs">
                        {tx.user?.name || tx.name || "Unknown Student"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {tx.plan?.name || "—"}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">
                        {formatINR(tx.amount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={tx.status} />
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {formatSafeDate(tx.createdAt, "dd MMM, HH:mm")}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Quick Actions (Data-driven DRY structure) */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Quick Actions</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">Frequent administrative tasks</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {quickActions.map((action) => (
              <Link key={action.title} href={action.href} className="block">
                <div className="flex items-center gap-3 p-2.5 rounded-lg border hover:bg-muted/50 transition-colors cursor-pointer">
                  <div className={`p-2 rounded-lg ${action.accentClass}`}>
                    <action.icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-medium text-sm">{action.title}</div>
                    <div className="text-xs text-muted-foreground">{action.desc}</div>
                  </div>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
