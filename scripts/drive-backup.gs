// Daily backup of every trip and receipt photo into the project's Google Drive folder, plus a check that the app is up.
// Runs in your own Google account (script.google.com), free. It emails you only when something needs a look.
// Setup steps are in scripts/SETUP.md. Nothing secret is written in this file: the secret lives in the script's own properties.
const SITE_URL = 'https://splitwise-ten-psi.vercel.app';
const SUPABASE_URL = 'https://mugpacekqzfqrlgizufl.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_ixwrAVbGW6c_DN6ApSgj3A_pb6GPV1X'; // public: the same key the app ships with
const FOLDER_ID = '1yQJ8D6JgSv7yZbpUE7FIvHqvxbF0LR8g';
const KEEP = 30; // newest backups kept; older ones this script made are moved to the Drive bin

const hex = (bytes) => bytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');

// Run once (and again after pasting in a new version, to approve any new permission).
// Makes the secret, schedules the daily run, and prints the one SQL line to paste into Supabase.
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
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('SECRET');
  if (!secret) throw new Error('Run setup() first.');
  const problems = [];
  let data = null;
  try { data = saveData(secret); } catch (e) { problems.push('The backup failed: ' + e.message); }
  if (data) try { savePhotos(secret); } catch (e) { problems.push('Receipt photos were not backed up: ' + e.message); }
  problems.push.apply(problems, checkApp());

  const since = props.getProperty('LAST_ERROR_AT') || '';
  const errors = ((data && data.errors) || []).filter((e) => e.at > since);
  if (errors.length) {
    problems.push(errors.length + ' new error(s) in the app (times in UTC):\n' + errors.slice(-10).map((e) =>
      e.at.slice(0, 16).replace('T', ' ') + '  ' + e.message + (e.page ? '  (' + e.page + ')' : '')).join('\n'));
  }
  if (problems.length) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Trip expenses: something needs a look', problems.join('\n\n'));
  if (errors.length) props.setProperty('LAST_ERROR_AT', errors[errors.length - 1].at);
}

function saveData(secret) {
  const res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/export_backup', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: PUBLISHABLE_KEY, Authorization: 'Bearer ' + PUBLISHABLE_KEY },
    payload: JSON.stringify({ p_secret: secret }),
  });
  if (res.getResponseCode() !== 200) throw new Error(res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  const folder = DriveApp.getFolderById(FOLDER_ID);
  const stamp = Utilities.formatDate(new Date(), 'Asia/Singapore', 'yyyy-MM-dd_HHmm');
  folder.createFile('trip-expenses-auto-backup-' + stamp + '.json', res.getContentText(), 'application/json');
  const old = [];
  const it = folder.searchFiles("title contains 'trip-expenses-auto-backup-' and trashed = false");
  while (it.hasNext()) old.push(it.next());
  old.sort((a, b) => b.getName().localeCompare(a.getName())).slice(KEEP).forEach((f) => f.setTrashed(true));
  return JSON.parse(res.getContentText());
}

// Copies receipt photos that aren't in the "receipts" subfolder yet. Nothing there is ever deleted.
function savePhotos(secret) {
  const folder = DriveApp.getFolderById(FOLDER_ID);
  const found = folder.searchFolders("title = 'receipts' and trashed = false"); // never a copy that's in the bin
  const photos = found.hasNext() ? found.next() : folder.createFolder('receipts');
  const have = [];
  const files = photos.getFiles();
  while (files.hasNext()) have.push(files.next().getName().replace('_', '/'));
  const started = Date.now();
  while (Date.now() - started < 4 * 60 * 1000) { // Google stops a script after 6 minutes; tomorrow carries on
    const res = UrlFetchApp.fetch(SUPABASE_URL + '/functions/v1/backup-photos', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ secret: secret, have: have }),
    });
    if (res.getResponseCode() !== 200) throw new Error(res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    const links = JSON.parse(res.getContentText()).links;
    if (!links.length) return;
    links.forEach((l) => {
      photos.createFile(UrlFetchApp.fetch(l.url).getBlob().setName(l.path.replace('/', '_')));
      have.push(l.path);
    });
  }
}

// The app's page and the notification function should both answer.
function checkApp() {
  return [['The app', SITE_URL], ['Notifications', SUPABASE_URL + '/functions/v1/notify']].reduce((out, [what, url]) => {
    try {
      const code = UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getResponseCode();
      if (code !== 200) out.push(what + ' answered with an error (' + code + '): ' + url);
    } catch (e) { out.push(what + ' could not be reached: ' + url); }
    return out;
  }, []);
}
