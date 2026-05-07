# Pilot PR Validation

## Target PR Mix

| Type | Purpose | Status |
|---|---|---|
| Low-risk | Confirm safe report path and Check success/neutral behavior | Passed |
| Missing tests | Confirm missing test suggestions are useful | Passed |
| Template rule | Confirm deterministic high-risk rule finding | Passed |

## PR Records

| PR | Type | Source | Job id | Report id | Recommendation | Check id | Human rating | Notes |
|---|---|---|---|---|---|---|---|---|
| `#3` | Low-risk | Real webhook `fec9c810-49ae-11f1-921b-0288cd9e8722` | `job_pr_repo_1227855897_3_1ddc912808a8f3a05835ee1fd1f6826b72332a92` | `report_5f6817c87466716f98d48c92` | `safe_to_merge` | `74730531923` | Pending reviewer | Docs-only PR, no findings |
| `#4` | Missing tests | Real webhook `ffab7580-49ae-11f1-9561-b3d09a1f8916` | `job_pr_repo_1227855897_4_90c34cfc67ee364ebf082b1514f2c6a27591406f` | `report_4827c0216150404d294a7cbf` | `safe_to_merge` | `74730540908` | Pending reviewer | Missing test suggestion and medium finding recorded |
| `#2` | Template rule | Real webhook `f0df9e00-49ae-11f1-8ce7-d3778276bd7f` | `job_pr_repo_1227855897_2_b8e18f51a4898f792b88736b35951b9468721a8f` | `report_c1d955d962502204dd7dbea2` | `needs_fix` | `74730516888` | Pending reviewer | `migration_rollback_required` matched twice |

## Manual Rerun

| PR | Job id | Report id | Check id | Result |
|---|---|---|---|---|
| `#3` | `job_pr_repo_1227855897_3_1ddc912808a8f3a05835ee1fd1f6826b72332a92_manual_0aa073b8_90cd_44d8_8ca1_35b9027792e5` | `report_f35942983686c4bba9cab147` | `74730726793` | `succeeded`, `safe_to_merge`, Check `success` |

## Acceptance Checks

| Check | Expected | Actual |
|---|---|---|
| Real webhook creates job | `analysis_jobs.status` eventually `succeeded` | Passed for PR `#2`, `#3`, `#4` |
| Report Detail opens after OAuth | current Web tunnel report page | Passed; `report_c1d955d962502204dd7dbea2` rendered as `Signed in as Xss1999` |
| GitHub Check details URL | current Web tunnel report URL | Passed; latest checks use `https://cigarettes-proudly-forth-phoenix.trycloudflare.com/reports/...` |
| Manual rerun | creates new job/report/check | Passed on PR `#3` |
| Stale head safety | old head does not overwrite latest report | Passed on PR `#2`; latest report points to head `b8e18f51a4898f792b88736b35951b9468721a8f` |
