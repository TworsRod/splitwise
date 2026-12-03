// Daily backup of every trip into the project's Google Drive folder. Runs in your own Google account (script.google.com), free.
// Setup steps are in scripts/SETUP.md. Nothing secret is written in this file: the secret lives in the script's own properties.
const SUPABASE_URL = 'https://mugpacekqzfqrlgizufl.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_ixwrAVbGW6c_DN6ApSgj3A_pb6GPV1X'; // public: the same key the app ships with
const FOLDER_ID = '1yQJ8D6JgSv7yZbpUE7FIvHqvxbF0LR8g';
const KEEP = 30; // newest backups kept; older ones this script made are moved to the Drive bin

const hex = (bytes) => bytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');

// Run once. Makes the secret, schedules the daily run, and prints the one SQL line to paste into Supabase.
function setup() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SECRET');
  if (!secret) { secret = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SECRET', secret); }
  const hash = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret, Utilities.Charset.UTF_8));
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('backupNow').timeBased().everyDays(1).atHour(3).create();
  Logger.log("Paste this into the Supabase SQL editor and press Run:\n\ninsert into public.backup_keys(hash) values ('" + hash + "') on conflict do nothing;");
}

function backupNow() {
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret) throw new Error('Run setup() first.');
  const res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/export_backup', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: PUBLISHABLE_KEY, Authorization: 'Bearer ' + PUBLISHABLE_KEY },
    payload: JSON.stringify({ p_secret: secret }),
  });
  if (res.getResponseCode() !== 200) throw new Error('Backup failed (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 200));
  const folder = DriveApp.getFolderById(FOLDER_ID);
  const stamp = Utilities.formatDate(new Date(), 'Asia/Singapore', 'yyyy-MM-dd_HHmm');
  folder.createFile('trip-expenses-auto-backup-' + stamp + '.json', res.getContentText(), 'application/json');
  const old = [];
  const it = folder.searchFiles("title contains 'trip-expenses-auto-backup-' and trashed = false");
  while (it.hasNext()) old.push(it.next());
  old.sort((a, b) => b.getName().localeCompare(a.getName())).slice(KEEP).forEach((f) => f.setTrashed(true));
}
