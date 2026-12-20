$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$app=Get-Process opencode-desktop | Where-Object MainWindowHandle | Select-Object -First 1
$root=[System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
function find($id){
  $root.FindFirst(4,(New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,$id)))
}
$tabs=@($root.FindAll(4,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object {$_.Current.AutomationId -like 'sec-tab-ses_*'})
$selection=[System.Windows.Automation.SelectionItemPattern]::Pattern
$original=($tabs | Where-Object {$_.GetCurrentPattern($selection).Current.IsSelected} | Select-Object -First 1).Current.AutomationId
if(!$original){throw 'Select a session first'}
$other=($tabs | Where-Object {$_.Current.AutomationId -ne $original} | Select-Object -Last 1).Current.AutomationId
if(!$other){throw 'Need two open sessions'}
$failed=$false
function check($step){
  $rail=find 'js:project-groups:slot:window.overlay:project-groups-question-nav'
  $questions=@(if($rail){$rail.FindAll(4,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object {$_.Current.AutomationId -like 'question-msg*'} | ForEach-Object {$_.Current.AutomationId}})
  $count=$questions.Count
  if($step -eq 'A'){$script:first=$questions[0]}
  elseif(($step -eq 'B') -and ($questions[0] -eq $script:first)){'Unexpected question identity';$script:failed=$true}
  "$step questions=$count"
  if(!$count){$script:failed=$true}
}
function selectTab($id){
  (find $id).GetCurrentPattern($selection).Select()
  Start-Sleep -Milliseconds 1800
  if(!(find $id).GetCurrentPattern($selection).Current.IsSelected){throw 'Tab did not switch'}
}
check 'A'
try{selectTab $other;check 'B'}finally{selectTab $original}
check 'A-return'
if($failed){exit 1}
