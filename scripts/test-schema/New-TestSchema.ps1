#Requires -Version 7.0
#Requires -Modules Az.Accounts

<#
.SYNOPSIS
    Creates Dataverse test tables, relationships and rows for manual testing of Power Explorer.
.DESCRIPTION
    Everything is created in the PowerExplorerTest solution with the "pet" prefix.
    The script can be run again: it skips what already exists.
    Labels use language code 1033, so the environment base language must be English.
    If the token request fails, sign in to the right tenant first: Connect-AzAccount -Tenant <tenant>.
.EXAMPLE
    ./New-TestSchema.ps1 -EnvironmentUrl https://contoso-dev.crm4.dynamics.com
.EXAMPLE
    ./New-TestSchema.ps1 -EnvironmentUrl https://contoso-dev.crm4.dynamics.com -Remove
#>
param(
    [Parameter(Mandatory)][uri]$EnvironmentUrl,
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'

$SolutionName = 'PowerExplorerTest'
$PublisherName = 'powerexplorertest'
$PublisherPrefix = 'pet'
$OptionValuePrefix = 72700
$OptionValueBase = $OptionValuePrefix * 10000

$TestAccountName = 'PET Test Account'
$TestContactNames = 'PET Test Contact A', 'PET Test Contact B'
$OnePixelPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

$BaseUrl = $EnvironmentUrl.GetLeftPart([UriPartial]::Authority)
$ApiUrl = "$BaseUrl/api/data/v9.2"
$SolutionHeader = @{ 'MSCRM.SolutionUniqueName' = $SolutionName }
$NotRequired = @{ Value = 'None'; CanBeChanged = $true; ManagedPropertyLogicalName = 'canmodifyrequirementlevelsettings' }
$NoCascade = @{ Assign = 'NoCascade'; Delete = 'RemoveLink'; Merge = 'NoCascade'; Reparent = 'NoCascade'; Share = 'NoCascade'; Unshare = 'NoCascade' }
$AttributeTypes = @{
    String = 'String'; Memo = 'Memo'; Integer = 'Integer'; BigInt = 'BigInt'; Decimal = 'Decimal'; Double = 'Double'
    Money = 'Money'; Boolean = 'Boolean'; DateTime = 'DateTime'; Picklist = 'Picklist'; MultiSelectPicklist = 'Virtual'
}
$Failures = [System.Collections.Generic.List[string]]::new()
$Tables = @{}

function Invoke-Dv([string]$Method, [string]$Path, $Body, [hashtable]$Headers = @{}) {
    $token = (Get-AzAccessToken -ResourceUrl $BaseUrl).Token
    if ($token -is [securestring]) { $token = ConvertFrom-SecureString $token -AsPlainText }

    $request = @{
        Method  = $Method
        Uri     = "$ApiUrl/$Path"
        Headers = @{
            Authorization      = "Bearer $token"
            Accept             = 'application/json'
            'OData-MaxVersion' = '4.0'
            'OData-Version'    = '4.0'
        } + $Headers
    }
    if ($null -ne $Body) {
        $request.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 20))
        $request.ContentType = 'application/json; charset=utf-8'
    }
    Invoke-RestMethod @request
}

function Test-Dv([string]$Path) {
    try {
        Invoke-Dv GET $Path | Out-Null
        $true
    }
    catch {
        if ([int]$_.Exception.Response.StatusCode -ne 404) { throw }
        $false
    }
}

function Get-DvError($ErrorRecord) {
    try { $message = ($ErrorRecord.ErrorDetails.Message | ConvertFrom-Json).error.message } catch { $message = $null }
    $message ?? $ErrorRecord.Exception.Message
}

function New-Label([string]$Text) {
    @{
        '@odata.type'   = 'Microsoft.Dynamics.CRM.Label'
        LocalizedLabels = @(@{ '@odata.type' = 'Microsoft.Dynamics.CRM.LocalizedLabel'; Label = $Text; LanguageCode = 1033 })
    }
}

function New-Options([string[]]$Labels) {
    $value = $OptionValueBase
    foreach ($label in $Labels) { @{ Value = $value++; Label = New-Label $label } }
}

function New-LocalChoice([string[]]$Labels) {
    @{
        '@odata.type' = 'Microsoft.Dynamics.CRM.OptionSetMetadata'
        IsGlobal      = $false
        OptionSetType = 'Picklist'
        Options       = @(New-Options $Labels)
    }
}

function Add-Metadata([string]$Name, [string]$ExistsPath, [string]$Path, [hashtable]$Body) {
    if (Test-Dv $ExistsPath) {
        Write-Host "exists   $Name"
        return
    }
    try {
        Invoke-Dv POST $Path $Body $SolutionHeader | Out-Null
        Write-Host "created  $Name"
    }
    catch {
        $message = Get-DvError $_
        $Failures.Add("$Name : $message")
        Write-Warning "failed   $Name : $message"
    }
}

function Add-Table([string]$SchemaName, [string]$Label, [string]$PluralLabel, [string]$Ownership) {
    $logicalName = $SchemaName.ToLower()
    Add-Metadata "table $logicalName" "EntityDefinitions(LogicalName='$logicalName')?`$select=LogicalName" 'EntityDefinitions' @{
        '@odata.type'         = 'Microsoft.Dynamics.CRM.EntityMetadata'
        SchemaName            = $SchemaName
        DisplayName           = New-Label $Label
        DisplayCollectionName = New-Label $PluralLabel
        Description           = New-Label 'Power Explorer test table'
        OwnershipType         = $Ownership
        IsActivity            = $false
        HasActivities         = $false
        HasNotes              = $false
        Attributes            = @(@{
                '@odata.type'     = 'Microsoft.Dynamics.CRM.StringAttributeMetadata'
                AttributeType     = 'String'
                AttributeTypeName = @{ Value = 'StringType' }
                SchemaName        = 'pet_Name'
                DisplayName       = New-Label 'Name'
                IsPrimaryName     = $true
                RequiredLevel     = $NotRequired
                FormatName        = @{ Value = 'Text' }
                MaxLength         = 200
            })
    }
}

function Add-Column([string]$Table, [string]$Kind, [string]$SchemaName, [string]$Label, [hashtable]$Properties = @{}) {
    $logicalName = $SchemaName.ToLower()
    $body = @{
        '@odata.type'     = "Microsoft.Dynamics.CRM.${Kind}AttributeMetadata"
        AttributeTypeName = @{ Value = "${Kind}Type" }
        SchemaName        = $SchemaName
        DisplayName       = New-Label $Label
        RequiredLevel     = $NotRequired
    } + $Properties
    if ($AttributeTypes.ContainsKey($Kind)) { $body.AttributeType = $AttributeTypes[$Kind] }

    $attributes = "EntityDefinitions(LogicalName='$Table')/Attributes"
    Add-Metadata "column $Table.$logicalName" "$attributes(LogicalName='$logicalName')?`$select=LogicalName" $attributes $body
}

function Add-Lookup([string]$Relationship, [string]$From, [string]$To, [string]$SchemaName, [string]$Label) {
    Add-Metadata "lookup $From.$($SchemaName.ToLower()) -> $To" "RelationshipDefinitions(SchemaName='$Relationship')?`$select=SchemaName" 'RelationshipDefinitions' @{
        '@odata.type'               = 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata'
        SchemaName                  = $Relationship
        ReferencedEntity            = $To
        ReferencedAttribute         = "${To}id"
        ReferencingEntity           = $From
        AssociatedMenuConfiguration = @{ Behavior = 'UseCollectionName'; Group = 'Details'; Order = 10000 }
        CascadeConfiguration        = $NoCascade
        Lookup                      = @{
            '@odata.type'     = 'Microsoft.Dynamics.CRM.LookupAttributeMetadata'
            AttributeType     = 'Lookup'
            AttributeTypeName = @{ Value = 'LookupType' }
            SchemaName        = $SchemaName
            DisplayName       = New-Label $Label
            RequiredLevel     = $NotRequired
        }
    }
}

# Used by the customer lookup and the multi-table lookup: both take the same body shape.
function Add-MultiTargetLookup([string]$Action, [string]$From, [string]$SchemaName, [string]$Label, [System.Collections.IDictionary]$Targets) {
    $logicalName = $SchemaName.ToLower()
    Add-Metadata "lookup $From.$logicalName -> $($Targets.Values -join ', ')" "EntityDefinitions(LogicalName='$From')/Attributes(LogicalName='$logicalName')?`$select=LogicalName" $Action @{
        OneToManyRelationships = @(foreach ($relationship in $Targets.Keys) {
                @{ SchemaName = $relationship; ReferencedEntity = $Targets[$relationship]; ReferencingEntity = $From; CascadeConfiguration = $NoCascade }
            })
        Lookup                 = @{
            '@odata.type'     = 'Microsoft.Dynamics.CRM.ComplexLookupAttributeMetadata'
            AttributeType     = 'Lookup'
            AttributeTypeName = @{ Value = 'LookupType' }
            SchemaName        = $SchemaName
            DisplayName       = New-Label $Label
        }
        SolutionUniqueName     = $SolutionName
    }
}

function Add-ManyToMany([string]$Relationship, [string]$Table1, [string]$Label1, [string]$Table2, [string]$Label2) {
    Add-Metadata "many-to-many $Table1 <-> $Table2" "RelationshipDefinitions(SchemaName='$Relationship')?`$select=SchemaName" 'RelationshipDefinitions' @{
        '@odata.type'                      = 'Microsoft.Dynamics.CRM.ManyToManyRelationshipMetadata'
        SchemaName                         = $Relationship
        IntersectEntityName                = $Relationship
        Entity1LogicalName                 = $Table1
        Entity1AssociatedMenuConfiguration = @{ Behavior = 'UseLabel'; Group = 'Details'; Label = New-Label $Label1; Order = 10000 }
        Entity2LogicalName                 = $Table2
        Entity2AssociatedMenuConfiguration = @{ Behavior = 'UseLabel'; Group = 'Details'; Label = New-Label $Label2; Order = 10000 }
    }
}

function Get-RowId([string]$EntitySet, [string]$IdColumn, [string]$Filter) {
    (Invoke-Dv GET "${EntitySet}?`$select=$IdColumn&`$filter=$Filter").value | Select-Object -First 1 -ExpandProperty $IdColumn
}

function Add-Row([string]$EntitySet, [hashtable]$Row) {
    Invoke-Dv POST $EntitySet $Row @{ Prefer = 'return=representation' }
}

function Add-Solution {
    $publisherId = Get-RowId publishers publisherid "uniquename eq '$PublisherName'"
    if (-not $publisherId) {
        $publisherId = (Add-Row publishers @{
                uniquename                     = $PublisherName
                friendlyname                   = 'Power Explorer Test'
                customizationprefix            = $PublisherPrefix
                customizationoptionvalueprefix = $OptionValuePrefix
            }).publisherid
    }
    if (-not (Get-RowId solutions solutionid "uniquename eq '$SolutionName'")) {
        Add-Row solutions @{
            uniquename              = $SolutionName
            friendlyname            = 'Power Explorer Test'
            version                 = '1.0.0.0'
            'publisherid@odata.bind' = "/publishers($publisherId)"
        } | Out-Null
    }
}

function Add-TestSchema {
    Add-Solution

    Add-Metadata 'choice pet_priority' "GlobalOptionSetDefinitions(Name='pet_priority')" 'GlobalOptionSetDefinitions' @{
        '@odata.type' = 'Microsoft.Dynamics.CRM.OptionSetMetadata'
        Name          = 'pet_priority'
        DisplayName   = New-Label 'Priority'
        OptionSetType = 'Picklist'
        Options       = @(New-Options 'Low', 'Normal', 'High')
    }
    $priorityId = (Invoke-Dv GET "GlobalOptionSetDefinitions(Name='pet_priority')").MetadataId
    $priority = @{ 'GlobalOptionSet@odata.bind' = "/GlobalOptionSetDefinitions($priorityId)" }

    Add-Table pet_Category 'Category' 'Categories' OrganizationOwned
    Add-Table pet_Tag 'Tag' 'Tags' OrganizationOwned
    Add-Table pet_Project 'Project' 'Projects' UserOwned
    Add-Table pet_Task 'Task' 'Tasks' UserOwned
    Add-Table pet_Assignment 'Assignment' 'Assignments' UserOwned

    Add-Column pet_category String pet_Code 'Code' @{ FormatName = @{ Value = 'Text' }; MaxLength = 20 }
    Add-Column pet_tag String pet_Color 'Color' @{ FormatName = @{ Value = 'Text' }; MaxLength = 20 }

    Add-Column pet_project String pet_Code 'Project number' @{ FormatName = @{ Value = 'Text' }; MaxLength = 20; AutoNumberFormat = 'PRJ-{SEQNUM:4}' }
    Add-Column pet_project String pet_Email 'Contact email' @{ FormatName = @{ Value = 'Email' }; MaxLength = 100 }
    Add-Column pet_project String pet_Website 'Website' @{ FormatName = @{ Value = 'Url' }; MaxLength = 200 }
    Add-Column pet_project String pet_Phone 'Phone' @{ FormatName = @{ Value = 'Phone' }; MaxLength = 50 }
    Add-Column pet_project String pet_Ticker 'Ticker symbol' @{ FormatName = @{ Value = 'TickerSymbol' }; MaxLength = 10 }
    Add-Column pet_project String pet_Summary 'Summary' @{ FormatName = @{ Value = 'TextArea' }; MaxLength = 500 }
    Add-Column pet_project Memo pet_Description 'Description' @{ Format = 'TextArea'; MaxLength = 100000 }
    Add-Column pet_project Memo pet_RichNotes 'Rich notes' @{ FormatName = @{ Value = 'RichText' }; MaxLength = 100000 }
    Add-Column pet_project Integer pet_HeadCount 'Head count' @{ Format = 'None'; MinValue = -2147483648; MaxValue = 2147483647 }
    Add-Column pet_project Integer pet_DurationMinutes 'Duration' @{ Format = 'Duration'; MinValue = 0; MaxValue = 2147483647 }
    Add-Column pet_project Integer pet_TimeZoneCode 'Time zone' @{ Format = 'TimeZone' }
    Add-Column pet_project Integer pet_LanguageCode 'Language' @{ Format = 'Language' }
    Add-Column pet_project BigInt pet_BigNumber 'Big number'
    Add-Column pet_project Decimal pet_Score 'Score' @{ MinValue = -1000000000; MaxValue = 1000000000; Precision = 4 }
    Add-Column pet_project Double pet_Ratio 'Ratio' @{ MinValue = -1000000000; MaxValue = 1000000000; Precision = 5 }
    Add-Column pet_project Money pet_Budget 'Budget' @{ MinValue = -922337203685477; MaxValue = 922337203685477; PrecisionSource = 2 }
    Add-Column pet_project Boolean pet_IsBillable 'Is billable' @{
        DefaultValue = $false
        OptionSet    = @{
            OptionSetType = 'Boolean'
            TrueOption    = @{ Value = 1; Label = New-Label 'Billable' }
            FalseOption   = @{ Value = 0; Label = New-Label 'Not billable' }
        }
    }
    Add-Column pet_project DateTime pet_StartsOn 'Starts on (user local)' @{ Format = 'DateAndTime'; DateTimeBehavior = @{ Value = 'UserLocal' } }
    Add-Column pet_project DateTime pet_DueDate 'Due date (date only)' @{ Format = 'DateOnly'; DateTimeBehavior = @{ Value = 'DateOnly' } }
    Add-Column pet_project DateTime pet_FixedMoment 'Fixed moment (time zone independent)' @{ Format = 'DateAndTime'; DateTimeBehavior = @{ Value = 'TimeZoneIndependent' } }
    Add-Column pet_project Picklist pet_Stage 'Stage' @{ OptionSet = New-LocalChoice 'Draft', 'In progress', 'Done' }
    Add-Column pet_project Picklist pet_Priority 'Priority' $priority
    Add-Column pet_project MultiSelectPicklist pet_Channels 'Channels' @{ OptionSet = New-LocalChoice 'Email', 'Phone', 'Chat' }
    Add-Column pet_project Image pet_Logo 'Logo' @{ MaxSizeInKB = 10240; CanStoreFullImage = $true }
    Add-Column pet_project File pet_Contract 'Contract' @{ MaxSizeInKB = 32768 }

    Add-Column pet_task Decimal pet_EstimateHours 'Estimate, hours' @{ MinValue = 0; MaxValue = 100000; Precision = 2 }
    Add-Column pet_task DateTime pet_DueDate 'Due date' @{ Format = 'DateOnly'; DateTimeBehavior = @{ Value = 'DateOnly' } }
    Add-Column pet_task Boolean pet_IsDone 'Is done' @{
        DefaultValue = $false
        OptionSet    = @{
            OptionSetType = 'Boolean'
            TrueOption    = @{ Value = 1; Label = New-Label 'Yes' }
            FalseOption   = @{ Value = 0; Label = New-Label 'No' }
        }
    }
    Add-Column pet_task Picklist pet_Priority 'Priority' $priority

    Add-Column pet_assignment Picklist pet_Role 'Role' @{ OptionSet = New-LocalChoice 'Lead', 'Member', 'Observer' }
    Add-Column pet_assignment Integer pet_AllocationPercent 'Allocation, %' @{ Format = 'None'; MinValue = 0; MaxValue = 100 }
    Add-Column pet_assignment DateTime pet_From 'From' @{ Format = 'DateOnly'; DateTimeBehavior = @{ Value = 'DateOnly' } }

    Add-Lookup pet_category_project pet_project pet_category pet_CategoryId 'Category'
    Add-Lookup pet_systemuser_project_manager pet_project systemuser pet_ManagerId 'Manager'
    Add-MultiTargetLookup CreateCustomerRelationships pet_project pet_CustomerId 'Customer' ([ordered]@{
            pet_project_customer_account = 'account'
            pet_project_customer_contact = 'contact'
        })

    Add-Lookup pet_project_task pet_task pet_project pet_ProjectId 'Project'
    Add-Lookup pet_project_task_blockedby pet_task pet_project pet_BlockedByProjectId 'Blocked by project'
    Add-Lookup pet_task_parenttask pet_task pet_task pet_ParentTaskId 'Parent task'
    Add-MultiTargetLookup CreatePolymorphicLookupAttribute pet_task pet_RelatedToId 'Related to' ([ordered]@{
            pet_task_relatedto_project  = 'pet_project'
            pet_task_relatedto_category = 'pet_category'
        })

    Add-Lookup pet_project_assignment pet_assignment pet_project pet_ProjectId 'Project'
    Add-Lookup pet_contact_assignment pet_assignment contact pet_ContactId 'Contact'

    Add-ManyToMany pet_project_tag pet_project 'Projects' pet_tag 'Tags'
}

function Get-TableInfo([string]$Table) {
    $definition = Invoke-Dv GET "EntityDefinitions(LogicalName='$Table')?`$select=EntitySetName&`$expand=Attributes(`$select=LogicalName)"
    @{ EntitySet = $definition.EntitySetName; Columns = $definition.Attributes.LogicalName }
}

function Get-LookupBind([string]$Relationship) {
    $path = "RelationshipDefinitions(SchemaName='$Relationship')/Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata?`$select=ReferencingEntityNavigationPropertyName"
    "$((Invoke-Dv GET $path).ReferencingEntityNavigationPropertyName)@odata.bind"
}

function Get-RowRef([string]$Table, [string]$Id) {
    "/$($Tables[$Table].EntitySet)($Id)"
}

function Get-StatusReason([string]$Table, [string]$Label, [int]$StateCode) {
    $path = "EntityDefinitions(LogicalName='$Table')/Attributes(LogicalName='statuscode')/Microsoft.Dynamics.CRM.StatusAttributeMetadata/OptionSet?`$select=Options"
    $existing = (Invoke-Dv GET $path).Options | Where-Object { $_.Label.LocalizedLabels.Label -contains $Label }
    if ($existing) { return $existing.Value }

    (Invoke-Dv POST InsertStatusValue @{
        EntityLogicalName    = $Table
        AttributeLogicalName = 'statuscode'
        Label                = New-Label $Label
        StateCode            = $StateCode
        SolutionUniqueName   = $SolutionName
    }).NewOptionValue
}

# Some column kinds can fail to create. Their values are dropped so the row is still created.
function Add-TestRow([string]$Table, [hashtable]$Row) {
    $info = $Tables[$Table]
    $body = @{}
    foreach ($key in $Row.Keys) {
        if ($key -like '*@odata.bind' -or $info.Columns -contains $key) { $body[$key] = $Row[$key] }
        else { Write-Warning "skipped  value for ${Table}.${key}: the column does not exist" }
    }
    (Add-Row $info.EntitySet $body)."${Table}id"
}

function Add-TestData {
    foreach ($table in 'pet_category', 'pet_tag', 'pet_project', 'pet_task', 'pet_assignment') {
        $Tables[$table] = Get-TableInfo $table
    }
    if ((Invoke-Dv GET "$($Tables.pet_category.EntitySet)?`$select=pet_categoryid&`$top=1").value) {
        Write-Host 'Test rows already exist. Run with -Remove first to seed them again.'
        return
    }

    $bind = @{}
    foreach ($relationship in 'pet_category_project', 'pet_systemuser_project_manager', 'pet_project_customer_account',
        'pet_project_customer_contact', 'pet_project_task', 'pet_project_task_blockedby', 'pet_task_parenttask',
        'pet_task_relatedto_project', 'pet_task_relatedto_category', 'pet_project_assignment', 'pet_contact_assignment') {
        $bind[$relationship] = Get-LookupBind $relationship
    }
    $onHold = Get-StatusReason pet_project 'On hold' 0

    $me = (Invoke-Dv GET WhoAmI).UserId
    $account = (Add-Row accounts @{ name = $TestAccountName }).accountid
    $contactA = (Add-Row contacts @{ firstname = 'Anna'; lastname = $TestContactNames[0] }).contactid
    $contactB = (Add-Row contacts @{ firstname = 'Borys'; lastname = $TestContactNames[1] }).contactid

    $internal = Add-TestRow pet_category @{ pet_name = 'Internal'; pet_code = 'INT' }
    $external = Add-TestRow pet_category @{ pet_name = 'External'; pet_code = 'EXT' }
    Add-TestRow pet_category @{ pet_name = 'Empty category: no projects' } | Out-Null

    $urgent = Add-TestRow pet_tag @{ pet_name = 'urgent'; pet_color = '#ff0000' }
    $backend = Add-TestRow pet_tag @{ pet_name = 'backend'; pet_color = '#0000ff' }
    $cyrillic = Add-TestRow pet_tag @{ pet_name = 'Кирилиця' }
    Add-TestRow pet_tag @{ pet_name = 'unused tag' } | Out-Null

    $alpha = Add-TestRow pet_project @{
        pet_name                               = 'Alpha: all columns filled'
        pet_email                              = 'alpha@example.com'
        pet_website                            = 'https://example.com/alpha?x=1&y=2'
        pet_phone                              = '+380 44 123 45 67'
        pet_ticker                             = 'MSFT'
        pet_summary                            = "Line one`nLine two"
        pet_description                        = "Plain text.`n`nSecond paragraph."
        pet_richnotes                          = '<p>Rich <b>text</b> with a <a href="https://example.com">link</a></p>'
        pet_headcount                          = 12
        pet_durationminutes                    = 90
        pet_timezonecode                       = 85
        pet_languagecode                       = 1033
        pet_bignumber                          = 9007199254740993
        pet_score                              = 87.6543
        pet_ratio                              = 0.12345
        pet_budget                             = 150000.50
        pet_isbillable                         = $true
        pet_startson                           = '2026-03-15T08:30:00Z'
        pet_duedate                            = '2026-12-31'
        pet_fixedmoment                        = '2026-03-15T10:30:00Z'
        pet_stage                              = $OptionValueBase + 1
        pet_priority                           = $OptionValueBase + 2
        pet_channels                           = "$OptionValueBase,$($OptionValueBase + 2)"
        pet_logo                               = $OnePixelPng
        ($bind.pet_category_project)           = Get-RowRef pet_category $internal
        ($bind.pet_project_customer_account)   = "/accounts($account)"
        ($bind.pet_systemuser_project_manager) = "/systemusers($me)"
    }
    $beta = Add-TestRow pet_project @{
        pet_name                             = 'Beta <xml> & "quotes" ''apostrophe'''
        pet_summary                          = '<fetch><entity name="x"/></fetch> & more'
        pet_headcount                        = -2147483648
        pet_durationminutes                  = 0
        pet_bignumber                        = -9007199254740993
        pet_score                            = -99999.9999
        pet_ratio                            = 0.00001
        pet_budget                           = 0.01
        pet_isbillable                       = $false
        pet_startson                         = '1900-01-01T00:00:00Z'
        pet_duedate                          = '1900-01-01'
        pet_fixedmoment                      = '2099-12-31T23:59:59Z'
        pet_stage                            = $OptionValueBase
        pet_priority                         = $OptionValueBase
        pet_channels                         = "$OptionValueBase"
        ($bind.pet_category_project)         = Get-RowRef pet_category $external
        ($bind.pet_project_customer_contact) = "/contacts($contactA)"
    }
    $gamma = Add-TestRow pet_project @{
        pet_name                               = 'Гамма: кирилиця, ünïcödé, 日本語, 🚀'
        pet_description                        = 'Long text. ' * 1000
        pet_channels                           = "$OptionValueBase,$($OptionValueBase + 1),$($OptionValueBase + 2)"
        pet_stage                              = $OptionValueBase + 2
        statuscode                             = $onHold
        ($bind.pet_systemuser_project_manager) = "/systemusers($me)"
    }
    Add-TestRow pet_project @{ pet_name = 'Delta: only the name is filled' } | Out-Null
    $epsilon = Add-TestRow pet_project @{ pet_name = 'Epsilon: inactive, no tasks'; pet_budget = 0 }
    Invoke-Dv PATCH "$($Tables.pet_project.EntitySet)($epsilon)" @{ statecode = 1; statuscode = 2 } | Out-Null

    $design = Add-TestRow pet_task @{
        pet_name                 = 'Design schema'
        pet_estimatehours        = 8.5
        pet_duedate              = '2026-04-01'
        pet_isdone               = $true
        pet_priority             = $OptionValueBase + 2
        ($bind.pet_project_task) = Get-RowRef pet_project $alpha
    }
    $importer = Add-TestRow pet_task @{
        pet_name                           = 'Build importer'
        pet_estimatehours                  = 40
        pet_isdone                         = $false
        pet_priority                       = $OptionValueBase + 1
        ($bind.pet_project_task)           = Get-RowRef pet_project $alpha
        ($bind.pet_task_parenttask)        = Get-RowRef pet_task $design
        ($bind.pet_project_task_blockedby) = Get-RowRef pet_project $beta
    }
    $rows = @(
        @{
            pet_name                    = 'Subtask of a subtask'
            ($bind.pet_project_task)    = Get-RowRef pet_project $alpha
            ($bind.pet_task_parenttask) = Get-RowRef pet_task $importer
        }
        @{
            pet_name                            = 'Write docs'
            pet_priority                        = $OptionValueBase
            ($bind.pet_project_task)            = Get-RowRef pet_project $alpha
            ($bind.pet_task_relatedto_category) = Get-RowRef pet_category $internal
        }
        @{
            pet_name                           = 'Fix "quotes" & <tags>'
            pet_estimatehours                  = 0.25
            ($bind.pet_project_task)           = Get-RowRef pet_project $beta
            ($bind.pet_task_relatedto_project) = Get-RowRef pet_project $alpha
        }
        @{ pet_name = 'Перевірити кирилицю'; ($bind.pet_project_task) = Get-RowRef pet_project $gamma }
        @{ pet_name = 'Orphan task: no project' }
    )
    foreach ($row in $rows) { Add-TestRow pet_task $row | Out-Null }

    $rows = @(
        @{
            pet_name                       = 'Alpha lead'
            pet_role                       = $OptionValueBase
            pet_allocationpercent          = 50
            pet_from                       = '2026-01-01'
            ($bind.pet_project_assignment) = Get-RowRef pet_project $alpha
            ($bind.pet_contact_assignment) = "/contacts($contactA)"
        }
        @{
            pet_name                       = 'Alpha member'
            pet_role                       = $OptionValueBase + 1
            pet_allocationpercent          = 100
            ($bind.pet_project_assignment) = Get-RowRef pet_project $alpha
            ($bind.pet_contact_assignment) = "/contacts($contactB)"
        }
        @{
            pet_name                       = 'Beta observer'
            pet_role                       = $OptionValueBase + 2
            pet_allocationpercent          = 0
            ($bind.pet_project_assignment) = Get-RowRef pet_project $beta
            ($bind.pet_contact_assignment) = "/contacts($contactA)"
        }
        @{ pet_name = 'Assignment without a contact'; ($bind.pet_project_assignment) = Get-RowRef pet_project $gamma }
    )
    foreach ($row in $rows) { Add-TestRow pet_assignment $row | Out-Null }

    $path = "RelationshipDefinitions(SchemaName='pet_project_tag')/Microsoft.Dynamics.CRM.ManyToManyRelationshipMetadata?`$select=Entity1NavigationPropertyName"
    $tagsProperty = (Invoke-Dv GET $path).Entity1NavigationPropertyName
    foreach ($link in @($alpha, $urgent), @($alpha, $backend), @($beta, $urgent), @($gamma, $cyrillic)) {
        $tagUrl = "$ApiUrl$(Get-RowRef pet_tag $link[1])"
        Invoke-Dv POST "$($Tables.pet_project.EntitySet)($($link[0]))/$tagsProperty/`$ref" @{ '@odata.id' = $tagUrl } | Out-Null
    }

    Write-Host 'created  test rows'
}

function Remove-Metadata([string]$Name, [string]$Path) {
    if (-not (Test-Dv $Path)) { return }
    Invoke-Dv DELETE $Path | Out-Null
    Write-Host "removed  $Name"
}

function Remove-Rows([string]$EntitySet, [string]$IdColumn, [string]$Filter) {
    foreach ($row in (Invoke-Dv GET "${EntitySet}?`$select=$IdColumn&`$filter=$Filter").value) {
        Invoke-Dv DELETE "$EntitySet($($row.$IdColumn))" | Out-Null
        Write-Host "removed  row $EntitySet($($row.$IdColumn))"
    }
}

function Remove-TestSchema {
    Remove-Metadata 'many-to-many pet_project_tag' "RelationshipDefinitions(SchemaName='pet_project_tag')"
    # Tables that hold lookups go first, the tables they point to go after.
    foreach ($table in 'pet_assignment', 'pet_task', 'pet_project', 'pet_tag', 'pet_category') {
        Remove-Metadata "table $table" "EntityDefinitions(LogicalName='$table')"
    }
    Remove-Metadata 'choice pet_priority' "GlobalOptionSetDefinitions(Name='pet_priority')"

    Remove-Rows accounts accountid "name eq '$TestAccountName'"
    Remove-Rows contacts contactid (($TestContactNames | ForEach-Object { "lastname eq '$_'" }) -join ' or ')

    $solutionId = Get-RowId solutions solutionid "uniquename eq '$SolutionName'"
    if ($solutionId) { Remove-Metadata "solution $SolutionName" "solutions($solutionId)" }
    $publisherId = Get-RowId publishers publisherid "uniquename eq '$PublisherName'"
    if ($publisherId) { Remove-Metadata "publisher $PublisherName" "publishers($publisherId)" }
}

if (-not (Get-AzContext)) { Connect-AzAccount | Out-Null }

if ($Remove) {
    Remove-TestSchema
    return
}

Add-TestSchema
if ($Failures.Count -gt 0) {
    Write-Warning "$($Failures.Count) schema step(s) failed:"
    $Failures | ForEach-Object { Write-Warning "  $_" }
}
Add-TestData
