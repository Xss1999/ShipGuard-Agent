"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 所有仪表盘导航链接，修改一处即全局生效 */
const NAV_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard/rules", label: "Rules" },
  { href: "/dashboard/memories", label: "Memory" },
  { href: "/dashboard/analytics", label: "Analytics" },
  { href: "/dashboard/reports", label: "Reports" },
  { href: "/dashboard/members", label: "Members" },
  { href: "/dashboard/settings", label: "Settings" },
  { href: "/dashboard/audit-logs", label: "Audit Log" },
  { href: "/dashboard/agent-tasks", label: "Agent Tasks" },
  { href: "/dashboard/releases", label: "Releases" },
  { href: "/dashboard/intelligence", label: "Intelligence" },
  { href: "/dashboard/policies", label: "Policies" },
  { href: "/dashboard/enterprise", label: "Enterprise" },
  { href: "/dashboard/delivery-graph", label: "Delivery Graph" },
  { href: "/dashboard/auto-merge", label: "Auto Merge" },
  { href: "/dashboard/delivery-workflows", label: "Workflows" },
  { href: "/dashboard/autopilot", label: "Autopilot" },
] as const;

const navHref = (href: string) => href as any;

export function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Dashboard navigation" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
      {NAV_LINKS.map(({ href, label }) => {
        const isActive = pathname === href;
        return (
          <Link
            key={href}
            href={navHref(href)}
            className={`secondaryAction smallAction${isActive ? " active" : ""}`}
            aria-current={isActive ? "page" : undefined}
          >
            {label}
          </Link>
        );
      })}
      <form action="/auth/logout" method="post" style={{ display: "inline" }}>
        <button className="secondaryAction smallAction" type="submit">
          Sign out
        </button>
      </form>
    </nav>
  );
}

/** 供 server component 使用：返回纯 JSX 链接列表（无 active 高亮） */
export function DashboardNavStatic() {
  return (
    <nav aria-label="Dashboard navigation" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
      {NAV_LINKS.map(({ href, label }) => (
        <Link key={href} href={navHref(href)} className="secondaryAction smallAction">
          {label}
        </Link>
      ))}
      <form action="/auth/logout" method="post" style={{ display: "inline" }}>
        <button className="secondaryAction smallAction" type="submit">
          Sign out
        </button>
      </form>
    </nav>
  );
}
