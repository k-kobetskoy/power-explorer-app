# Dataverse test schema

Test tables for manual testing of Power Explorer: relationships of every kind and columns of every common type.

## Setup

Requires PowerShell 7, the `Az.Accounts` module and a customizer role in a non-production environment with English as the base language.

```powershell
Connect-AzAccount
./New-TestSchema.ps1 -EnvironmentUrl https://<org>.crm4.dynamics.com          # create
./New-TestSchema.ps1 -EnvironmentUrl https://<org>.crm4.dynamics.com -Remove  # delete everything
```

A second run skips what already exists. To seed the rows again, run with `-Remove` first.

## What is created

| Table | Rows | Purpose |
|---|---|---|
| `pet_project` | 5 | Columns of every type. Lookups to `pet_category`, `systemuser` and a customer (account or contact). |
| `pet_task` | 7 | Two lookups to `pet_project`, a lookup to itself, a multi-table lookup (project or category). |
| `pet_assignment` | 4 | Manual N:N between `pet_project` and `contact`. |
| `pet_tag` | 4 | Native N:N with `pet_project` through `pet_project_tag`. |
| `pet_category` | 3 | Organization-owned, no owner column. |

## Relationships

Build each query in the tree, run it and compare the row count.

| # | Case | Query | Rows (inner / outer) |
|---|---|---|---|
| 1 | N:1 | `pet_task` -> `pet_project` on `pet_projectid` | 6 / 7 |
| 2 | 1:N | `pet_project` -> `pet_task` on `pet_projectid` | 6 / 8 |
| 3 | Second lookup to the same table | `pet_task` -> `pet_project` on `pet_blockedbyprojectid` | 1 / 7 |
| 4 | Self-reference | `pet_task` -> `pet_task` on `pet_parenttaskid` | 2 / 7 |
| 5 | Native N:N | `pet_project` -> `pet_project_tag` -> `pet_tag` | 4 / 6 |
| 6 | Manual N:N | `pet_project` -> `pet_assignment` -> `contact` | 3 / 6 |
| 7 | Customer lookup | `pet_project` -> `account`, then -> `contact`, on `pet_customerid` | 1 / 5 each |
| 8 | Multi-table lookup | `pet_task` -> `pet_project`, then -> `pet_category`, on `pet_relatedtoid` | 1 / 7 each |
| 9 | System table | `pet_project` -> `systemuser` on `pet_managerid` | 2 / 5 |

For each case check that:

- the link-entity form suggests the relationship and fills `from` and `to` correctly;
- columns of the linked table show up in the result table under the right alias;
- cases 1 and 3 in one query keep their columns apart (same table, two aliases);
- rows without a match show empty cells with an outer join ("Orphan task: no project", "Delta", "Epsilon").

Case 5 as FetchXML, in case the form does not suggest the intersect table:

```xml
<fetch>
  <entity name="pet_project">
    <attribute name="pet_name" />
    <link-entity name="pet_project_tag" from="pet_projectid" to="pet_projectid" intersect="true">
      <link-entity name="pet_tag" from="pet_tagid" to="pet_tagid" alias="tag">
        <attribute name="pet_name" />
      </link-entity>
    </link-entity>
  </entity>
</fetch>
```

## Column types

Query `pet_project` with all attributes and check how each value is shown.

| Type | Columns | Look at |
|---|---|---|
| String | `pet_email`, `pet_website`, `pet_phone`, `pet_ticker`, `pet_summary`, `pet_code` | Line break in `pet_summary`, auto-number in `pet_code`. |
| Memo | `pet_description`, `pet_richnotes` | 11 000 characters in "Гамма", HTML in `pet_richnotes`. |
| Integer | `pet_headcount`, `pet_durationminutes`, `pet_timezonecode`, `pet_languagecode` | `-2147483648` in "Beta". |
| BigInt | `pet_bignumber` | `9007199254740993` must not turn into `...992`. |
| Decimal, Double | `pet_score`, `pet_ratio` | `-99999.9999` and `0.00001` in "Beta". |
| Money | `pet_budget`, `pet_budget_base` | `0.01` in "Beta", `0` in "Epsilon" (zero is not empty). |
| Boolean | `pet_isbillable` | Labels "Billable" and "Not billable". |
| DateTime | `pet_startson`, `pet_duedate`, `pet_fixedmoment` | Three behaviours: user local, date only, time zone independent. Years 1900 and 2099 in "Beta". |
| Picklist | `pet_stage` (local), `pet_priority` (global) | Label, not the number. |
| Multi-select | `pet_channels` | Type is `Virtual`. Is it in the attribute list? |
| Image, File | `pet_logo`, `pet_contract` | Type is `Virtual`. Helper columns `pet_logoid`, `pet_logo_url`, `pet_logo_timestamp`. |
| State, Status | `statecode`, `statuscode` | Custom reason "On hold" in "Гамма", inactive "Epsilon". |
| Lookup, Customer, Owner | `pet_categoryid`, `pet_managerid`, `pet_customerid`, `ownerid` | Name of the target row. `pet_customerid` points to an account in "Alpha" and to a contact in "Beta". |

"Delta" has only a name. Dataverse fills `pet_code`, `pet_isbillable` ("Not billable", the default), the status and the owner. Every other cell must be empty, not `null`, `0` or `false`.

## Filters

| Condition | Expected rows in `pet_project` |
|---|---|
| `pet_stage` equals "In progress" | Alpha |
| `pet_priority` equals "Low" | Beta |
| `pet_isbillable` equals "Billable" | Alpha |
| `statuscode` equals "On hold" | Гамма |
| `statecode` equals "Inactive" | Epsilon |
| `pet_budget` is null | Гамма, Delta |
| `pet_duedate` on or before 1900-01-01 | Beta |
| `pet_name` equals `Beta <xml> & "quotes" 'apostrophe'` | Beta |
| `pet_name` begins with `Гамма` | Гамма |

The `pet_name` filters check that the app escapes special characters in the generated FetchXML.
