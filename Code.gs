/** Bound Google Sheets script. Use only in a private, trusted spreadsheet. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Review Bridge')
    .addItem('Prepare empty sheet', 'prepare')
    .addItem('Archive validated reply in Drive', 'archiveReply').addToUi();
}

function prepare() {
  const s = SpreadsheetApp.getActiveSheet();
  if (s.getLastRow() || s.getMaxRows() < 200 || s.getMaxColumns() < 3)
    throw new Error('Choose a blank sheet with 200 rows and three columns.');
  s.getRange('A1:C200').setNumberFormat('@');
  s.getRange('A1:C1').setValues([['Paste manifest.json in A2', 'Paste reply in B2', 'Receipt']])
    .setBackground('#17364d').setFontColor('#ffffff');
  s.getRange('C2').setValue('Waiting');
  s.setColumnWidths(1, 3, 310);
  s.setFrozenRows(1);
}

function validatePacket(manifest, reply, sha) {
  const job = JSON.parse(manifest);
  if (job.schema !== 1 || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(job.id) ||
      !job.items || !Object.keys(job.items).length) throw new Error('Bad manifest');
  const lines = reply.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (lines.shift() !== 'REVIEW ' + job.id + ' ' + sha(manifest))
    throw new Error('Wrong header or changed manifest');
  const seen = new Set();
  for (const line of lines) {
    const m = /^([A-Z][0-9]{2})[:：]\s*(PASS|FAIL)\s+—\s+(.+)$/.exec(line);
    if (!m || !Object.prototype.hasOwnProperty.call(job.items, m[1]))
      throw new Error('Unknown or malformed row');
    if (seen.has(m[1])) throw new Error('Duplicate row');
    seen.add(m[1]);
  }
  if (seen.size !== Object.keys(job.items).length) throw new Error('Missing row');
  return job.id + '-' + sha(reply) + '.txt';
}

function hashText(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(x => ('0' + (x & 255).toString(16)).slice(-2)).join('');
}

function inspectSheet(s) {
  if (s.getLastRow() > 200 || s.getLastColumn() > 3) throw new Error('Unexpected extra data');
  const range = s.getRange('A2:B200');
  if (range.getFormulas().some(row => row.some(Boolean))) throw new Error('Use plain text');
  const rows = range.getDisplayValues();
  const column = i => rows.map(r => r[i]).join('\n').trim().replace(/\r\n/g, '\n');
  const manifest = column(0), reply = column(1);
  const name = validatePacket(manifest, reply, hashText);
  return {name, reply};
}

function onEdit(e) {
  const s = e.range.getSheet();
  if (s.getRange('C1').getDisplayValue() !== 'Receipt') return;
  try {
    inspectSheet(s);
    s.getRange('C2').setValue('Complete • pending human review');
  } catch (err) {
    s.getRange('C3').clearContent();
    s.getRange('C2').setValue('Check: ' + err.message);
  }
}

// Optional manual menu action or user-installed On edit trigger. No HTTP endpoint.
function archiveReply(e) {
  const s = e && e.range ? e.range.getSheet() : SpreadsheetApp.getActiveSheet();
  if (s.getRange('C1').getDisplayValue() !== 'Receipt') return;
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(5000)) throw new Error('Busy: retry from the menu');
  try {
    const {name, reply} = inspectSheet(s);
    const id = PropertiesService.getScriptProperties().getProperty('INBOX_FOLDER_ID');
    if (!id) throw new Error('Set INBOX_FOLDER_ID first');
    const folder = DriveApp.getFolderById(id);
    const files = folder.getFilesByName(name);
    if (files.hasNext()) {
      if (files.next().getBlob().getDataAsString() !== reply || files.hasNext())
        throw new Error('Archive collision');
    } else {
      folder.createFile(name, reply, MimeType.PLAIN_TEXT);
    }
    s.getRange('C3').setValue(name);
  } finally {
    lock.releaseLock();
  }
}
